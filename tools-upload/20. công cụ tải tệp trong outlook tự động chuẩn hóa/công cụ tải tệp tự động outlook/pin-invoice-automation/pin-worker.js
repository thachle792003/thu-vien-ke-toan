/**
 * pin-worker.js
 * Web Worker chay nen cho cac tac vu nang: giai nen ZIP, doc PDF/XML va tinh SHA-256
 * giup giao dien Dashboard muot ma va khong bi treo khi xu ly hang tram hoa don.
 */
(function () {
  'use strict';

  self.window = self;
  try {
    importScripts('invoice-parser.js', 'file-storage.js');
  } catch (err) {
    // Fallback handled by caller if importScripts fails
  }

  self.onmessage = async function (event) {
    const msg = event.data || {};
    const { id, action, payload } = msg;
    if (!id) return;
    try {
      let result = null;
      if (action === 'computeSha256') {
        result = self.PinInvoiceParser && self.PinInvoiceParser.computeSha256
          ? await self.PinInvoiceParser.computeSha256(payload && payload.buffer)
          : '';
      } else if (action === 'parsePdfInvoice') {
        result = self.PinInvoiceParser && self.PinInvoiceParser.parsePdfInvoice
          ? await self.PinInvoiceParser.parsePdfInvoice(payload && payload.buffer)
          : { ok: false, fields: {}, rawText: '' };
      } else if (action === 'parseXmlInvoice') {
        result = self.PinInvoiceParser && self.PinInvoiceParser.parseXmlInvoice
          ? self.PinInvoiceParser.parseXmlInvoice(payload && payload.xmlText)
          : { ok: false, fields: {} };
      } else if (action === 'extractZipEntries') {
        const list = self.PinFileStorage && self.PinFileStorage.extractZipEntries
          ? await self.PinFileStorage.extractZipEntries(payload && payload.buffer)
          : [];
        const transferables = [];
        const out = (list || []).map((e) => {
          if (e && e.buffer instanceof ArrayBuffer) transferables.push(e.buffer);
          return { name: e.name, buffer: e.buffer };
        });
        self.postMessage({ id, ok: true, result: out }, transferables);
        return;
      } else {
        throw new Error(`Unknown worker action: ${action}`);
      }
      self.postMessage({ id, ok: true, result });
    } catch (err) {
      self.postMessage({ id, ok: false, error: (err && err.message) || String(err) });
    }
  };
})();
