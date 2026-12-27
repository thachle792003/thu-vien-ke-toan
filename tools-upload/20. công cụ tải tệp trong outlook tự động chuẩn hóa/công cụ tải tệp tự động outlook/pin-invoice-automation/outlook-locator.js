/**
 * outlook-locator.js
 * Cong cu chuyen biet xac dinh vi tri DOM, diem bam an toan, vung cuon va nut tai tep tren New Outlook Web.
 * Hoat dong song song cung outlook-adapter.js de tranh bam nham tep dinh kem, tranh mo file va tranh bo sot email.
 */
(function (global) {
  'use strict';

  const LOCATOR_SELECTORS = {
    inboxListItems: [
      '[role="listbox"] [role="option"][data-convid]',
      '[role="listbox"] [data-convid]',
      '[role="listbox"] [role="option"]',
      '[aria-label*="Message list" i] [role="option"]',
      '[aria-label*="Danh sách thư" i] [role="option"]'
    ],
    readingPane: [
      '[role="main"] [aria-label*="Reading Pane" i]',
      '[role="main"] [aria-label*="Ngăn đọc" i]',
      '[data-app-section="ReadingPane"]',
      '[role="main"]'
    ],
    subject: [
      '[role="heading"][aria-level="2"]',
      '[role="heading"]',
      'span[title]',
      '[data-testid="message-subject"]'
    ],
    senderContainer: [
      '[data-testid="SenderPersona"]',
      '[aria-label*="From" i]',
      '[aria-label*="Từ" i]',
      'button[aria-label*="@"]'
    ]
  };

  function cleanText(val) {
    return String(val || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function queryFirst(root, selectors) {
    if (!root) return null;
    for (const sel of selectors) {
      const el = root.querySelector(sel);
      if (el) return el;
    }
    return null;
  }

  function queryAllUnique(root, selectors) {
    const seen = new Set();
    const out = [];
    for (const sel of selectors) {
      const nodes = (root || document).querySelectorAll(sel);
      for (const n of nodes) {
        if (!seen.has(n)) {
          seen.add(n);
          out.push(n);
        }
      }
      if (out.length > 0) break;
    }
    return out;
  }

  function isAttachmentOrActionEl(el, row) {
    if (!el || !el.closest) return false;
    if (el === row || el.getAttribute('role') === 'option') return false;
    const hitAction = el.closest(
      '[role="checkbox"], [data-testid*="attachment" i], [data-attachment-id], [aria-label*="Delete" i], [aria-label*="Xóa" i], [aria-label*="Flag" i], [aria-label*="Cờ" i], [aria-label*="Pin" i], [aria-label*="Ghim" i], [aria-label*="Unread" i], [aria-label*="Chưa đọc" i]'
    );
    if (hitAction && hitAction !== row) return true;
    const isChipOrLeaf = el.tagName === 'BUTTON' || el.tagName === 'A' || el.getAttribute('role') === 'button' || el.children.length === 0;
    if (!isChipOrLeaf) return false;
    const lbl = cleanText(el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '');
    if (/^(?:promotions|quảng cáo|updates|social|forums|focused|other|ưu tiên|khác)$/i.test(lbl)) return true;
    return /\.(?:pdf|xml|zip|xlsx|xls|doc|docx)\b/i.test(lbl) && lbl.length < 120;
  }

  function computeSafeClickPoint(row) {
    if (!row) return { x: 0, y: 0, safe: false, target: null };
    const r = row.getBoundingClientRect();
    if (!r || r.width < 30 || r.height < 10) {
      return { x: 0, y: 0, safe: false, target: row };
    }

    // Scan a grid across the row body away from left checkbox (~44px) and inline attachment pills
    const candidatePoints = [
      { x: Math.round(r.left + Math.max(80, r.width * 0.48)), y: Math.round(r.top + Math.max(18, r.height * 0.54)) },
      { x: Math.round(r.left + Math.max(92, r.width * 0.62)), y: Math.round(r.top + Math.max(18, r.height * 0.52)) },
      { x: Math.round(r.left + Math.max(68, r.width * 0.34)), y: Math.round(r.top + Math.max(16, r.height * 0.48)) },
      { x: Math.round(r.left + Math.max(84, r.width * 0.55)), y: Math.round(r.top + Math.max(14, r.height * 0.28)) },
      { x: Math.round(r.left + Math.max(75, r.width * 0.45)), y: Math.round(r.top + Math.max(20, r.height * 0.72)) }
    ];

    for (const pt of candidatePoints) {
      const hitEl = document.elementFromPoint(pt.x, pt.y);
      if (hitEl && row.contains(hitEl) && !isAttachmentOrActionEl(hitEl, row)) {
        return { x: pt.x, y: pt.y, safe: true, target: hitEl };
      }
    }

    return { x: candidatePoints[0].x, y: candidatePoints[0].y, safe: false, target: row };
  }

  async function safeClickRow(row) {
    if (!row) return false;
    row.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    await new Promise((r) => setTimeout(r, 40));
    const pt = computeSafeClickPoint(row);
    const target = pt.target || row;
    const evOpts = { bubbles: true, cancelable: true, clientX: pt.x, clientY: pt.y, view: global };
    target.dispatchEvent(new PointerEvent('pointerdown', evOpts));
    target.dispatchEvent(new MouseEvent('mousedown', evOpts));
    target.dispatchEvent(new PointerEvent('pointerup', evOpts));
    target.dispatchEvent(new MouseEvent('mouseup', evOpts));
    target.click();
    return pt.safe;
  }

  function locateEmailRows() {
    const rawRows = queryAllUnique(document, LOCATOR_SELECTORS.inboxListItems);
    return rawRows
      .map((el) => ({ el, rect: el.getBoundingClientRect() }))
      .filter((x) => x.rect && x.rect.height > 10 && x.rect.width > 50)
      .sort((a, b) => a.rect.top - b.rect.top)
      .map((x) => x.el);
  }

  function canElementScroll(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    if (el.scrollHeight <= el.clientHeight + 16) return false;
    const prev = el.scrollTop;
    const target = prev > 4 ? prev - 2 : prev + 4;
    el.scrollTop = target;
    const moved = el.scrollTop !== prev;
    el.scrollTop = prev;
    return moved;
  }

  function findScrollContainer(listboxEl) {
    const sampleRow = locateEmailRows()[0];
    let cur = sampleRow ? sampleRow.parentElement : listboxEl;
    while (cur && cur !== document.body) {
      if (canElementScroll(cur)) return cur;
      cur = cur.parentElement;
    }
    cur = listboxEl;
    while (cur && cur !== document.body) {
      const style = global.getComputedStyle(cur);
      const oy = style ? style.overflowY : '';
      if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') && cur.scrollHeight > cur.clientHeight + 20) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return listboxEl || null;
  }

  function locateReadingPane() {
    return queryFirst(document, LOCATOR_SELECTORS.readingPane);
  }

  function verifyRowInReadingPane(rowEl, activeEmail) {
    if (!rowEl || !activeEmail) return false;
    const rowText = cleanText((rowEl.getAttribute('aria-label') || '') + ' ' + (rowEl.innerText || '')).toLowerCase();
    const subj = cleanText(activeEmail.subject || '').toLowerCase();
    const sender = cleanText(activeEmail.senderName || '').toLowerCase();
    if (subj && subj.length >= 6 && rowText.includes(subj.slice(0, 24))) return true;
    if (sender && sender.length >= 4 && rowText.includes(sender.slice(0, 18))) return true;
    return false;
  }

  function highlightRect(el, color) {
    if (!el || !el.style) return () => {};
    const prevOutline = el.style.outline;
    const prevOffset = el.style.outlineOffset;
    el.style.outline = `2px solid ${color}`;
    el.style.outlineOffset = '-2px';
    return () => {
      el.style.outline = prevOutline;
      el.style.outlineOffset = prevOffset;
    };
  }

  function calibrateAndHighlight(activeFolder, activeEmail) {
    const listbox = document.querySelector('[role="listbox"]');
    const scrollBox = findScrollContainer(listbox);
    const rows = locateEmailRows();
    const pane = locateReadingPane();

    const cleanups = [];
    if (listbox) cleanups.push(highlightRect(listbox, '#0284c7'));
    if (pane) cleanups.push(highlightRect(pane, '#059669'));

    const sampleRows = rows.slice(0, 3).map((row, idx) => {
      const pt = computeSafeClickPoint(row);
      const dot = document.createElement('div');
      dot.style.cssText = `position:fixed;left:${pt.x - 6}px;top:${pt.y - 6}px;width:12px;height:12px;border-radius:50%;background:${pt.safe ? '#16a34a' : '#dc2626'};border:2px solid #fff;z-index:999999;pointer-events:none;box-shadow:0 0 0 2px rgba(0,0,0,0.25);`;
      document.body.appendChild(dot);
      cleanups.push(() => dot.remove());
      return {
        index: idx + 1,
        convId: row.getAttribute('data-convid') || '',
        safeClickPoint: { x: pt.x, y: pt.y, safe: pt.safe }
      };
    });

    if (pane) {
      const attNodes = pane.querySelectorAll('[data-testid*="attachment" i], [data-attachment-id]');
      attNodes.forEach((n) => cleanups.push(highlightRect(n, '#d97706')));
    }

    setTimeout(() => {
      cleanups.forEach((fn) => { try { fn(); } catch (_) {} });
    }, 3500);

    return {
      ok: true,
      locatorVersion: '1.0',
      activeFolder: activeFolder || 'Inbox',
      hasListbox: Boolean(listbox),
      hasScrollBox: Boolean(scrollBox),
      scrollHeight: scrollBox ? scrollBox.scrollHeight : 0,
      clientHeight: scrollBox ? scrollBox.clientHeight : 0,
      visibleRowCount: rows.length,
      hasReadingPane: Boolean(pane),
      sampleRows,
      activeEmail: activeEmail
        ? {
            subject: activeEmail.subject,
            senderName: activeEmail.senderName,
            senderEmail: activeEmail.senderEmail,
            receivedAt: activeEmail.receivedAt,
            attachmentCount: (activeEmail.attachments || []).length,
            attachments: (activeEmail.attachments || []).map((a) => a.name),
            linkCount: (activeEmail.links || []).length
          }
        : null
    };
  }

  global.PinOutlookLocator = {
    LOCATOR_SELECTORS,
    isAttachmentOrActionEl,
    computeSafeClickPoint,
    safeClickRow,
    locateEmailRows,
    canElementScroll,
    findScrollContainer,
    locateReadingPane,
    verifyRowInReadingPane,
    calibrateAndHighlight
  };
})(typeof window !== 'undefined' ? window : globalThis);
