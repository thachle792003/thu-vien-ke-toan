/**
 * database.js
 * Quan ly IndexedDB cuc bo: emails, invoices, vendors, mappings, history, settings (bao gom FileSystemDirectoryHandle).
 */
(function (global) {
  'use strict';

  const DB_NAME = 'pin_invoice_automation_db';
  const DB_VERSION = 3;

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (event) => {
        const db = event.target.result;

        if (!db.objectStoreNames.contains('emails')) {
          const emailStore = db.createObjectStore('emails', { keyPath: 'emailKey' });
          emailStore.createIndex('scannedAt', 'scannedAt', { unique: false });
          emailStore.createIndex('folderName', 'folderName', { unique: false });
        } else {
          const emailStore = event.target.transaction.objectStore('emails');
          if (!emailStore.indexNames.contains('folderName')) {
            emailStore.createIndex('folderName', 'folderName', { unique: false });
          }
        }

        if (!db.objectStoreNames.contains('invoices')) {
          const invStore = db.createObjectStore('invoices', { keyPath: 'id', autoIncrement: true });
          invStore.createIndex('duplicateKey', 'duplicateKey', { unique: false });
          invStore.createIndex('sha256', 'sha256', { unique: false });
          invStore.createIndex('mstNcc', 'mstNcc', { unique: false });
          invStore.createIndex('status', 'status', { unique: false });
          invStore.createIndex('emailKey', 'emailKey', { unique: false });
        }

        if (!db.objectStoreNames.contains('vendors')) {
          db.createObjectStore('vendors', { keyPath: 'mst' });
        }

        if (!db.objectStoreNames.contains('mappings')) {
          const mapStore = db.createObjectStore('mappings', { keyPath: 'mappingKey' });
          mapStore.createIndex('mstNcc', 'mstNcc', { unique: false });
        }

        if (!db.objectStoreNames.contains('history')) {
          const histStore = db.createObjectStore('history', { keyPath: 'id', autoIncrement: true });
          histStore.createIndex('timestamp', 'timestamp', { unique: false });
        }

        if (!db.objectStoreNames.contains('fileBlobs')) {
          db.createObjectStore('fileBlobs', { keyPath: 'blobKey' });
        }

        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function reqToPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function upsertEmail(email) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('emails', 'readwrite');
      const store = tx.objectStore('emails');
      const getReq = store.get(email.emailKey);
      getReq.onsuccess = () => {
        const existing = getReq.result;
        const record = existing
          ? {
              ...existing,
              ...email,
              firstScannedAt: existing.firstScannedAt || existing.scannedAt,
              rescanCount: (existing.rescanCount || 0) + 1
            }
          : {
              ...email,
              firstScannedAt: email.scannedAt || new Date().toISOString(),
              rescanCount: 0
            };
        store.put(record);
        tx.oncomplete = () => {
          db.close();
          resolve({ record, isNew: !existing });
        };
      };
      getReq.onerror = () => {
        db.close();
        reject(getReq.error);
      };
    });
  }

  async function getAll(storeName) {
    const db = await openDb();
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      return await reqToPromise(store.getAll());
    } finally {
      db.close();
    }
  }

  async function addInvoice(invoice) {
    const db = await openDb();
    try {
      const tx = db.transaction('invoices', 'readwrite');
      const store = tx.objectStore('invoices');
      return await reqToPromise(store.add({
        ...invoice,
        createdAt: invoice.createdAt || new Date().toISOString()
      }));
    } finally {
      db.close();
    }
  }

  async function updateInvoice(invoice) {
    const db = await openDb();
    try {
      const tx = db.transaction('invoices', 'readwrite');
      const store = tx.objectStore('invoices');
      await reqToPromise(store.put({
        ...invoice,
        updatedAt: new Date().toISOString()
      }));
      return invoice;
    } finally {
      db.close();
    }
  }

  async function upsertVendor(mst, tenNcc, amount = 0, invoiceDate = '') {
    if (!mst) return null;
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('vendors', 'readwrite');
      const store = tx.objectStore('vendors');
      const req = store.get(mst);
      req.onsuccess = () => {
        const existing = req.result || { mst, tenNcc: tenNcc || mst, invoiceCount: 0, totalAmount: 0 };
        const invMonth = invoiceDate ? invoiceDate.slice(0, 7) : (existing.lastInvoiceMonth || '');
        const lastInvoiceMonth = invMonth > (existing.lastInvoiceMonth || '') ? invMonth : (existing.lastInvoiceMonth || '');
        const updated = {
          ...existing,
          mst,
          tenNcc: tenNcc || existing.tenNcc || mst,
          invoiceCount: (existing.invoiceCount || 0) + 1,
          totalAmount: (existing.totalAmount || 0) + (Number(amount) || 0),
          lastInvoiceMonth,
          isRecurring: Boolean(existing.isRecurring),
          defaultAccount: existing.defaultAccount || '',
          defaultDescription: existing.defaultDescription || '',
          updatedAt: new Date().toISOString()
        };
        store.put(updated);
        tx.oncomplete = () => {
          db.close();
          resolve(updated);
        };
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  }

  async function updateVendorSettings(mst, patch) {
    if (!mst) return null;
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('vendors', 'readwrite');
      const store = tx.objectStore('vendors');
      const req = store.get(mst);
      req.onsuccess = () => {
        const existing = req.result || { mst, tenNcc: mst, invoiceCount: 0, totalAmount: 0 };
        const updated = { ...existing, ...patch, updatedAt: new Date().toISOString() };
        store.put(updated);
        tx.oncomplete = () => { db.close(); resolve(updated); };
      };
      req.onerror = () => { db.close(); reject(req.error); };
    });
  }

  async function upsertMapping(mapping) {
    if (!mapping || !mapping.mappingKey) return null;
    const db = await openDb();
    try {
      const tx = db.transaction('mappings', 'readwrite');
      const store = tx.objectStore('mappings');
      const record = {
        ...mapping,
        updatedAt: new Date().toISOString()
      };
      await reqToPromise(store.put(record));
      return record;
    } finally {
      db.close();
    }
  }

  async function addHistory(entry) {
    const db = await openDb();
    try {
      const tx = db.transaction('history', 'readwrite');
      const store = tx.objectStore('history');
      const addedId = await reqToPromise(store.add({
        timestamp: new Date().toISOString(),
        ...entry
      }));
      const allKeys = await reqToPromise(store.getAllKeys());
      if (allKeys.length > 600) {
        const toDel = allKeys.slice(0, allKeys.length - 600);
        for (const k of toDel) store.delete(k);
      }
      return addedId;
    } finally {
      db.close();
    }
  }


  async function saveFileBlob(blobKey, arrayBuffer, meta = {}) {
    if (!blobKey || !arrayBuffer) return null;
    const db = await openDb();
    try {
      const tx = db.transaction('fileBlobs', 'readwrite');
      const store = tx.objectStore('fileBlobs');
      const record = {
        blobKey,
        data: arrayBuffer instanceof ArrayBuffer ? arrayBuffer : arrayBuffer.buffer,
        fileName: meta.fileName || '',
        ext: meta.ext || '',
        updatedAt: new Date().toISOString()
      };
      await reqToPromise(store.put(record));
      return record;
    } finally {
      db.close();
    }
  }

  async function getFileBlob(blobKey) {
    if (!blobKey) return null;
    const db = await openDb();
    try {
      const tx = db.transaction('fileBlobs', 'readonly');
      const store = tx.objectStore('fileBlobs');
      return await reqToPromise(store.get(blobKey));
    } finally {
      db.close();
    }
  }

  async function getSetting(key) {
    const db = await openDb();
    try {
      const tx = db.transaction('settings', 'readonly');
      const store = tx.objectStore('settings');
      const res = await reqToPromise(store.get(key));
      return res ? res.value : null;
    } finally {
      db.close();
    }
  }

  async function setSetting(key, value) {
    const db = await openDb();
    try {
      const tx = db.transaction('settings', 'readwrite');
      const store = tx.objectStore('settings');
      await reqToPromise(store.put({ key, value, updatedAt: new Date().toISOString() }));
    } finally {
      db.close();
    }
  }

  async function exportBackupJson() {
    const [emails, invoices, vendors, mappings, history] = await Promise.all([
      getAll('emails'),
      getAll('invoices'),
      getAll('vendors'),
      getAll('mappings'),
      getAll('history')
    ]);
    return {
      app: 'PIN Invoice Automation',
      version: 2,
      exportedAt: new Date().toISOString(),
      data: { emails, invoices, vendors, mappings, history }
    };
  }

  async function importBackupJson(payload) {
    if (!payload || !payload.data) {
      throw new Error('Tệp sao lưu không hợp lệ.');
    }
    const { emails = [], invoices = [], vendors = [], mappings = [], history = [] } = payload.data;
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['emails', 'invoices', 'vendors', 'mappings', 'history'], 'readwrite');
      emails.forEach((item) => item.emailKey && tx.objectStore('emails').put(item));
      invoices.forEach((item) => tx.objectStore('invoices').put(item));
      vendors.forEach((item) => item.mst && tx.objectStore('vendors').put(item));
      mappings.forEach((item) => item.mappingKey && tx.objectStore('mappings').put(item));
      history.forEach((item) => tx.objectStore('history').put(item));
      tx.oncomplete = () => {
        db.close();
        resolve({
          emails: emails.length,
          invoices: invoices.length,
          vendors: vendors.length,
          mappings: mappings.length,
          history: history.length
        });
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  }

  async function clearSessionData() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['emails', 'invoices', 'vendors', 'history', 'fileBlobs'], 'readwrite');
      tx.objectStore('emails').clear();
      tx.objectStore('invoices').clear();
      tx.objectStore('vendors').clear();
      tx.objectStore('history').clear();
      tx.objectStore('fileBlobs').clear();
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  }

  global.PinDatabase = {
    openDb,
    upsertEmail,
    getAll,
    addInvoice,
    updateInvoice,
    upsertVendor,
    updateVendorSettings,
    upsertMapping,
    addHistory,
    saveFileBlob,
    getFileBlob,
    getSetting,
    setSetting,
    exportBackupJson,
    importBackupJson,
    clearSessionData
  };
})(typeof window !== 'undefined' ? window : globalThis);
