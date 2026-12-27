(() => {
  if (window.__BIA_INSTALLED__) return;
  window.__BIA_INSTALLED__ = true;

  const DEFAULT_PREFS = {
    jpegQuality: 0.9,
    maxDim: 0,
    alwaysConfirm: false
  };

  const DB_NAME = "bia_image_assistant_db";
  const DB_VERSION = 1;
  const STORE_NAME = "queue";

  const state = {
    items: [], // { id, file, previewUrl, origName, origType, origSize, jpegSize, width, height, sig, label, selected, sentCount, lastSentAt, lastStatus, createdAt }
    armed: false,
    busy: false,
    converting: 0,
    lastInput: null,
    prefs: { ...DEFAULT_PREFS },
    pendingConfirm: null,
    logs: [],
    seq: 0,
    dbReady: false,
    searching: false,
    searchResults: [],
    searchQuery: "",
    searchSource: "",
    downloadingId: null
  };

  const $ = (s, r = document) => r.querySelector(s);

  // ==================== INDEXEDDB PERSISTENCE ====================
  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      try {
        if (!window.indexedDB) {
          reject(new Error("Trình duyệt không hỗ trợ IndexedDB."));
          return;
        }
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: "id" });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error("Không mở được IndexedDB."));
      } catch (err) {
        reject(err);
      }
    });
    return dbPromise;
  }

  function serializeItem(item) {
    return {
      id: item.id,
      blob: item.file,
      name: item.file.name,
      type: item.file.type || "image/jpeg",
      lastModified: item.file.lastModified || Date.now(),
      origName: item.origName,
      origType: item.origType,
      origSize: item.origSize,
      jpegSize: item.jpegSize,
      width: item.width,
      height: item.height,
      sig: item.sig,
      label: item.label || "",
      selected: Boolean(item.selected),
      sentCount: item.sentCount || 0,
      lastSentAt: item.lastSentAt || "",
      lastStatus: item.lastStatus || "pending",
      createdAt: item.createdAt || Date.now()
    };
  }

  async function idbPutItem(item) {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(serializeItem(item));
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      state.dbReady = true;
    } catch (err) {
      addLog(`Không lưu được ảnh cục bộ: ${err.message}`, "warn");
    }
  }

  async function idbDeleteItem(id) {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // ignore
    }
  }

  async function idbClearAll() {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // ignore
    }
  }

  async function loadPersistedItems() {
    try {
      const db = await openDb();
      const rows = await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
      state.dbReady = true;

      rows.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      let restored = 0;
      for (const r of rows) {
        if (!r || !r.blob) continue;
        const file = new File([r.blob], r.name || "beetrack.jpg", {
          type: r.type || "image/jpeg",
          lastModified: r.lastModified || Date.now()
        });
        state.items.push({
          id: r.id,
          file,
          previewUrl: URL.createObjectURL(file),
          origName: r.origName || file.name,
          origType: r.origType || "image/jpeg",
          origSize: r.origSize || file.size,
          jpegSize: r.jpegSize || file.size,
          width: r.width || 0,
          height: r.height || 0,
          sig: r.sig || `${r.origName}|${r.origSize}|${r.lastModified}`,
          label: r.label || "",
          selected: r.selected !== false,
          sentCount: r.sentCount || 0,
          lastSentAt: r.lastSentAt || "",
          lastStatus: r.lastStatus || "pending",
          createdAt: r.createdAt || Date.now()
        });
        restored++;
      }

      if (restored > 0) {
        render();
        setStatus(`Đã khôi phục ${restored} ảnh đang giữ từ lần trước. Ảnh sẽ chỉ xóa khi bạn tự hủy.`, "ok");
        addLog(`Khôi phục ${restored} ảnh từ bộ nhớ cục bộ (IndexedDB).`, "ok");
      }
    } catch (err) {
      addLog(`Không đọc được ảnh đã lưu: ${err.message}`, "warn");
    }
  }

  // Inject main-world hook once so programmatic input.click() is suppressed while armed
  function injectPageHook() {
    try {
      if (document.documentElement.dataset.biaHookInjected === "1") return;
      document.documentElement.dataset.biaHookInjected = "1";
      const s = document.createElement("script");
      s.src = chrome.runtime.getURL("page-hook.js");
      s.async = false;
      (document.head || document.documentElement).appendChild(s);
      s.onload = () => s.remove();
      s.onerror = () => s.remove();
    } catch {
      // Non-fatal fallback: capture-phase DOM click listener still works
    }
  }

  function setPageHookArmed(value) {
    try {
      window.postMessage({ __bia: "page", type: "SET_ARMED", value: Boolean(value) }, "*");
    } catch {
      // ignore
    }
  }

  function loadPrefs() {
    try {
      if (!chrome?.storage?.local) return;
      chrome.storage.local.get(["biaPrefs"], (res) => {
        if (res && res.biaPrefs) {
          state.prefs = { ...DEFAULT_PREFS, ...res.biaPrefs };
          syncPrefsUI();
        }
      });
    } catch {
      // ignore
    }
  }

  function savePrefs() {
    try {
      if (!chrome?.storage?.local) return;
      chrome.storage.local.set({ biaPrefs: state.prefs });
    } catch {
      // ignore
    }
  }

  function nowTime() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function stampForFile() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  }

  function fmtKB(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatLabel(mime, name) {
    const m = (mime || "").toLowerCase();
    if (m.includes("jpeg") || m.includes("jpg")) return "JPG";
    if (m.includes("png")) return "PNG";
    if (m.includes("webp")) return "WEBP";
    if (m.includes("gif")) return "GIF";
    if (m.includes("bmp")) return "BMP";
    if (m.includes("heic") || m.includes("heif")) return "HEIC";
    const ext = (name || "").split(".").pop();
    return ext && ext.length <= 5 ? ext.toUpperCase() : "IMG";
  }

  function toJpegFilename(origName, index) {
    const base = (origName || "").replace(/\.[^.]+$/, "").trim();
    const cleaned = base
      .replace(/[^\p{L}\p{N}_-]+/gu, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 60);
    if (!cleaned || cleaned.toLowerCase() === "image" || cleaned.toLowerCase() === "blob") {
      return `beetrack_${stampForFile()}_${index}.jpg`;
    }
    return `${cleaned}.jpg`;
  }

  function addLog(msg, level = "info") {
    state.logs.unshift({ time: nowTime(), msg, level });
    if (state.logs.length > 25) state.logs.length = 25;
    renderLogs();
  }

  // ==================== UI ====================
  const style = document.createElement("style");
  style.textContent = `
  #bia-panel, #bia-panel *, #bia-panel *::before, #bia-panel *::after {
    box-sizing: border-box;
  }
  #bia-panel {
    position: fixed;
    right: 16px;
    bottom: 14px;
    width: 520px;
    max-width: calc(100vw - 24px);
    max-height: calc(100vh - 28px);
    display: flex !important;
    flex-direction: column !important;
    z-index: 2147483646;
    background: #ffffff;
    color: #0f172a;
    border: 1px solid #cbd5e1;
    border-radius: 14px;
    box-shadow: 0 14px 44px rgba(15, 23, 42, 0.24);
    font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
    overflow: hidden;
    transition: box-shadow 0.15s ease, border-color 0.15s ease;
  }
  #bia-filepicker {
    display: none !important;
    width: 0 !important;
    height: 0 !important;
    opacity: 0 !important;
    position: absolute !important;
    pointer-events: none !important;
    visibility: hidden !important;
  }
  #bia-panel.bia-drag-panel {
    border-color: #16a34a;
    box-shadow: 0 0 0 3px rgba(22, 163, 74, 0.28), 0 14px 44px rgba(15, 23, 42, 0.24);
  }
  #bia-head {
    flex: 0 0 auto;
    background: #172554;
    color: #ffffff;
    padding: 9px 13px;
    display: flex !important;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    font-weight: 700;
    font-size: 13px;
  }
  #bia-head-title {
    display: flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }
  #bia-ver {
    font-size: 10px;
    font-weight: 700;
    background: rgba(255, 255, 255, 0.2);
    padding: 1px 6px;
    border-radius: 999px;
  }
  #bia-min {
    background: transparent;
    border: 0;
    color: #ffffff;
    font-size: 18px;
    line-height: 1;
    cursor: pointer;
    padding: 0 4px;
    border-radius: 4px;
  }
  #bia-min:hover { background: rgba(255,255,255,0.16); }
  #bia-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 10px 12px;
    display: flex !important;
    flex-direction: column !important;
    gap: 8px;
    position: relative;
  }
  #bia-panel.bia-collapsed #bia-body { display: none !important; }
  #bia-panel.bia-collapsed { width: 268px; max-height: auto; }

  #bia-ready {
    font-size: 11.5px;
    padding: 5px 8px;
    border-radius: 8px;
    display: flex;
    align-items: center;
    gap: 6px;
    font-weight: 600;
  }
  #bia-ready .bia-dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    flex: 0 0 8px;
  }
  #bia-ready.ready { background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; }
  #bia-ready.ready .bia-dot { background: #10b981; }
  #bia-ready.multi { background: #fffbeb; color: #92400e; border: 1px solid #fde68a; }
  #bia-ready.multi .bia-dot { background: #f59e0b; }
  #bia-ready.none { background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1; }
  #bia-ready.none .bia-dot { background: #94a3b8; }

  #bia-drop {
    border: 1.5px dashed #94a3b8;
    border-radius: 9px;
    padding: 8px 10px;
    text-align: center;
    background: #f8fafc;
    color: #334155;
    font-size: 12px;
    cursor: pointer;
    transition: background 0.12s ease, border-color 0.12s ease;
  }
  #bia-drop b { color: #0f172a; }
  #bia-drop span { font-size: 11.5px; color: #64748b; }
  #bia-drop.bia-over {
    border-color: #16a34a;
    background: #f0fdf4;
    color: #166534;
  }

  .bia-opts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 10px;
    align-items: center;
    font-size: 11.5px;
    color: #334155;
  }
  .bia-opts label {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    cursor: pointer;
  }
  .bia-opts select {
    font: inherit;
    font-size: 11.5px;
    padding: 2px 4px;
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    background: #fff;
    color: #0f172a;
  }

  .bia-row { display: flex; gap: 6px; flex-wrap: wrap; }
  .bia-btn {
    border: 0;
    border-radius: 8px;
    padding: 8px 10px;
    background: #2563eb;
    color: #fff;
    cursor: pointer;
    font-weight: 600;
    font-size: 12.5px;
    flex: 1 1 auto;
    transition: filter 0.12s ease, opacity 0.12s ease;
  }
  .bia-btn:hover:not(:disabled) { filter: brightness(0.94); }
  .bia-btn.primary {
    background: #0f766e;
    color: #fff;
    font-size: 13px;
    padding: 10px 12px;
    width: 100%;
  }
  .bia-btn.alt { background: #e2e8f0; color: #0f172a; }
  .bia-btn.armed { background: #b45309; color: #fff; }
  .bia-btn.danger { background: #dc2626; color: #fff; }
  .bia-btn.sm { padding: 4px 7px; font-size: 11px; flex: 0 0 auto; }
  .bia-btn:disabled { opacity: 0.48; cursor: not-allowed; }

  #bia-queue-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: #334155;
    flex-wrap: wrap;
  }
  #bia-sel-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    color: #475569;
  }
  .bia-link-btn {
    background: none;
    border: 0;
    padding: 0;
    color: #1d4ed8;
    font: inherit;
    font-size: 11px;
    cursor: pointer;
    text-decoration: underline;
  }
  .bia-link-btn:disabled { opacity: 0.4; cursor: not-allowed; }

  #bia-keep-note {
    font-size: 11px;
    color: #0369a1;
    background: #f0f9ff;
    border: 1px solid #bae6fd;
    border-radius: 7px;
    padding: 4px 8px;
  }

  #bia-list {
    max-height: 176px;
    overflow: auto;
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 6px;
  }
  .bia-item {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    padding: 6px;
    border: 1px solid #e2e8f0;
    border-radius: 8px;
    background: #f8fafc;
  }
  .bia-item.bia-item-sent {
    border-color: #a7f3d0;
    background: #f0fdf4;
  }
  .bia-item.bia-item-unselected {
    opacity: 0.65;
  }
  .bia-chk {
    margin-top: 12px;
    cursor: pointer;
    accent-color: #0f766e;
    flex: 0 0 auto;
  }
  .bia-thumb {
    width: 40px;
    height: 40px;
    border-radius: 6px;
    object-fit: cover;
    border: 1px solid #cbd5e1;
    background: #fff;
    flex: 0 0 40px;
  }
  .bia-meta {
    min-width: 0;
    flex: 1 1 auto;
    font-size: 11.5px;
    line-height: 1.3;
    display: grid;
    gap: 3px;
  }
  .bia-name-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
  }
  .bia-name {
    font-weight: 600;
    color: #0f172a;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .bia-badge {
    font-size: 10px;
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 999px;
    white-space: nowrap;
    flex: 0 0 auto;
  }
  .bia-badge.pending { background: #e2e8f0; color: #334155; }
  .bia-badge.ok { background: #bbf7d0; color: #065f46; }
  .bia-badge.warn { background: #fde68a; color: #92400e; }
  .bia-badge.err { background: #fecaca; color: #991b1b; }
  .bia-sub {
    color: #64748b;
    font-size: 10.5px;
  }
  .bia-label-input {
    width: 100%;
    box-sizing: border-box;
    font: inherit;
    font-size: 11px;
    padding: 2px 6px;
    border: 1px solid #cbd5e1;
    border-radius: 5px;
    background: #ffffff;
    color: #0f172a;
  }
  .bia-label-input:focus {
    outline: none;
    border-color: #2563eb;
  }
  .bia-rm {
    border: 0;
    background: transparent;
    color: #64748b;
    cursor: pointer;
    font-size: 16px;
    line-height: 1;
    padding: 2px 4px;
    border-radius: 6px;
    flex: 0 0 auto;
  }
  .bia-rm:hover { background: #fee2e2; color: #b91c1c; }

  #bia-status {
    font-size: 12px;
    padding: 7px 9px;
    border-radius: 8px;
    border: 1px solid #e2e8f0;
    background: #f8fafc;
    color: #334155;
    white-space: pre-wrap;
    word-break: break-word;
  }
  #bia-status.ok { background: #ecfdf5; border-color: #6ee7b7; color: #065f46; }
  #bia-status.warn { background: #fffbeb; border-color: #fcd34d; color: #92400e; }
  #bia-status.err { background: #fef2f2; border-color: #fca5a5; color: #991b1b; }
  #bia-status.busy { background: #eff6ff; border-color: #93c5fd; color: #1e40af; }

  #bia-confirm-box {
    display: none;
    border: 1.5px solid #f59e0b;
    background: #fffbeb;
    border-radius: 10px;
    padding: 9px 10px;
    font-size: 12px;
    color: #78350f;
    gap: 8px;
  }
  #bia-confirm-box.bia-open { display: grid !important; }
  #bia-confirm-box b { color: #92400e; }

  #bia-log-details {
    font-size: 11px;
    color: #475569;
  }
  #bia-log-details summary {
    cursor: pointer;
    user-select: none;
    font-weight: 600;
    color: #475569;
  }
  #bia-logs {
    margin: 5px 0 0;
    padding: 6px 8px;
    max-height: 92px;
    overflow: auto;
    background: #f1f5f9;
    border-radius: 6px;
    list-style: none;
    display: grid;
    gap: 3px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 10.5px;
  }
  .bia-log-ok { color: #047857; }
  .bia-log-warn { color: #b45309; }
  .bia-log-err { color: #b91c1c; }

  #bia-search-box {
    border: 1px solid #cbd5e1;
    border-radius: 10px;
    padding: 7px;
    background: #f8fafc;
    display: grid;
    gap: 6px;
  }
  #bia-search-row {
    display: flex;
    gap: 5px;
    align-items: center;
  }
  #bia-search-input {
    flex: 1 1 auto;
    min-width: 0;
    font: inherit;
    font-size: 12px;
    padding: 6px 8px;
    border: 1px solid #cbd5e1;
    border-radius: 7px;
    background: #fff;
    color: #0f172a;
  }
  #bia-search-input:focus {
    outline: none;
    border-color: #2563eb;
  }
  #bia-search-meta {
    display: none;
    font-size: 11px;
    color: #475569;
    justify-content: space-between;
    align-items: center;
    gap: 6px;
  }
  #bia-search-meta.bia-open { display: flex !important; }
  #bia-search-results {
    display: none !important;
    grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
    gap: 8px !important;
    width: 100% !important;
  }
  #bia-search-results.bia-open {
    display: grid !important;
  }
  .bia-res-card {
    border: 1px solid #cbd5e1;
    border-radius: 9px;
    background: #fff;
    overflow: hidden;
    display: flex !important;
    flex-direction: column !important;
    min-width: 0;
  }
  .bia-res-img-wrap {
    width: 100%;
    height: 128px;
    background: #f1f5f9;
    display: flex !important;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    cursor: zoom-in;
    border-bottom: 1px solid #e2e8f0;
    position: relative;
  }
  .bia-res-img-wrap:hover::after {
    content: "Phóng to";
    position: absolute;
    right: 5px;
    bottom: 5px;
    background: rgba(15, 23, 42, 0.72);
    color: #fff;
    font-size: 9.5px;
    padding: 1px 5px;
    border-radius: 4px;
  }
  .bia-res-thumb {
    max-width: 100% !important;
    max-height: 100% !important;
    width: 100% !important;
    height: 100% !important;
    object-fit: contain !important;
    background: #f1f5f9;
    display: block !important;
    margin: 0 !important;
  }
  .bia-res-body {
    padding: 6px;
    display: flex !important;
    flex-direction: column !important;
    gap: 5px;
    flex: 1 1 auto;
  }
  .bia-res-title {
    font-size: 10.5px;
    line-height: 1.3;
    color: #334155;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    min-height: 27px;
  }
  .bia-res-actions {
    display: flex !important;
    flex-direction: column !important;
    gap: 4px;
    margin-top: auto;
  }
  .bia-res-btn {
    border: 0;
    border-radius: 6px;
    padding: 5px 6px;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    line-height: 1.2;
    width: 100%;
    text-align: center;
  }
  #bia-lightbox {
    position: fixed;
    inset: 0;
    z-index: 2147483647;
    background: rgba(15, 23, 42, 0.82);
    display: none;
    align-items: center;
    justify-content: center;
    padding: 24px;
    cursor: zoom-out;
  }
  #bia-lightbox.bia-open {
    display: flex !important;
  }
  #bia-lightbox-inner {
    background: #fff;
    border-radius: 12px;
    padding: 10px;
    max-width: min(86vw, 900px);
    max-height: 86vh;
    display: flex;
    flex-direction: column;
    gap: 8px;
    cursor: default;
    box-shadow: 0 20px 60px rgba(0,0,0,0.45);
  }
  #bia-lightbox-img {
    max-width: min(82vw, 860px);
    max-height: 74vh;
    object-fit: contain;
    background: #f8fafc;
    border-radius: 8px;
    display: block;
    margin: 0 auto;
  }
  #bia-lightbox-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    font: 12px/1.3 -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
    color: #334155;
  }
  #bia-lightbox-close {
    border: 0;
    border-radius: 7px;
    padding: 5px 10px;
    background: #172554;
    color: #fff;
    font-weight: 600;
    cursor: pointer;
    flex: 0 0 auto;
  }
  .bia-thumb { cursor: zoom-in; }
  .bia-res-btn.assign {
    background: #0f766e;
    color: #fff;
  }
  .bia-res-btn.save {
    background: #e2e8f0;
    color: #0f172a;
  }
  .bia-res-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  `;
  document.documentElement.appendChild(style);

  const panel = document.createElement("section");
  panel.id = "bia-panel";
  panel.innerHTML = `
    <div id="bia-head">
      <div id="bia-head-title">
        <span>Beetrack Image Assistant</span>
        <span id="bia-ver">v2.3</span>
      </div>
      <button id="bia-min" title="Thu gọn / Mở rộng">−</button>
    </div>
    <div id="bia-body">
      <div id="bia-ready" class="none">
        <span class="bia-dot"></span>
        <span id="bia-ready-text">Đang kiểm tra trường tải ảnh…</span>
      </div>

      <div id="bia-search-box">
        <div id="bia-search-row">
          <input id="bia-search-input" type="text" placeholder="Mô tả ảnh cần tìm trên mạng (vd: máy lạnh daikin)…">
          <button type="button" class="bia-btn sm" id="bia-search-btn" style="padding:6px 10px">Tìm</button>
          <button type="button" class="bia-btn alt sm" id="bia-search-clear" title="Ẩn kết quả tìm kiếm" style="padding:6px 7px">×</button>
        </div>
        <div id="bia-search-meta">
          <span id="bia-search-info"></span>
        </div>
        <div id="bia-search-results"></div>
      </div>

      <div id="bia-drop" title="Nhấn để chọn ảnh, kéo thả ảnh vào đây, hoặc nhấn Ctrl + V">
        <b>Kéo thả ảnh hoặc Ctrl + V</b> — <span>tự chuyển JPEG chuẩn · giữ ảnh đến khi hủy</span>
      </div>

      <div class="bia-opts">
        <label>Chất lượng JPG
          <select id="bia-quality">
            <option value="0.8">80%</option>
            <option value="0.9" selected>90%</option>
            <option value="0.95">95%</option>
          </select>
        </label>
        <label>Kích thước tối đa
          <select id="bia-maxdim">
            <option value="0" selected>Giữ nguyên</option>
            <option value="1920">1920 px</option>
            <option value="1600">1600 px</option>
            <option value="1280">1280 px</option>
          </select>
        </label>
        <label title="Bật nếu muốn hỏi xác nhận ngay cả khi chưa phát hiện ảnh cũ">
          <input type="checkbox" id="bia-always-confirm"> Luôn hỏi xác nhận
        </label>
      </div>

      <div id="bia-queue-head">
        <span><b>Ảnh đang giữ: <span id="bia-count">0</span></b> (<span id="bia-sel-count">0</span> đã chọn)</span>
        <div class="bia-row" style="gap:4px">
          <button class="bia-btn alt sm" id="bia-pick">Thêm ảnh</button>
          <button class="bia-btn alt sm" id="bia-clear">Xóa hết</button>
        </div>
      </div>

      <div id="bia-sel-bar">
        <button type="button" class="bia-link-btn" id="bia-sel-all">Chọn hết</button>
        <span>·</span>
        <button type="button" class="bia-link-btn" id="bia-sel-none">Bỏ chọn</button>
      </div>

      <ul id="bia-list"></ul>

      <div id="bia-keep-note">
        Chế độ giữ ảnh đang bật: ảnh không tự mất sau khi tải lên hoặc khi tải lại trang. Bấm <b>×</b> để hủy từng ảnh.
      </div>

      <div id="bia-confirm-box" role="alertdialog" aria-live="assertive">
        <div id="bia-confirm-text"></div>
        <div class="bia-row">
          <button class="bia-btn danger sm" id="bia-confirm-yes">Xác nhận</button>
          <button class="bia-btn alt sm" id="bia-confirm-no">Hủy</button>
        </div>
      </div>

      <button class="bia-btn primary" id="bia-send" disabled>Gửi ảnh vào Beetrack</button>

      <div class="bia-row">
        <button class="bia-btn alt sm" id="bia-arm" style="flex:1 1 auto">Bắt nút Tải lên (thủ công)</button>
        <button class="bia-btn alt sm" id="bia-rescan" style="flex:1 1 auto">Quét lại trường</button>
      </div>

      <div id="bia-status">Sẵn sàng. Dán ảnh (Ctrl+V), kéo thả hoặc chọn tệp rồi bấm “Gửi ảnh vào Beetrack”.</div>

      <details id="bia-log-details">
        <summary>Nhật ký kiểm tra (<span id="bia-log-count">0</span>)</summary>
        <ul id="bia-logs"></ul>
      </details>

      <input id="bia-filepicker" type="file" accept="image/*" multiple hidden>
    </div>
  `;
  document.documentElement.appendChild(panel);

  const lightbox = document.createElement("div");
  lightbox.id = "bia-lightbox";
  lightbox.innerHTML = `
    <div id="bia-lightbox-inner">
      <img id="bia-lightbox-img" alt="Xem trước ảnh lớn">
      <div id="bia-lightbox-bar">
        <span id="bia-lightbox-caption"></span>
        <button type="button" id="bia-lightbox-close">Đóng (Esc)</button>
      </div>
    </div>
  `;
  document.documentElement.appendChild(lightbox);
  const lightboxImg = $("#bia-lightbox-img", lightbox);
  const lightboxCap = $("#bia-lightbox-caption", lightbox);
  const openLightbox = (src, caption = "") => {
    if (!src) return;
    lightboxImg.src = src;
    lightboxCap.textContent = caption;
    lightbox.classList.add("bia-open");
  };
  const closeLightbox = () => {
    lightbox.classList.remove("bia-open");
    lightboxImg.removeAttribute("src");
  };
  lightbox.addEventListener("click", (e) => {
    if (e.target === lightbox) closeLightbox();
  });
  $("#bia-lightbox-close", lightbox).addEventListener("click", closeLightbox);

  const dropEl = $("#bia-drop", panel);
  const listEl = $("#bia-list", panel);
  const statusEl = $("#bia-status", panel);
  const countEl = $("#bia-count", panel);
  const selCountEl = $("#bia-sel-count", panel);
  const selAllBtn = $("#bia-sel-all", panel);
  const selNoneBtn = $("#bia-sel-none", panel);
  const sendBtn = $("#bia-send", panel);
  const armBtn = $("#bia-arm", panel);
  const rescanBtn = $("#bia-rescan", panel);
  const clearBtn = $("#bia-clear", panel);
  const readyEl = $("#bia-ready", panel);
  const readyTextEl = $("#bia-ready-text", panel);
  const pickerEl = $("#bia-filepicker", panel);
  const qualityEl = $("#bia-quality", panel);
  const maxDimEl = $("#bia-maxdim", panel);
  const alwaysConfirmEl = $("#bia-always-confirm", panel);
  const confirmBox = $("#bia-confirm-box", panel);
  const confirmText = $("#bia-confirm-text", panel);
  const confirmYes = $("#bia-confirm-yes", panel);
  const confirmNo = $("#bia-confirm-no", panel);
  const logsEl = $("#bia-logs", panel);
  const logCountEl = $("#bia-log-count", panel);
  const searchInputEl = $("#bia-search-input", panel);
  const searchBtn = $("#bia-search-btn", panel);
  const searchClearBtn = $("#bia-search-clear", panel);
  const searchMetaEl = $("#bia-search-meta", panel);
  const searchInfoEl = $("#bia-search-info", panel);
  const searchResultsEl = $("#bia-search-results", panel);

  function syncPrefsUI() {
    qualityEl.value = String(state.prefs.jpegQuality);
    maxDimEl.value = String(state.prefs.maxDim);
    alwaysConfirmEl.checked = Boolean(state.prefs.alwaysConfirm);
  }

  function setStatus(text, tone = "info") {
    statusEl.textContent = text;
    statusEl.className = tone === "info" ? "" : tone;
  }

  function getSelectedItems() {
    return state.items.filter((x) => x.selected);
  }

  function renderLogs() {
    logCountEl.textContent = String(state.logs.length);
    logsEl.innerHTML = "";
    for (const entry of state.logs) {
      const li = document.createElement("li");
      li.className =
        entry.level === "ok"
          ? "bia-log-ok"
          : entry.level === "warn"
            ? "bia-log-warn"
            : entry.level === "err"
              ? "bia-log-err"
              : "";
      li.textContent = `[${entry.time}] ${entry.msg}`;
      logsEl.appendChild(li);
    }
  }

  function renderStatusBadge(item) {
    const span = document.createElement("span");
    if (item.lastStatus === "ok" && item.sentCount > 0) {
      span.className = "bia-badge ok";
      span.textContent = item.sentCount > 1 ? `Đã gửi ✓ ×${item.sentCount}` : "Đã gửi ✓";
      span.title = item.lastSentAt ? `Lần gửi gần nhất: ${item.lastSentAt}` : "Đã xác nhận trên giao diện";
    } else if (item.lastStatus === "unverified") {
      span.className = "bia-badge warn";
      span.textContent = "Chưa xác nhận";
    } else if (item.lastStatus === "err") {
      span.className = "bia-badge err";
      span.textContent = "Lỗi";
    } else {
      span.className = "bia-badge pending";
      span.textContent = "Chờ gửi";
    }
    return span;
  }

  function render() {
    const selectedItems = getSelectedItems();
    countEl.textContent = String(state.items.length);
    selCountEl.textContent = String(selectedItems.length);
    selAllBtn.disabled = state.items.length === 0 || state.busy;
    selNoneBtn.disabled = selectedItems.length === 0 || state.busy;
    clearBtn.disabled = state.items.length === 0 || state.busy;

    listEl.innerHTML = "";
    state.items.forEach((item) => {
      const li = document.createElement("li");
      li.className = "bia-item";
      if (item.lastStatus === "ok" && item.sentCount > 0) li.classList.add("bia-item-sent");
      if (!item.selected) li.classList.add("bia-item-unselected");

      const chk = document.createElement("input");
      chk.type = "checkbox";
      chk.className = "bia-chk";
      chk.checked = Boolean(item.selected);
      chk.disabled = state.busy;
      chk.title = "Chọn ảnh này để gửi";
      chk.addEventListener("change", () => {
        item.selected = chk.checked;
        idbPutItem(item);
        render();
      });

      const img = document.createElement("img");
      img.className = "bia-thumb";
      img.src = item.previewUrl;
      img.alt = item.file.name;
      img.title = "Bấm để xem ảnh lớn";
      img.addEventListener("click", () => openLightbox(item.previewUrl, item.label ? `${item.label} (${item.file.name})` : item.file.name));

      const meta = document.createElement("div");
      meta.className = "bia-meta";

      const nameRow = document.createElement("div");
      nameRow.className = "bia-name-row";

      const nameDiv = document.createElement("div");
      nameDiv.className = "bia-name";
      nameDiv.textContent = item.file.name;
      nameDiv.title = `${item.origName} → ${item.file.name}`;

      nameRow.appendChild(nameDiv);
      nameRow.appendChild(renderStatusBadge(item));

      const subDiv = document.createElement("div");
      subDiv.className = "bia-sub";
      const fromFmt = formatLabel(item.origType, item.origName);
      subDiv.textContent = `${fromFmt} → JPG · ${item.width}×${item.height} · ${fmtKB(item.jpegSize)}`;

      const labelInput = document.createElement("input");
      labelInput.type = "text";
      labelInput.className = "bia-label-input";
      labelInput.placeholder = "Mã hình / ghi chú (tùy chọn)…";
      labelInput.value = item.label || "";
      labelInput.disabled = state.busy;
      labelInput.addEventListener("change", () => {
        item.label = labelInput.value.trim();
        idbPutItem(item);
      });

      meta.appendChild(nameRow);
      meta.appendChild(subDiv);
      meta.appendChild(labelInput);

      const rmBtn = document.createElement("button");
      rmBtn.className = "bia-rm";
      rmBtn.type = "button";
      rmBtn.title = "Hủy và xóa ảnh này khỏi danh sách";
      rmBtn.textContent = "×";
      rmBtn.disabled = state.busy;
      rmBtn.addEventListener("click", () => removeItem(item.id));

      li.appendChild(chk);
      li.appendChild(img);
      li.appendChild(meta);
      li.appendChild(rmBtn);
      listEl.appendChild(li);
    });

    const locked = state.busy || state.converting > 0;
    sendBtn.disabled = selectedItems.length === 0 || locked;
    if (state.converting > 0) {
      sendBtn.textContent = "Đang chuyển sang JPEG…";
    } else if (state.busy) {
      sendBtn.textContent = "Đang gửi và kiểm tra…";
    } else if (selectedItems.length > 0) {
      sendBtn.textContent = `Gửi ${selectedItems.length} ảnh đã chọn vào Beetrack`;
    } else {
      sendBtn.textContent = "Gửi ảnh vào Beetrack";
    }

    armBtn.textContent = state.armed ? "Hủy chờ nút Tải lên" : "Bắt nút Tải lên (thủ công)";
    armBtn.classList.toggle("armed", state.armed);
    armBtn.classList.toggle("alt", !state.armed);
  }

  function removeItem(id) {
    const idx = state.items.findIndex((x) => x.id === id);
    if (idx === -1) return;
    const [removed] = state.items.splice(idx, 1);
    if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
    idbDeleteItem(id);
    render();
    setStatus(`Đã hủy ảnh ${removed.label || removed.file.name}.`);
    addLog(`Người dùng đã hủy ảnh: ${removed.file.name}`);
  }

  async function clearQueueWithConfirm() {
    if (!state.items.length) return;
    const ok = await showConfirm(
      `Bạn có chắc chắn muốn hủy toàn bộ ${state.items.length} ảnh đang giữ? Thao tác này sẽ xóa cả bản lưu tạm trên trình duyệt.`,
      "Xóa tất cả"
    );
    if (!ok) {
      setStatus("Đã giữ nguyên danh sách ảnh.");
      return;
    }
    for (const item of state.items) {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    }
    state.items = [];
    await idbClearAll();
    render();
    setStatus("Đã hủy toàn bộ ảnh đang giữ.");
    addLog("Người dùng đã xóa hết danh sách ảnh.");
  }

  // ==================== 2. JPEG CONVERSION ====================
  async function verifyJpegBlob(blob) {
    if (!blob || blob.size === 0 || blob.type !== "image/jpeg") {
      throw new Error("Tệp đầu ra không đúng định dạng image/jpeg.");
    }
    const header = new Uint8Array(await blob.slice(0, 3).arrayBuffer());
    if (header[0] !== 0xff || header[1] !== 0xd8 || header[2] !== 0xff) {
      throw new Error("Chữ ký byte JPEG không hợp lệ.");
    }
  }

  async function decodeImageSource(file) {
    if (typeof createImageBitmap === "function") {
      try {
        const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
        return { source: bmp, width: bmp.width, height: bmp.height, cleanup: () => bmp.close?.() };
      } catch {
        try {
          const bmp = await createImageBitmap(file);
          return { source: bmp, width: bmp.width, height: bmp.height, cleanup: () => bmp.close?.() };
        } catch {
          // Fall through to HTMLImageElement
        }
      }
    }

    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Trình duyệt không giải mã được tệp ảnh này."));
        el.src = url;
      });
      return {
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => URL.revokeObjectURL(url)
      };
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
  }

  async function convertToStandardJpeg(file, index) {
    const quality = Math.min(0.98, Math.max(0.5, Number(state.prefs.jpegQuality) || 0.9));
    const maxDim = Math.max(0, Number(state.prefs.maxDim) || 0);

    const decoded = await decodeImageSource(file);
    try {
      let w = decoded.width;
      let h = decoded.height;
      if (!w || !h) throw new Error("Kích thước ảnh không hợp lệ.");

      if (maxDim > 0 && (w > maxDim || h > maxDim)) {
        const scale = Math.min(maxDim / w, maxDim / h);
        w = Math.max(1, Math.round(w * scale));
        h = Math.max(1, Math.round(h * scale));
      }

      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) throw new Error("Không khởi tạo được canvas để chuyển JPEG.");

      // Fill white background so transparent PNG/WebP doesn't turn black
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(decoded.source, 0, 0, w, h);

      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Không xuất được dữ liệu JPEG."))),
          "image/jpeg",
          quality
        );
      });

      await verifyJpegBlob(blob);

      const name = toJpegFilename(file.name, index);
      const jpegFile = new File([blob], name, {
        type: "image/jpeg",
        lastModified: Date.now()
      });

      return { jpegFile, width: w, height: h };
    } finally {
      decoded.cleanup();
    }
  }

  async function addFiles(fileList, sourceLabel = "tệp", opts = {}) {
    const raw = [...(fileList || [])].filter(Boolean);
    const incoming = raw.filter((f) => {
      if (f.type && f.type.startsWith("image/")) return true;
      return /\.(jpe?g|png|webp|gif|bmp|avif|tiff?|heic|heif)$/i.test(f.name || "");
    });

    if (!incoming.length) {
      setStatus("Không tìm thấy dữ liệu ảnh hợp lệ. Hãy sao chép ảnh hoặc chọn tệp hình ảnh.", "warn");
      return;
    }

    state.converting += incoming.length;
    render();
    setStatus(`Đang chuyển ${incoming.length} ảnh từ ${sourceLabel} sang JPEG chuẩn…`, "busy");

    let added = 0;
    let skippedDup = 0;
    const errors = [];
    const addedItems = [];

    for (const f of incoming) {
      const sig = `${f.name}|${f.size}|${f.lastModified}`;
      if (state.items.some((x) => x.sig === sig)) {
        skippedDup++;
        state.converting = Math.max(0, state.converting - 1);
        continue;
      }

      try {
        const nextIdx = ++state.seq;
        const { jpegFile, width, height } = await convertToStandardJpeg(f, nextIdx);
        const previewUrl = URL.createObjectURL(jpegFile);
        const item = {
          id: `bia_${nextIdx}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          file: jpegFile,
          previewUrl,
          origName: f.name || `clipboard_${nextIdx}`,
          origType: f.type || "image/unknown",
          origSize: f.size || 0,
          jpegSize: jpegFile.size,
          width,
          height,
          sig,
          label: opts.prefillLabel ? String(opts.prefillLabel).trim().slice(0, 80) : "",
          selected: true,
          sentCount: 0,
          lastSentAt: "",
          lastStatus: "pending",
          createdAt: Date.now()
        };
        state.items.push(item);
        addedItems.push(item);
        await idbPutItem(item);
        added++;
        addLog(`Đã thêm & lưu JPEG: ${jpegFile.name} (${width}×${height}, ${fmtKB(jpegFile.size)})`, "ok");
      } catch (err) {
        const msg = `${f.name || "ảnh"}: ${err.message}`;
        errors.push(msg);
        addLog(`Lỗi chuyển JPEG (${msg})`, "err");
      } finally {
        state.converting = Math.max(0, state.converting - 1);
      }
    }

    render();

    if (errors.length) {
      setStatus(
        `Đã thêm ${added} ảnh JPEG. Lỗi ${errors.length} ảnh:\n- ${errors.join("\n- ")}`,
        added > 0 ? "warn" : "err"
      );
    } else if (added > 0) {
      const dupNote = skippedDup ? ` (bỏ qua ${skippedDup} ảnh trùng)` : "";
      setStatus(`Đã thêm và giữ ${added} ảnh JPEG chuẩn${dupNote}. Ảnh sẽ không mất cho đến khi bạn tự hủy.`, "ok");
    } else if (skippedDup) {
      setStatus("Ảnh này đã có sẵn trong danh sách đang giữ.", "warn");
    }
    return addedItems;
  }

  // ==================== 3. SMART INPUT DISCOVERY ====================
  function collectFileInputs(root = document, visited = new Set()) {
    const results = [];
    if (!root || visited.has(root)) return results;
    visited.add(root);

    let nodes = [];
    try {
      nodes = root.querySelectorAll("*");
    } catch {
      return results;
    }

    for (const el of nodes) {
      if (el.id === "bia-panel" || panel.contains(el)) continue;
      if (el.tagName === "INPUT" && el.type === "file" && el.id !== "bia-filepicker" && !el.disabled) {
        results.push(el);
      }
      if (el.shadowRoot) {
        results.push(...collectFileInputs(el.shadowRoot, visited));
      }
      if (el.tagName === "IFRAME") {
        try {
          if (el.contentDocument) {
            results.push(...collectFileInputs(el.contentDocument, visited));
          }
        } catch {
          // Cross-origin iframe
        }
      }
    }
    return results;
  }

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function getActiveModal() {
    const modals = [...document.querySelectorAll('[role="dialog"], .modal.show, .modal.in, .ant-modal-wrap, .el-dialog__wrapper, .p-dialog, .swal2-popup')];
    const visible = modals.filter(isElementVisible);
    return visible.length ? visible[visible.length - 1] : null;
  }

  function getLabelText(input) {
    const parts = [];
    if (input.id) {
      try {
        const lbl = document.querySelector(`label[for="${CSS.escape(input.id)}"]`);
        if (lbl) parts.push(lbl.textContent || "");
      } catch {
        // ignore invalid selector
      }
    }
    const parentLabel = input.closest("label");
    if (parentLabel) parts.push(parentLabel.textContent || "");
    const container = findUploadContainer(input);
    if (container) parts.push((container.innerText || "").slice(0, 240));
    return parts.join(" ").toLowerCase();
  }

  function isImageAccept(acceptStr) {
    const a = (acceptStr || "").toLowerCase();
    if (!a) return { acceptsImage: true, explicitImage: false, explicitNonImage: false };
    const explicitImage = /image\/|\.(jpe?g|png|webp|gif|bmp)/i.test(a);
    const explicitNonImage = !explicitImage && /\.(pdf|docx?|xlsx?|csv|zip|rar|txt|mp4|mp3)/i.test(a);
    return { acceptsImage: !explicitNonImage, explicitImage, explicitNonImage };
  }

  function scoreInput(input, activeModal) {
    let score = 0;
    const { explicitImage, explicitNonImage } = isImageAccept(input.getAttribute("accept"));
    if (explicitImage) score += 45;
    if (explicitNonImage) score -= 100;

    if (activeModal && activeModal.contains(input)) score += 60;
    else if (activeModal) score -= 20;

    if (isElementVisible(input)) score += 20;
    else {
      const container = findUploadContainer(input);
      if (container && isElementVisible(container)) score += 18;
    }

    if (state.lastInput && state.lastInput === input && input.isConnected) score += 12;

    const attrText = [
      input.id,
      input.name,
      input.className,
      input.getAttribute("aria-label"),
      input.getAttribute("title"),
      input.getAttribute("data-testid")
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    const labelText = getLabelText(input);
    const combined = `${attrText} ${labelText}`;

    if (/(image|img|photo|picture|avatar|thumbnail|anh|ảnh|hình|minh\s*chứng|chứng\s*từ|tài\s*sản|asset)/i.test(combined)) {
      score += 30;
    }
    if (/(upload|tải\s*lên|chọn\s*ảnh|đính\s*kèm|dropzone)/i.test(combined)) {
      score += 15;
    }
    if (/(excel|csv|pdf|import\s*file|tài\s*liệu)/i.test(combined) && !explicitImage) {
      score -= 35;
    }

    return score;
  }

  function findBestFileInput() {
    const inputs = collectFileInputs();
    if (!inputs.length) return { best: null, inputs: [], ambiguous: false, candidates: [] };

    const activeModal = getActiveModal();
    const ranked = inputs
      .map((input) => ({ input, score: scoreInput(input, activeModal) }))
      .filter((x) => x.score > -50)
      .sort((a, b) => b.score - a.score);

    if (!ranked.length) return { best: null, inputs, ambiguous: false, candidates: [] };

    if (ranked.length === 1) {
      return { best: ranked[0].input, inputs, ambiguous: false, candidates: ranked };
    }

    const gap = ranked[0].score - ranked[1].score;
    const ambiguous = gap < 15;
    return {
      best: ambiguous ? null : ranked[0].input,
      inputs,
      ambiguous,
      candidates: ranked
    };
  }

  function updateReadiness() {
    const res = findBestFileInput();
    if (res.best) {
      readyEl.className = "ready";
      const multiLabel = res.best.multiple ? "nhiều ảnh" : "1 ảnh/lần";
      readyTextEl.textContent = `Trường tải ảnh đã sẵn sàng (${multiLabel}, không mở cửa sổ tệp)`;
    } else if (res.ambiguous && res.candidates.length > 1) {
      readyEl.className = "multi";
      readyTextEl.textContent = `Tìm thấy ${res.candidates.length} trường tải ảnh — dùng “Bắt nút Tải lên” nếu cần chọn đúng`;
    } else {
      readyEl.className = "none";
      readyTextEl.textContent = "Chưa thấy trường tải ảnh sẵn sàng trên màn hình hiện tại";
    }
    return res;
  }

  // ==================== 5. EXISTING IMAGE DETECTION & CONFIRM ====================
  function findUploadContainer(input) {
    if (!input) return null;
    const selectors = [
      ".ant-upload-wrapper",
      ".el-upload",
      ".dropzone",
      ".upload-area",
      ".image-upload",
      ".avatar-uploader",
      ".form-group",
      ".field",
      ".card",
      "[role='dialog']",
      ".modal-body"
    ];
    for (const sel of selectors) {
      const match = input.closest(sel);
      if (match && match !== document.body && match !== document.documentElement) {
        return match;
      }
    }
    let cur = input.parentElement;
    for (let i = 0; i < 4 && cur && cur !== document.body; i++) {
      if (cur.querySelector("img, [style*='background-image']")) return cur;
      cur = cur.parentElement;
    }
    return input.parentElement || document.body;
  }

  function getRealImagesInContainer(container) {
    if (!container) return [];
    const imgs = [...container.querySelectorAll("img")].filter((img) => {
      if (panel.contains(img)) return false;
      const src = (img.currentSrc || img.getAttribute("src") || "").trim();
      if (!src) return false;
      if (/placeholder|no[-_]?image|empty|default[-_]?avatar|spinner|loading|logo|icon/i.test(src)) {
        return false;
      }
      if (/^data:image\/svg\+xml/i.test(src)) return false;
      const w = img.naturalWidth || img.getBoundingClientRect().width;
      const h = img.naturalHeight || img.getBoundingClientRect().height;
      return w >= 40 && h >= 40;
    });
    return imgs;
  }

  function getBackgroundImageUrls(container) {
    if (!container) return [];
    const urls = [];
    const els = [container, ...container.querySelectorAll("[style*='background-image']")];
    for (const el of els) {
      if (panel.contains(el)) continue;
      const bg = getComputedStyle(el).backgroundImage || "";
      const match = bg.match(/url\((['"]?)(.*?)\1\)/i);
      if (match && match[2] && !/placeholder|no[-_]?image|icon|svg/i.test(match[2])) {
        const r = el.getBoundingClientRect();
        if (r.width >= 40 && r.height >= 40) urls.push(match[2]);
      }
    }
    return [...new Set(urls)];
  }

  function detectExistingImage(input) {
    const reasons = [];
    const inputFiles = input?.files ? [...input.files] : [];
    if (inputFiles.length > 0) {
      reasons.push(`trường tệp đang có ${inputFiles.length} tệp (${inputFiles.map((f) => f.name).slice(0, 2).join(", ")})`);
    }
    const container = findUploadContainer(input);
    const imgs = getRealImagesInContainer(container);
    if (imgs.length > 0) {
      reasons.push(`phát hiện ${imgs.length} ảnh đang hiển thị trong khung tải ảnh`);
    }
    const bgs = getBackgroundImageUrls(container);
    if (bgs.length > 0) {
      reasons.push(`phát hiện ${bgs.length} ảnh nền xem trước trong khung tải ảnh`);
    }
    return {
      hasExisting: reasons.length > 0,
      reasons,
      container,
      imgs,
      bgs
    };
  }

  function showConfirm(message, yesLabel = "Xác nhận thay thế") {
    return new Promise((resolve) => {
      state.pendingConfirm = resolve;
      confirmText.textContent = message;
      confirmYes.textContent = yesLabel;
      confirmBox.classList.add("bia-open");
      confirmYes.focus();
    });
  }

  function hideConfirm(result = null) {
    confirmBox.classList.remove("bia-open");
    if (state.pendingConfirm) {
      const fn = state.pendingConfirm;
      state.pendingConfirm = null;
      fn(Boolean(result));
    }
  }

  confirmYes.addEventListener("click", () => hideConfirm(true));
  confirmNo.addEventListener("click", () => hideConfirm(false));

  // ==================== 6. REAL DOM VERIFICATION ====================
  const ERROR_RE = /(lỗi|không hợp lệ|không hỗ trợ|quá lớn|vượt quá|thất bại|từ chối|upload fail|failed|error|invalid|unsupported|too large|max(imum)?\s*size|rejected)/i;

  function snapshotErrorTexts() {
    const sels = '[role="alert"], .toast, .alert-danger, .ant-message-error, .ant-notification-notice-error, .el-message--error, .error, .invalid-feedback, .text-danger';
    const set = new Set();
    for (const el of document.querySelectorAll(sels)) {
      if (panel.contains(el)) continue;
      if (!isElementVisible(el)) continue;
      const t = (el.innerText || "").trim();
      if (t) set.add(t.slice(0, 200));
    }
    return set;
  }

  function snapshotContainer(container) {
    const imgSrcs = new Set(getRealImagesInContainer(container).map((i) => i.currentSrc || i.src));
    const bgs = new Set(getBackgroundImageUrls(container));
    const text = (container?.innerText || "").toLowerCase();
    return { imgSrcs, bgs, text };
  }

  function detectNewError(beforeErrors) {
    const afterErrors = snapshotErrorTexts();
    for (const t of afterErrors) {
      if (!beforeErrors.has(t) && ERROR_RE.test(t)) return t;
    }
    return null;
  }

  function inputHasInjectedFiles(input, sentFiles) {
    if (!input || !input.isConnected) return false;
    const current = [...(input.files || [])];
    if (!current.length) return false;
    return sentFiles.every((sf) =>
      current.some((cf) => cf.name === sf.name && cf.size === sf.size && cf.type === "image/jpeg")
    );
  }

  function assignFilesToInput(input, files) {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(f);
    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "files")?.set;
    if (nativeSetter) {
      nativeSetter.call(input, dt.files);
    } else {
      input.files = dt.files;
    }
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    input.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  }

  async function verifyInjection(input, container, sentItems, beforeSnap, beforeErrors) {
    const sentFiles = sentItems.map((x) => x.file);
    const sentNamesLower = sentFiles.map((f) => f.name.toLowerCase());

    let sawVisualChange = false;
    let visualReason = "";
    let errorMsg = null;

    const evaluate = () => {
      const err = detectNewError(beforeErrors);
      if (err) {
        errorMsg = err;
        return "done";
      }

      const afterSnap = snapshotContainer(container);
      for (const src of afterSnap.imgSrcs) {
        if (!beforeSnap.imgSrcs.has(src)) {
          sawVisualChange = true;
          visualReason = "ảnh xem trước mới đã xuất hiện";
          return "done";
        }
      }
      for (const bg of afterSnap.bgs) {
        if (!beforeSnap.bgs.has(bg)) {
          sawVisualChange = true;
          visualReason = "ảnh nền xem trước đã cập nhật";
          return "done";
        }
      }
      for (const name of sentNamesLower) {
        if (name && !beforeSnap.text.includes(name) && afterSnap.text.includes(name)) {
          sawVisualChange = true;
          visualReason = `tên tệp ${name} đã hiển thị trên giao diện`;
          return "done";
        }
      }
      return "pending";
    };

    await new Promise((resolve) => {
      let finished = false;
      let timer = null;
      const observers = [];

      const finish = () => {
        if (finished) return;
        finished = true;
        if (timer) clearTimeout(timer);
        for (const o of observers) o.disconnect();
        resolve();
      };

      const check = () => {
        if (evaluate() === "done") finish();
      };

      try {
        const obs = new MutationObserver(() => check());
        obs.observe(container || document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["src", "style", "class"]
        });
        observers.push(obs);
        if (container && container !== document.body) {
          const bodyObs = new MutationObserver(() => check());
          bodyObs.observe(document.body, { childList: true, subtree: true });
          observers.push(bodyObs);
        }
      } catch {
        // ignore observer failures
      }

      setTimeout(check, 150);
      setTimeout(check, 550);
      setTimeout(check, 1250);
      setTimeout(check, 2400);
      timer = setTimeout(() => {
        check();
        finish();
      }, 3800);
    });

    if (errorMsg) {
      return { status: "error", detail: `Phát hiện thông báo lỗi: "${errorMsg}"` };
    }

    const retained = inputHasInjectedFiles(input, sentFiles);
    if (sawVisualChange && retained) {
      return { status: "ok", detail: `Đã xác nhận: ${visualReason} và trường tệp đang giữ ${sentFiles.length} ảnh JPEG.` };
    }
    if (sawVisualChange) {
      return { status: "ok", detail: `Đã xác nhận: ${visualReason}.` };
    }
    if (retained) {
      return {
        status: "unverified",
        detail: `Trường tệp đang giữ ${sentFiles.length} ảnh JPEG, nhưng chưa thấy ảnh xem trước trên Beetrack thay đổi sau 3,8 giây. Hãy kiểm tra trực tiếp trước khi lưu.`
      };
    }
    return {
      status: "unverified",
      detail: "Đã gửi sự kiện input/change nhưng trường tệp không còn giữ tệp và chưa thấy ảnh xem trước mới. KHÔNG coi là thành công — hãy kiểm tra trên Beetrack hoặc thử “Bắt nút Tải lên (thủ công)”."
    };
  }

  async function executeSend(input, overrideItems = null) {
    if (state.busy) return;
    const selectedItems = Array.isArray(overrideItems) && overrideItems.length
      ? overrideItems
      : getSelectedItems();
    if (!selectedItems.length) {
      setStatus("Hãy tích chọn ít nhất 1 ảnh trong danh sách để gửi.", "warn");
      return;
    }
    if (!input || input.type !== "file" || !input.isConnected) {
      setStatus("Không xác định được trường tải ảnh hợp lệ.", "err");
      return;
    }

    const supportsMultiple = Boolean(input.multiple);
    const toSend = supportsMultiple ? selectedItems : [selectedItems[0]];
    const skippedCount = selectedItems.length - toSend.length;

    const existing = detectExistingImage(input);
    if (existing.hasExisting || state.prefs.alwaysConfirm) {
      const reasonLine = existing.hasExisting
        ? `Phát hiện dữ liệu cũ: ${existing.reasons.join("; ")}.`
        : "Chế độ luôn hỏi xác nhận đang bật.";
      const displayNames = toSend.map((x) => x.label ? `${x.label} (${x.file.name})` : x.file.name).join(", ");
      const msg = `${reasonLine}\nBạn có chắc chắn muốn nạp ${toSend.length} ảnh JPEG (${displayNames}) không?`;
      const ok = await showConfirm(msg, "Xác nhận thay thế");
      if (!ok) {
        setStatus("Đã hủy thay thế. Danh sách ảnh vẫn được giữ nguyên.", "warn");
        addLog("Người dùng đã hủy thao tác thay thế ảnh cũ.", "warn");
        return;
      }
    }

    state.busy = true;
    state.lastInput = input;
    render();
    setStatus(`Đang nạp ${toSend.length} ảnh JPEG và kiểm tra phản hồi thực tế trên Beetrack…`, "busy");

    const beforeSnap = snapshotContainer(existing.container);
    const beforeErrors = snapshotErrorTexts();

    try {
      assignFilesToInput(input, toSend.map((x) => x.file));
    } catch (err) {
      state.busy = false;
      render();
      setStatus(`Không thể nạp ảnh vào trường tải tệp: ${err.message}`, "err");
      addLog(`Lỗi gán DataTransfer: ${err.message}`, "err");
      return;
    }

    const result = await verifyInjection(input, existing.container, toSend, beforeSnap, beforeErrors);
    state.busy = false;

    if (state.armed) {
      state.armed = false;
      setPageHookArmed(false);
    }

    const sentTime = nowTime();
    for (const item of toSend) {
      if (result.status === "ok") {
        item.sentCount = (item.sentCount || 0) + 1;
        item.lastSentAt = sentTime;
        item.lastStatus = "ok";
      } else if (result.status === "error") {
        item.lastStatus = "err";
      } else {
        item.lastStatus = "unverified";
      }
      idbPutItem(item);
    }

    if (result.status === "ok") {
      const extra = skippedCount > 0
        ? ` (Trường này chỉ nhận 1 ảnh/lần nên ${skippedCount} ảnh đã chọn khác chưa được gửi.)`
        : "";
      setStatus(
        `${result.detail}${extra}\nẢnh VẪN ĐƯỢC GIỮ trong danh sách để bạn dùng lại cho đến khi tự bấm × hoặc Xóa hết. Hãy kiểm tra và bấm Lưu trên Beetrack nếu cần.`,
        "ok"
      );
      addLog(result.detail, "ok");
    } else if (result.status === "error") {
      setStatus(`Gửi thất bại — ${result.detail}\nẢnh vẫn được giữ nguyên trong danh sách.`, "err");
      addLog(result.detail, "err");
    } else {
      setStatus(`Chưa xác nhận được — ${result.detail}\nẢnh VẪN được giữ nguyên trong danh sách.`, "warn");
      addLog(result.detail, "warn");
    }

    render();
    updateReadiness();
  }

  // ==================== 7. AUTO IMAGE SEARCH (3 BEST RESULTS) ====================
  function sendBgMessage(payload) {
    return new Promise((resolve, reject) => {
      try {
        if (!chrome?.runtime?.sendMessage) {
          reject(new Error("Không kết nối được service worker của tiện ích."));
          return;
        }
        chrome.runtime.sendMessage(payload, (response) => {
          const err = chrome.runtime.lastError;
          if (err) {
            reject(new Error(err.message || "Lỗi kết nối background worker."));
            return;
          }
          resolve(response);
        });
      } catch (e) {
        reject(e);
      }
    });
  }

  function dataUrlToFile(dataUrl, rawName) {
    const parts = String(dataUrl || "").split(",");
    if (parts.length < 2) throw new Error("Dữ liệu ảnh tải về không hợp lệ.");
    const meta = parts[0];
    const mimeMatch = meta.match(/data:([^;]+);base64/i);
    const mime = mimeMatch ? mimeMatch[1] : "image/jpeg";
    const binStr = atob(parts[1]);
    const len = binStr.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binStr.charCodeAt(i);
    const safeName = String(rawName || "web_image")
      .replace(/[^\p{L}\p{N}_-]+/gu, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48) || "web_image";
    const ext = mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg";
    return new File([bytes], `${safeName}.${ext}`, {
      type: mime,
      lastModified: Date.now()
    });
  }

  function renderSearchResults() {
    searchBtn.disabled = state.searching;
    searchBtn.textContent = state.searching ? "Đang tìm…" : "Tìm";

    if (!state.searchResults.length) {
      searchResultsEl.classList.remove("bia-open");
      searchResultsEl.innerHTML = "";
      if (state.searchQuery && !state.searching) {
        searchMetaEl.classList.add("bia-open");
        searchInfoEl.textContent = `Không có kết quả cho “${state.searchQuery}”.`;
      } else {
        searchMetaEl.classList.remove("bia-open");
        searchInfoEl.textContent = "";
      }
      return;
    }

    searchMetaEl.classList.add("bia-open");
    searchInfoEl.textContent = `3 ảnh phù hợp nhất từ ${state.searchSource} cho “${state.searchQuery}”`;
    searchResultsEl.classList.add("bia-open");
    searchResultsEl.innerHTML = "";

    for (const r of state.searchResults) {
      const card = document.createElement("div");
      card.className = "bia-res-card";

      const imgWrap = document.createElement("div");
      imgWrap.className = "bia-res-img-wrap";
      imgWrap.title = "Bấm để phóng to xem rõ ảnh";

      const img = document.createElement("img");
      img.className = "bia-res-thumb";
      img.src = r.thumbUrl || r.imageUrl;
      img.alt = r.title || state.searchQuery;
      img.loading = "lazy";
      img.referrerPolicy = "no-referrer";
      img.addEventListener("error", () => {
        if (r.imageUrl && img.src !== r.imageUrl) img.src = r.imageUrl;
      }, { once: true });

      imgWrap.appendChild(img);
      imgWrap.addEventListener("click", () => openLightbox(r.imageUrl || r.thumbUrl, `${r.title || state.searchQuery} (${r.source})`));

      const body = document.createElement("div");
      body.className = "bia-res-body";

      const title = document.createElement("div");
      title.className = "bia-res-title";
      title.textContent = r.title || state.searchQuery;
      title.title = `${r.title || state.searchQuery} (${r.source})`;

      const actions = document.createElement("div");
      actions.className = "bia-res-actions";

      const isLoadingThis = state.downloadingId === r.id;
      const anyBusy = state.busy || state.converting > 0 || Boolean(state.downloadingId);

      const assignBtn = document.createElement("button");
      assignBtn.type = "button";
      assignBtn.className = "bia-res-btn assign";
      assignBtn.textContent = isLoadingThis ? "Đang tải…" : "Gán ảnh này";
      assignBtn.disabled = anyBusy;
      assignBtn.addEventListener("click", () => pickSearchImage(r, true));

      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "bia-res-btn save";
      saveBtn.textContent = "+ Lưu chờ";
      saveBtn.disabled = anyBusy;
      saveBtn.addEventListener("click", () => pickSearchImage(r, false));

      actions.appendChild(assignBtn);
      actions.appendChild(saveBtn);
      body.appendChild(title);
      body.appendChild(actions);
      card.appendChild(imgWrap);
      card.appendChild(body);
      searchResultsEl.appendChild(card);
    }
  }

  async function runImageSearch() {
    const q = (searchInputEl.value || "").trim();
    if (!q) {
      setStatus("Hãy nhập mô tả ảnh cần tìm trước khi bấm Tìm.", "warn");
      searchInputEl.focus();
      return;
    }
    state.searching = true;
    state.searchQuery = q;
    state.searchResults = [];
    renderSearchResults();
    setStatus(`Đang tìm 3 ảnh phù hợp nhất cho “${q}”…`, "busy");

    try {
      const res = await sendBgMessage({ type: "BIA_SEARCH_IMAGES", query: q });
      if (!res || !res.ok || !Array.isArray(res.results) || !res.results.length) {
        state.searchResults = [];
        state.searchSource = "";
        setStatus(res?.error || "Không tìm thấy ảnh phù hợp. Hãy thử từ khóa ngắn hoặc khác hơn.", "warn");
        addLog(`Tìm ảnh thất bại: "${q}"`, "warn");
      } else {
        state.searchResults = res.results.slice(0, 3);
        state.searchSource = res.source || "Web";
        setStatus(`Đã tìm thấy ${state.searchResults.length} ảnh từ ${state.searchSource}. Chọn ảnh phù hợp rồi bấm “Gán ảnh này” hoặc “+ Lưu chờ”.`, "ok");
        addLog(`Tìm được ${state.searchResults.length} ảnh (${state.searchSource}) cho "${q}".`, "ok");
      }
    } catch (err) {
      state.searchResults = [];
      setStatus(`Lỗi tìm kiếm ảnh: ${err.message}`, "err");
      addLog(`Lỗi tìm kiếm ảnh: ${err.message}`, "err");
    } finally {
      state.searching = false;
      renderSearchResults();
    }
  }

  async function pickSearchImage(resultItem, assignNow) {
    if (state.busy || state.converting > 0 || state.downloadingId) return;
    state.downloadingId = resultItem.id;
    renderSearchResults();
    setStatus(`Đang tải ảnh “${resultItem.title}” và chuyển sang JPEG chuẩn…`, "busy");

    let addedItems = [];
    try {
      const dl = await sendBgMessage({
        type: "BIA_DOWNLOAD_IMAGE",
        imageUrl: resultItem.imageUrl,
        thumbUrl: resultItem.thumbUrl
      });
      if (!dl || !dl.ok || !dl.dataUrl) {
        throw new Error(dl?.error || "Không tải được dữ liệu ảnh.");
      }

      const rawFile = dataUrlToFile(dl.dataUrl, state.searchQuery || resultItem.title);
      addedItems = await addFiles([rawFile], `tìm kiếm (${resultItem.source})`, {
        prefillLabel: state.searchQuery || resultItem.title
      });
    } catch (err) {
      setStatus(`Không lấy được ảnh đã chọn: ${err.message}`, "err");
      addLog(`Lỗi tải ảnh từ mạng: ${err.message}`, "err");
    } finally {
      state.downloadingId = null;
      renderSearchResults();
    }

    if (!assignNow || !addedItems.length) return;

    const targetItem = addedItems[0];
    const res = updateReadiness();
    if (res.best) {
      await executeSend(res.best, [targetItem]);
      return;
    }
    if (res.ambiguous && res.candidates.length > 1) {
      // Unselect others? Keep user's selection intact and arm manual capture with guidance
      state.armed = true;
      setPageHookArmed(true);
      render();
      setStatus(
        `Đã lưu JPEG “${targetItem.file.name}” vào danh sách giữ ảnh. Vì có ${res.candidates.length} trường tải ảnh, hãy bấm đúng nút Tải lên trên Beetrack hoặc tích chọn riêng ảnh này rồi bấm Gửi.`,
        "warn"
      );
      return;
    }
    setStatus(
      `Đã lưu JPEG “${targetItem.file.name}” vào danh sách giữ ảnh. Chưa thấy trường tải ảnh sẵn sàng — khi mở hồ sơ tài sản, bấm “Gửi ảnh đã chọn vào Beetrack”.`,
      "warn"
    );
  }

  searchBtn.addEventListener("click", runImageSearch);
  searchInputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      runImageSearch();
    }
  });
  searchClearBtn.addEventListener("click", () => {
    searchInputEl.value = "";
    state.searchQuery = "";
    state.searchResults = [];
    state.searchSource = "";
    renderSearchResults();
  });

  // ==================== EVENTS ====================
  $("#bia-min", panel).addEventListener("click", () => panel.classList.toggle("bia-collapsed"));
  $("#bia-pick", panel).addEventListener("click", () => pickerEl.click());
  dropEl.addEventListener("click", () => pickerEl.click());
  pickerEl.addEventListener("change", (e) => {
    if (e.target.files?.length) addFiles(e.target.files, "máy tính");
    e.target.value = "";
  });
  clearBtn.addEventListener("click", () => clearQueueWithConfirm());

  selAllBtn.addEventListener("click", () => {
    for (const item of state.items) {
      item.selected = true;
      idbPutItem(item);
    }
    render();
  });
  selNoneBtn.addEventListener("click", () => {
    for (const item of state.items) {
      item.selected = false;
      idbPutItem(item);
    }
    render();
  });

  qualityEl.addEventListener("change", () => {
    state.prefs.jpegQuality = Number(qualityEl.value) || 0.9;
    savePrefs();
    addLog(`Đặt chất lượng JPEG: ${Math.round(state.prefs.jpegQuality * 100)}%`);
  });
  maxDimEl.addEventListener("change", () => {
    state.prefs.maxDim = Number(maxDimEl.value) || 0;
    savePrefs();
    addLog(state.prefs.maxDim ? `Giới hạn cạnh tối đa: ${state.prefs.maxDim} px` : "Giữ nguyên kích thước gốc");
  });
  alwaysConfirmEl.addEventListener("change", () => {
    state.prefs.alwaysConfirm = alwaysConfirmEl.checked;
    savePrefs();
  });

  rescanBtn.addEventListener("click", () => {
    const res = updateReadiness();
    if (res.best) {
      setStatus("Đã tìm thấy trường tải ảnh sẵn sàng. Có thể bấm “Gửi ảnh vào Beetrack” ngay.", "ok");
    } else if (res.ambiguous) {
      setStatus(`Tìm thấy ${res.candidates.length} trường tải ảnh có độ ưu tiên tương đương. Hãy dùng “Bắt nút Tải lên (thủ công)”.`, "warn");
    } else {
      setStatus("Chưa thấy trường tải ảnh trên màn hình. Hãy mở hồ sơ/cửa sổ tải ảnh rồi quét lại.", "warn");
    }
  });

  armBtn.addEventListener("click", () => {
    state.armed = !state.armed;
    setPageHookArmed(state.armed);
    render();
    if (state.armed) {
      setStatus("Đang chờ bạn bấm nút Tải lên trên Beetrack. Cửa sổ chọn tệp sẽ bị chặn để nạp ảnh JPEG trực tiếp.", "busy");
      addLog("Bật chế độ bắt nút Tải lên thủ công.");
    } else {
      setStatus("Đã tắt chế độ bắt nút Tải lên thủ công.");
    }
  });

  // One-click send button
  sendBtn.addEventListener("click", () => {
    if (state.busy || state.converting > 0) return;
    const res = updateReadiness();
    if (res.best) {
      executeSend(res.best);
      return;
    }
    if (res.ambiguous && res.candidates.length > 1) {
      state.armed = true;
      setPageHookArmed(true);
      render();
      setStatus(
        `Có ${res.candidates.length} trường tải ảnh nên không tự đoán để tránh gửi nhầm. Đã bật sẵn chế độ bắt nút: bạn chỉ cần nhấn đúng nút Tải lên trên Beetrack (không mở cửa sổ tệp).`,
        "warn"
      );
      return;
    }
    setStatus(
      "Chưa thấy trường tải ảnh sẵn sàng trên trang. Hãy mở hồ sơ tài sản hoặc bấm “Bắt nút Tải lên (thủ công)” rồi nhấn nút Tải lên trên Beetrack.",
      "warn"
    );
  });

  // Drag & drop on dropzone and whole panel
  const hasFiles = (dt) => dt && [...(dt.types || [])].includes("Files");
  for (const ev of ["dragenter", "dragover"]) {
    dropEl.addEventListener(ev, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropEl.classList.add("bia-over");
      panel.classList.add("bia-drag-panel");
    });
    panel.addEventListener(ev, (e) => {
      if (!hasFiles(e.dataTransfer)) return;
      e.preventDefault();
      panel.classList.add("bia-drag-panel");
    });
  }
  for (const ev of ["dragleave", "drop"]) {
    dropEl.addEventListener(ev, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropEl.classList.remove("bia-over");
      panel.classList.remove("bia-drag-panel");
    });
    panel.addEventListener(ev, (e) => {
      if (ev === "drop") {
        e.preventDefault();
        panel.classList.remove("bia-drag-panel");
        dropEl.classList.remove("bia-over");
      }
      if (ev === "dragleave" && !panel.contains(e.relatedTarget)) {
        panel.classList.remove("bia-drag-panel");
      }
    });
  }
  dropEl.addEventListener("drop", (e) => {
    if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files, "kéo thả");
  });
  panel.addEventListener("drop", (e) => {
    if (e.target === dropEl || dropEl.contains(e.target)) return;
    if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files, "kéo thả");
  });

  // Global Ctrl + V paste (works anywhere on page when clipboard contains an image)
  document.addEventListener("paste", (e) => {
    const cd = e.clipboardData;
    if (!cd) return;

    const itemFiles = [...(cd.items || [])]
      .filter((i) => i.kind === "file" && i.type.startsWith("image/"))
      .map((i) => i.getAsFile())
      .filter(Boolean);
    const directFiles = [...(cd.files || [])].filter((f) => f.type.startsWith("image/"));
    const files = itemFiles.length ? itemFiles : directFiles;

    if (!files.length) return;

    const insidePanel = panel.contains(e.target);
    const targetTag = (e.target?.tagName || "").toUpperCase();
    const isTextField =
      targetTag === "INPUT" ||
      targetTag === "TEXTAREA" ||
      Boolean(e.target?.isContentEditable);

    if (insidePanel || !isTextField || (targetTag === "INPUT" && e.target.type === "file")) {
      e.preventDefault();
      e.stopPropagation();
      addFiles(files, "Ctrl + V");
    }
  }, true);

  // Escape closes confirm box
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (lightbox.classList.contains("bia-open")) {
        closeLightbox();
      } else if (state.pendingConfirm) {
        hideConfirm(false);
      }
    }
  });

  // Capture direct click on input[type="file"] or <label for="..."> while armed
  document.addEventListener("click", (e) => {
    if (!state.armed || !getSelectedItems().length) return;
    if (panel.contains(e.target)) return;

    let input = e.target?.closest?.('input[type="file"]');
    if (!input) {
      const label = e.target?.closest?.("label");
      if (label) {
        if (label.htmlFor) {
          try {
            const linked = document.getElementById(label.htmlFor);
            if (linked?.tagName === "INPUT" && linked.type === "file") input = linked;
          } catch {
            // ignore
          }
        } else {
          input = label.querySelector('input[type="file"]');
        }
      }
    }

    if (!input || input.id === "bia-filepicker") return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    executeSend(input);
  }, true);

  // Receive intercepted programmatic input.click() from page-hook.js
  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data || event.data.__bia !== "content") return;
    if (event.data.type !== "INTERCEPTED_FILE_CLICK") return;
    const target = document.querySelector(`[data-bia-hook-id="${event.data.hookId}"]`);
    if (!target) return;
    if (!state.armed || !getSelectedItems().length) {
      window.postMessage(
        { __bia: "page", type: "DISPATCH_NATIVE_CLICK", hookId: event.data.hookId },
        "*"
      );
      return;
    }
    target.removeAttribute("data-bia-hook-id");
    executeSend(target);
  });

  // Debounced DOM readiness watcher
  let readyTimer = null;
  const scheduleReadiness = () => {
    if (readyTimer) clearTimeout(readyTimer);
    readyTimer = setTimeout(updateReadiness, 300);
  };
  try {
    const domObs = new MutationObserver(scheduleReadiness);
    domObs.observe(document.documentElement, { childList: true, subtree: true });
  } catch {
    // ignore
  }

  injectPageHook();
  loadPrefs();
  render();
  updateReadiness();
  loadPersistedItems();
})();
