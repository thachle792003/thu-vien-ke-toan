/**
 * outlook-adapter.js
 * Module doc giao dien Outlook Web (outlook.office.com, outlook.office365.com, outlook.live.com, outlook.cloud.microsoft).
 * Ho tro giao dien tieng Viet (culture=vi-vn) va tieng Anh, quet phan trang cuon danh sach + checkpoint + thu muc.
 */
(function (global) {
  'use strict';

  const OUTLOOK_HOSTS = [
    'outlook.office.com',
    'outlook.office365.com',
    'outlook.live.com',
    'outlook.cloud.microsoft'
  ];

  const SELECTORS = {
    readingPane: [
      '#ReadingPaneContainerId',
      '[data-app-section="MailReadCompose"]',
      '[data-testid="ReadingPane"]',
      '[aria-label*="reading pane" i]',
      '[aria-label*="ngăn đọc" i]',
      '[role="main"]'
    ],
    subject: [
      '[data-testid="MessageSubject"]',
      '[data-app-section="MailReadCompose"] [role="heading"]',
      '#ReadingPaneContainerId [role="heading"]',
      '[role="main"] [role="heading"][aria-level="2"]',
      '[role="main"] [role="heading"]',
      'div[aria-label*="subject" i] span',
      'div[aria-label*="chủ đề" i] span'
    ],
    senderContainer: [
      '[data-testid="SenderPersona"]',
      '#ReadingPaneContainerId [aria-label*="@"]',
      '[role="main"] [aria-label*="from:" i]',
      '[role="main"] [aria-label*="từ:" i]',
      '[role="main"] button[aria-label*="@"]',
      '[role="main"] span[aria-label*="@"]',
      '[role="main"] [title*="@"]'
    ],
    receivedDate: [
      '[data-testid="SentReceivedTime"]',
      '#ReadingPaneContainerId time',
      '[role="main"] time',
      '[role="main"] [aria-label*="sent:" i]',
      '[role="main"] [aria-label*="đã gửi:" i]'
    ],
    body: [
      '[aria-label="Message body" i]',
      '[aria-label="Nội dung thư" i]',
      '[aria-label*="nội dung" i][role="document"]',
      '[data-testid="MessageBody"]',
      '[id*="UniqueMessageBody"]',
      '[class*="UniqueMessageBody"]',
      '[role="document"]',
      '.rps_1f3f'
    ],
    inboxListItems: [
      '[role="listbox"] [data-convid]',
      '[role="listbox"] [role="option"]'
    ],
    folderTreeItems: [
      '[role="tree"] [role="treeitem"]',
      '[role="navigation"] [role="treeitem"]'
    ]
  };

  function isOutlookPage() {
    if (OUTLOOK_HOSTS.some((host) => global.location.hostname.includes(host))) return true;
    return Boolean(global.__PIN_OUTLOOK_TEST_MODE__);
  }

  function queryFirst(root, selectorList) {
    if (!root) return null;
    for (const sel of selectorList) {
      try {
        const el = root.querySelector(sel);
        if (el) return el;
      } catch (_) {
        // Ignore invalid selector
      }
    }
    return null;
  }

  function queryAllUnique(root, selectorList) {
    if (!root) return [];
    const seen = new Set();
    const results = [];
    for (const sel of selectorList) {
      try {
        const nodes = root.querySelectorAll(sel);
        nodes.forEach((node) => {
          if (!seen.has(node)) {
            seen.add(node);
            results.push(node);
          }
        });
      } catch (_) {
        // Ignore invalid selector
      }
    }
    return results.filter((el) => !results.some((other) => other !== el && other.contains(el)));
  }

  function extractEmailAddress(text) {
    if (!text) return '';
    const match = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    return match ? match[0].toLowerCase() : '';
  }

  function cleanText(str) {
    return (str || '').replace(/\s+/g, ' ').trim();
  }

  function normalizeFolderLabel(rawLabel) {
    let s = cleanText(rawLabel || '');
    // Strip Outlook Web suffixes like " - 430 items (0 unread)" or " - 12 mục (3 chưa đọc)"
    const itemsMatch = s.match(/\s+-\s+(\d+)\s+(?:items?|mục)(?:\s*\((\d+)\s*(?:unread|chưa đọc)\))?/i);
    const itemCountHint = itemsMatch ? Number(itemsMatch[1]) : 0;
    const unreadFromSuffix = itemsMatch && itemsMatch[2] ? Number(itemsMatch[2]) : 0;
    s = s.replace(/\s+-\s+\d+\s+(?:items?|mục)(?:\s*\(\d+\s*(?:unread|chưa đọc)\))?.*$/i, '').trim();
    const trailingNum = s.match(/\s+(\d+)\s*$/);
    if (trailingNum) {
      s = s.replace(/\s+\d+\s*$/, '').trim();
    }
    return {
      name: s,
      itemCountHint,
      unreadCountHint: unreadFromSuffix || (trailingNum ? Number(trailingNum[1]) : 0)
    };
  }

  function getOwnTreeNodeLabel(node) {
    if (!node) return '';
    const attr = cleanText(
      node.getAttribute('data-folder-name') ||
      node.getAttribute('title') ||
      node.getAttribute('aria-label') ||
      ''
    );
    if (attr) return attr;
    // Read only direct label spans, excluding nested child treeitems
    const clone = node.cloneNode(true);
    clone.querySelectorAll('[role="treeitem"], [role="group"]').forEach((c) => c.remove());
    return cleanText(clone.textContent || '');
  }

  const SKIP_SUBFOLDER_RE = /^(deleted items|mục đã xóa|đã xóa|junk email|thư rác|spam|drafts|bản nháp|thư nháp|outbox|hộp thư đi|notes|ghi chú|rss feeds|conversation history|lịch sử cuộc trò chuyện|search folders|thư mục tìm kiếm|sent items|mục đã gửi|đã gửi|goto groups|go to groups)$/i;
  const HEADER_NODE_RE = /^(favorites|mục ưa thích|folders|thư mục|new folder|tạo thư mục|add favorite)$/i;

  function getAllTreeNodesRaw() {
    const seen = new Set();
    const list = [];
    SELECTORS.folderTreeItems.forEach((sel) => {
      try {
        document.querySelectorAll(sel).forEach((el) => {
          if (!seen.has(el)) {
            seen.add(el);
            list.push(el);
          }
        });
      } catch (_) {}
    });
    return list;
  }

  function getNodeDomDepth(node) {
    let d = 1;
    let cur = node.parentElement ? node.parentElement.closest('[role="treeitem"]') : null;
    while (cur) {
      d += 1;
      cur = cur.parentElement ? cur.parentElement.closest('[role="treeitem"]') : null;
    }
    return d;
  }

  function buildTreeMetaList() {
    const nodes = getAllTreeNodesRaw();
    const stack = [];
    const metas = [];

    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      const parsed = normalizeFolderLabel(getOwnTreeNodeLabel(node));
      if (!parsed.name || parsed.name.length > 90) continue;

      const ariaLvl = Number(node.getAttribute('aria-level'));
      const rawLevel = Number.isFinite(ariaLvl) && ariaLvl >= 1 ? ariaLvl : getNodeDomDepth(node);

      while (stack.length > 0 && stack[stack.length - 1].rawLevel >= rawLevel) {
        stack.pop();
      }
      const ancestors = stack.map((s) => s.name);
      const inFavorites = ancestors.some((a) => /^(favorites|mục ưa thích)$/i.test(a)) || /^(favorites|mục ưa thích)$/i.test(parsed.name);

      stack.push({ name: parsed.name, rawLevel });

      if (HEADER_NODE_RE.test(parsed.name)) continue;

      const cleanAncestors = stack.map((s) => s.name).filter((a) => !HEADER_NODE_RE.test(a));
      const fullPath = cleanAncestors.join(' / ') || parsed.name;
      const accountName = cleanAncestors.length > 1 ? cleanAncestors[0] : (/@/.test(parsed.name) ? parsed.name : '');
      const level = cleanAncestors.length;

      // Peek next node to see if this node has children even when aria-expanded is absent
      let nextHasHigherLevel = false;
      if (i + 1 < nodes.length) {
        const nextAria = Number(nodes[i + 1].getAttribute('aria-level'));
        const nextRawLevel = Number.isFinite(nextAria) && nextAria >= 1 ? nextAria : getNodeDomDepth(nodes[i + 1]);
        if (nextRawLevel > rawLevel) nextHasHigherLevel = true;
      }
      const hasChildren = nextHasHigherLevel || Boolean(node.querySelector('[role="treeitem"]')) || node.getAttribute('aria-expanded') !== null;
      const isMailboxRoot =
        !inFavorites &&
        level === 1 &&
        (/@/.test(parsed.name) || (hasChildren && parsed.itemCountHint === 0 && !/^(inbox|hộp thư đến)$/i.test(parsed.name)));

      metas.push({
        node,
        name: parsed.name,
        fullPath,
        accountName,
        level,
        inFavorites,
        hasChildren,
        isMailboxRoot,
        isSystemNoise: SKIP_SUBFOLDER_RE.test(parsed.name),
        itemCountHint: parsed.itemCountHint,
        unreadCountHint: parsed.unreadCountHint,
        selected: node.getAttribute('aria-selected') === 'true'
      });
    }
    return metas;
  }

  function getAccessibleFolders() {
    const metas = buildTreeMetaList();
    const byKey = new Map();
    metas.forEach((m) => {
      const key = (m.inFavorites ? `fav:${m.fullPath}` : m.fullPath).toLowerCase();
      const existing = byKey.get(key);
      if (!existing || m.itemCountHint > existing.itemCountHint || (m.selected && !existing.selected)) {
        byKey.set(key, {
          name: m.name,
          fullPath: m.fullPath,
          accountName: m.accountName,
          level: m.level,
          isMailboxRoot: m.isMailboxRoot,
          hasChildren: m.hasChildren,
          inFavorites: m.inFavorites,
          isSystemNoise: m.isSystemNoise,
          itemCountHint: m.itemCountHint,
          unreadCountHint: m.unreadCountHint,
          selected: m.selected
        });
      }
    });
    return Array.from(byKey.values());
  }

  function detectActiveFolder() {
    const metas = buildTreeMetaList();
    const active = metas.find((m) => m.selected && !m.inFavorites) || metas.find((m) => m.selected);
    return active ? active.fullPath : 'Inbox';
  }

  async function expandTreeNodeIfCollapsed(node) {
    if (!node) return;
    if (node.getAttribute('aria-expanded') === 'false') {
      const toggle =
        node.querySelector('button[aria-expanded="false"], [role="button"][aria-expanded="false"], i, svg') ||
        node;
      try {
        toggle.click();
      } catch (_) {}
      if (node.getAttribute('aria-expanded') === 'false') {
        node.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', keyCode: 39, bubbles: true }));
      }
      await sleep(320);
    }
  }

  async function getDescendantScannableFolders(targetPathOrAccount) {
    const rawTarget = cleanText(String(targetPathOrAccount || '').replace(/^__ACCOUNT__:/, ''));
    if (!rawTarget) return [];
    const targetLower = rawTarget.toLowerCase();
    const findRootMeta = () => {
      const metas = buildTreeMetaList();
      return (
        metas.find((m) => !m.inFavorites && m.fullPath.toLowerCase() === targetLower) ||
        metas.find((m) => !m.inFavorites && m.name.toLowerCase() === targetLower) ||
        metas.find((m) => m.fullPath.toLowerCase() === targetLower) ||
        metas.find((m) => m.name.toLowerCase() === targetLower)
      );
    };

    const rootMeta = findRootMeta();
    if (!rootMeta) return [];

    // Expand root & child folders up to 3 passes so collapsed subfolders mount into DOM
    await expandTreeNodeIfCollapsed(rootMeta.node);
    for (let pass = 0; pass < 3; pass += 1) {
      const metas = buildTreeMetaList();
      const prefix = `${rootMeta.fullPath.toLowerCase()} / `;
      let expandedAny = false;
      for (const m of metas) {
        if (m.inFavorites !== rootMeta.inFavorites) continue;
        if (m.fullPath.toLowerCase().startsWith(prefix) && !m.isSystemNoise && m.node.getAttribute('aria-expanded') === 'false') {
          await expandTreeNodeIfCollapsed(m.node);
          expandedAny = true;
        }
      }
      if (!expandedAny) break;
    }

    const finalMetas = buildTreeMetaList();
    const rootLower = rootMeta.fullPath.toLowerCase();
    const prefix = `${rootLower} / `;
    const collected = [];
    const seenPaths = new Set();

    for (const m of finalMetas) {
      if (m.inFavorites !== rootMeta.inFavorites) continue;
      const fpLower = m.fullPath.toLowerCase();
      const isSelf = fpLower === rootLower;
      const isDescendant = fpLower.startsWith(prefix);
      if (!isSelf && !isDescendant) continue;
      if (m.isMailboxRoot) continue;
      if (!isSelf) {
        const relParts = m.fullPath.slice(rootMeta.fullPath.length).split('/').map((x) => cleanText(x)).filter(Boolean);
        if (relParts.some((part) => SKIP_SUBFOLDER_RE.test(part))) continue;
      }
      if (seenPaths.has(fpLower)) continue;
      seenPaths.add(fpLower);
      collected.push({
        name: m.name,
        fullPath: m.fullPath,
        accountName: m.accountName,
        itemCountHint: m.itemCountHint
      });
    }
    return collected;
  }

  async function switchOutlookFolder(folderPathOrName) {
    if (!folderPathOrName) return { ok: false, reason: 'Thiếu tên thư mục.' };
    const target = cleanText(String(folderPathOrName).replace(/^__ACCOUNT__:/, '')).toLowerCase();
    const metas = buildTreeMetaList();
    const exactPathMatches = metas.filter((m) => !m.isMailboxRoot && m.fullPath.toLowerCase() === target);
    const nameMatches = metas.filter((m) => !m.isMailboxRoot && m.name.toLowerCase() === target);
    const pool = exactPathMatches.length > 0 ? exactPathMatches : nameMatches;
    const matchMeta = pool.sort((a, b) => (a.inFavorites ? 1 : 0) - (b.inFavorites ? 1 : 0) || b.itemCountHint - a.itemCountHint)[0];
    const match = matchMeta ? matchMeta.node : null;
    if (!match) {
      return { ok: false, reason: `Không tìm thấy thư mục "${folderPathOrName}" trong cây thư mục Outlook.` };
    }
    const prevFirstRow = cleanText((document.querySelector('[role="listbox"] [data-convid], [role="listbox"] [role="option"]')?.innerText || '')).slice(0, 60);
    match.scrollIntoView({ block: 'nearest' });
    match.click();
    const start = Date.now();
    while (Date.now() - start < 2400) {
      await sleep(220);
      const curSelected = match.getAttribute('aria-selected') === 'true';
      const curFirstRow = cleanText((document.querySelector('[role="listbox"] [data-convid], [role="listbox"] [role="option"]')?.innerText || '')).slice(0, 60);
      if (curSelected && (curFirstRow !== prevFirstRow || Date.now() - start >= 950)) {
        break;
      }
    }
    await sleep(380);
    return { ok: true, folderName: detectActiveFolder() };
  }

  function detectRowUnread(item) {
    if (!item) return false;
    const aria = (item.getAttribute('aria-label') || '').toLowerCase();
    const readAttr = item.getAttribute('data-is-read');
    if (readAttr === 'false') return true;
    if (readAttr === 'true') return false;
    if (/\bunread\b|chưa đọc/i.test(aria)) return true;
    const unreadDot = item.querySelector('[aria-label*="unread" i], [aria-label*="chưa đọc" i], [title*="unread" i], [title*="chưa đọc" i]');
    return Boolean(unreadDot);
  }

  function parseSender(pane) {
    const el = queryFirst(pane, SELECTORS.senderContainer);
    if (el) {
      const rawLabel = [
        el.getAttribute('aria-label') || '',
        el.getAttribute('title') || '',
        el.textContent || ''
      ].join(' ');
      const senderEmail = extractEmailAddress(rawLabel);
      let senderName = cleanText(el.textContent);
      if (senderEmail && senderName.toLowerCase().includes(senderEmail)) {
        senderName = cleanText(senderName.replace(new RegExp(senderEmail, 'ig'), '').replace(/[<>()]/g, ''));
      }
      if (!senderName && senderEmail) {
        senderName = senderEmail.split('@')[0];
      }
      return { senderName, senderEmail };
    }

    const paneText = cleanText((pane.innerText || '').slice(0, 1200));
    const fallbackEmail = extractEmailAddress(paneText);
    let fallbackName = '';
    if (fallbackEmail) {
      const idx = paneText.toLowerCase().indexOf(fallbackEmail);
      if (idx > 0) {
        fallbackName = cleanText(paneText.slice(Math.max(0, idx - 60), idx).replace(/[<>()]/g, ''));
      }
    }
    return {
      senderName: fallbackName || (fallbackEmail ? fallbackEmail.split('@')[0] : ''),
      senderEmail: fallbackEmail
    };
  }

  function parseVietnameseOutlookDate(rawText) {
    if (!rawText) return '';
    const m = rawText.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?:\s*(AM|PM))?)?/i);
    if (!m) {
      const enMonthMatch = rawText.match(/(?:\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*,?\s+\d{4})(?:\s+\d{1,2}:\d{2}(?:\s*(?:AM|PM))?)?/i);
      if (enMonthMatch) {
        const parsedEn = new Date(enMonthMatch[0]);
        if (!Number.isNaN(parsedEn.getTime())) return parsedEn.toISOString();
      }
      return '';
    }
    const p1 = Number(m[1]);
    const p2 = Number(m[2]);
    const year = Number(m[3]);
    let month = p1;
    let day = p2;
    if (p1 > 12 && p2 <= 12) {
      day = p1;
      month = p2;
    }
    let hour = m[4] ? Number(m[4]) : 9;
    const min = m[5] ? Number(m[5]) : 0;
    const ampm = (m[6] || '').toUpperCase();
    if (ampm === 'PM' && hour < 12) hour += 12;
    if (ampm === 'AM' && hour === 12) hour = 0;

    const dt = new Date(year, month - 1, day, hour, min, 0);
    return Number.isNaN(dt.getTime()) ? '' : dt.toISOString();
  }

  const PURE_ROW_DATE_RE = /^(?:(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat|CN|T[2-7]|Th[ứu]\s*[2-7]|Chủ\s*nhật),?\s+)?(?:\d{1,2}\/\d{1,2}(?:\/\d{2,4})?(?:\s+\d{1,2}:\d{2}(?:\s*(?:AM|PM|SA|CH))?)?|\d{1,2}:\d{2}(?:\s*(?:AM|PM|SA|CH))?|Yesterday|Hôm qua|\d{1,2}\s+tháng\s+\d{1,2}(?:,|\s+năm)?\s+\d{4}(?:\s+\d{1,2}:\d{2}(?:\s*(?:AM|PM|SA|CH))?)?|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2}(?:,\s*\d{4})?(?:\s+\d{1,2}:\d{2}(?:\s*(?:AM|PM))?)?)$/i;

  function extractRowDateFromItem(item) {
    if (!item) return '';
    // 1. Exact <time datetime="..."> if present on the row
    const timeEl = item.querySelector('time[datetime]');
    if (timeEl) {
      const dtAttr = timeEl.getAttribute('datetime') || '';
      const d = new Date(dtAttr);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }
    // 2. Scan leaf spans/divs on the row ONLY for standalone date/time tokens (ignore subject/preview prose like "(Ngày 11/12/2026)")
    const tokens = [];
    const leafEls = Array.from(item.querySelectorAll('span, time, div')).filter((el) => el.children.length === 0);
    for (let i = leafEls.length - 1; i >= 0; i -= 1) {
      const el = leafEls[i];
      const tTitle = cleanText(el.getAttribute('title') || '');
      const tAria = cleanText(el.getAttribute('aria-label') || '');
      const tText = cleanText(el.textContent || '');
      [tTitle, tAria, tText].forEach((tk) => {
        if (tk && tk.length <= 42 && PURE_ROW_DATE_RE.test(tk)) tokens.push(tk);
      });
    }
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      const full = parseVietnameseOutlookDate(token);
      if (full) return full;
      const iso = extractRowDateIso(token);
      if (iso) return iso;
    }
    // 3. Fallback: extract standalone timestamp from trailing portion of aria-label / innerText
    const aria = cleanText(item.getAttribute('aria-label') || '');
    const txt = cleanText(item.innerText || '');
    const tail = `${aria.slice(-45)} ${txt.slice(-36)}`.trim();
    const tsMatch = tail.match(/(?:\b(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat|CN|T[2-7]),?\s+)?(?:\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s+\d{1,2}:\d{2}(?:\s*(?:AM|PM|SA|CH))?|\d{1,2}:\d{2}(?:\s*(?:AM|PM|SA|CH))?|Yesterday|Hôm qua)\b/i);
    if (tsMatch) {
      return extractRowDateIso(tsMatch[0]);
    }
    return extractRowDateIso(tail);
  }

  function extractRowDateIso(rowText) {
    if (!rowText) return '';
    // 1. Explicit full date DD/MM/YYYY or MM/DD/YYYY
    const fullIso = parseVietnameseOutlookDate(rowText);
    if (fullIso) return fullIso;
    const now = new Date();
    // 2. Time-only like "5:14 PM" or "15:55" -> today
    if (/\b\d{1,2}:\d{2}\s*(?:AM|PM|SA|CH)?\b/i.test(rowText) && !/\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|T[2-7]|CN|Yesterday|Hôm qua)\b/i.test(rowText)) {
      return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0).toISOString();
    }
    // 3. Yesterday / Hôm qua
    if (/\b(?:Yesterday|Hôm qua)\b/i.test(rowText)) {
      const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12, 0, 0);
      return y.toISOString();
    }
    // 4. Short date without year like "Fri 12/4", "Thu 12/3", "T6 4/12", or "12/9"
    const shortMatch = rowText.match(/(?:\b(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat|CN|T[2-7])\s+)?\b(\d{1,2})\/(\d{1,2})(?!\/\d{2,4})\b/i);
    if (shortMatch) {
      const p1 = Number(shortMatch[1]);
      const p2 = Number(shortMatch[2]);
      if (p1 >= 1 && p1 <= 31 && p2 >= 1 && p2 <= 31 && !(p1 > 12 && p2 > 12)) {
        let month = p1;
        let day = p2;
        if (p1 > 12 && p2 <= 12) {
          day = p1;
          month = p2;
        }
        let year = now.getFullYear();
        let d = new Date(year, month - 1, day, 12, 0, 0);
        if (!Number.isNaN(d.getTime())) {
          // If parsed date is > 14 days in the future (e.g. reading Dec mail in Jan), roll back 1 year
          if (d.getTime() - now.getTime() > 14 * 86400000) {
            d = new Date(year - 1, month - 1, day, 12, 0, 0);
          }
          return d.toISOString();
        }
      }
    }
    // 5. Weekday like "Thu 6:58 AM", "Wed 1:33 PM"
    const wdMap = { sun: 0, cn: 0, mon: 1, t2: 1, tue: 2, t3: 2, wed: 3, t4: 3, thu: 4, t5: 4, fri: 5, t6: 5, sat: 6, t7: 6 };
    const wm = rowText.match(/\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat|CN|T[2-7]),?\s+\d{1,2}:\d{2}/i);
    if (wm) {
      const targetWd = wdMap[wm[1].toLowerCase()];
      if (targetWd !== undefined) {
        let diff = now.getDay() - targetWd;
        if (diff < 0) diff += 7;
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diff, 12, 0, 0);
        return d.toISOString();
      }
    }
    return '';
  }

  function parseReceivedDate(pane) {
    const el = queryFirst(pane, SELECTORS.receivedDate);
    let text = el ? cleanText(el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || '') : '';
    const nestedTime = (el && el.querySelector && el.querySelector('time[datetime]')) || (pane && pane.querySelector && pane.querySelector('time[datetime]'));
    const dtAttr = (el && el.getAttribute('datetime')) || (nestedTime && nestedTime.getAttribute('datetime')) || '';

    // Scan standalone header timestamp elements outside subject & message body (e.g. "Fri 12/11/2026 3:55 PM")
    if (!text && pane) {
      const headerLeaves = Array.from(pane.querySelectorAll('span, div, time')).filter((node) => {
        if (node.children.length > 0) return false;
        if (node.closest('[role="heading"], [data-testid="MessageSubject"], [role="document"], [data-testid="MessageBody"], [aria-label="Message body" i], [aria-label="Nội dung thư" i]')) return false;
        return true;
      });
      for (const node of headerLeaves) {
        const cand = cleanText(node.textContent || node.getAttribute('title') || node.getAttribute('aria-label') || '');
        if (!cand || cand.length > 48) continue;
        if (/^(?:(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat|CN|T[2-7]|Th[ứu]\s*[2-7]|Chủ\s*nhật),?\s+)?(?:\d{1,2}\/\d{1,2}\/\d{4}(?:\s+\d{1,2}:\d{2}(?:\s*(?:SA|CH|AM|PM))?)?|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4}(?:\s+\d{1,2}:\d{2}(?:\s*(?:AM|PM))?)?|\d{1,2}\s+tháng\s+\d{1,2}(?:,|\s+năm)?\s+\d{4}(?:\s+\d{1,2}:\d{2}(?:\s*(?:SA|CH|AM|PM))?)?)$/i.test(cand)) {
          text = cand;
          break;
        }
      }
    }

    if (!text && pane) {
      const subjEl = queryFirst(pane, SELECTORS.subject);
      const subjTxt = subjEl ? cleanText(subjEl.textContent || '') : '';
      let headerSnippet = cleanText((pane.innerText || '').slice(0, 900));
      if (subjTxt && headerSnippet.startsWith(subjTxt)) {
        headerSnippet = headerSnippet.slice(subjTxt.length).trim();
      }
      // Prefer full timestamp with weekday or HH:MM time (avoid matching bare dates inside subject/body like "Ngày 11/12/2026")
      const fullTsMatch = headerSnippet.match(/(?:\b(?:T[2-7]|CN|Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\s+\d{1,2}\/\d{1,2}\/\d{4}(?:\s+\d{1,2}:\d{2}(?:\s*(?:SA|CH|AM|PM))?)?|\b\d{1,2}\/\d{1,2}\/\d{4}\s+\d{1,2}:\d{2}(?:\s*(?:SA|CH|AM|PM))?)/i);
      if (fullTsMatch) {
        text = cleanText(fullTsMatch[0]);
      } else {
        const m = headerSnippet.match(/(?:T[2-7]|CN|Mon|Tue|Wed|Thu|Fri|Sat|Sun)?\s*\d{1,2}\/\d{1,2}\/\d{4}(?:\s+\d{1,2}:\d{2}(?:\s*(?:SA|CH|AM|PM))?)?/i);
        if (m) text = cleanText(m[0]);
      }
    }

    let iso = '';
    if (dtAttr) {
      const d = new Date(dtAttr);
      if (!Number.isNaN(d.getTime())) iso = d.toISOString();
    }
    if (!iso && text) {
      iso = parseVietnameseOutlookDate(text) || extractRowDateIso(text);
    }
    if (!iso && pane) {
      const subjEl = queryFirst(pane, SELECTORS.subject);
      const subjTxt = subjEl ? cleanText(subjEl.textContent || '') : '';
      let headerSnippet = cleanText((pane.innerText || '').slice(0, 1200));
      if (subjTxt && headerSnippet.startsWith(subjTxt)) {
        headerSnippet = headerSnippet.slice(subjTxt.length).trim();
      }
      iso = parseVietnameseOutlookDate(headerSnippet);
    }

    return {
      receivedDateText: text || dtAttr,
      receivedAt: iso
    };
  }

  function guessFormatFromName(name) {
    const lower = (name || '').toLowerCase();
    if (lower.endsWith('.pdf')) return 'pdf';
    if (lower.endsWith('.xml')) return 'xml';
    if (lower.endsWith('.zip')) return 'zip';
    if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) return 'excel';
    if (lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image';
    return 'other';
  }

  function extractAttachments(pane) {
    if (!pane) return [];
    const seenNames = new Set();
    const attachments = [];

    const candidatesNodes = pane.querySelectorAll(
      '[data-testid*="attachment"], [data-attachment-id], [aria-label*="attachment" i], [aria-label*="đính kèm" i], [aria-label*=".pdf" i], [aria-label*=".xml" i], [title*=".pdf" i], [title*=".xml" i], [role="listitem"], [role="button"], button, a, span[title], div[title]'
    );

    const fileRegex = /([^"'<>|\r\n/\\:*?\uE000-\uF8FF]{2,120}\.(?:pdf|xml|zip|xlsx|xls))\b/gi;

    candidatesNodes.forEach((node) => {
      const rawParts = [
        node.getAttribute('download') || '',
        node.getAttribute('title') || '',
        node.getAttribute('aria-label') || '',
        cleanText(node.textContent || '')
      ];

      for (const raw of rawParts) {
        if (!raw || raw.length > 260) continue;
        const matches = raw.match(fileRegex);
        if (!matches) continue;

        for (const rawMatch of matches) {
          const fileName = rawMatch.replace(/^(?:Attachment|Đính kèm|Download|Tải xuống|Open|Mở)\s*[:\-]?\s*/i, '').replace(/^(?:[\s"'<>]|\d+\s*(?:KB|MB))+\s*/i, '').trim();
          if (!fileName) continue;
          const key = fileName.toLowerCase();
          if (seenNames.has(key)) continue;
          seenNames.add(key);

          let downloadUrl = '';
          const anchor = node.tagName === 'A' ? node : node.querySelector('a[href]');
          if (anchor) {
            const href = anchor.getAttribute('href') || '';
            if (href.startsWith('https://') || href.startsWith('blob:')) {
              downloadUrl = href;
            }
          }

          attachments.push({
            name: fileName,
            format: guessFormatFromName(fileName),
            downloadUrl,
            source: downloadUrl ? 'dom-link' : 'outlook-ui'
          });
        }
      }
    });

    return attachments;
  }

  function extractLinks(bodyEl) {
    if (!bodyEl) return [];
    const anchors = bodyEl.querySelectorAll('a[href]');
    const seen = new Set();
    const links = [];

    anchors.forEach((a) => {
      const rawHref = (a.getAttribute('href') || '').trim();
      if (!rawHref.startsWith('https://')) return;

      let resolvedUrl = rawHref;
      let domain = '';
      try {
        domain = new URL(rawHref).hostname.toLowerCase();
        if (domain.includes('safelinks.protection.outlook.com')) {
          const parsed = new URL(rawHref);
          const target = parsed.searchParams.get('url');
          if (target && target.startsWith('https://')) {
            resolvedUrl = target;
            domain = new URL(target).hostname.toLowerCase();
          }
        }
      } catch (_) {
        return;
      }

      if (seen.has(resolvedUrl)) return;
      seen.add(resolvedUrl);

      links.push({
        url: resolvedUrl,
        domain,
        anchorText: cleanText(a.textContent).slice(0, 120)
      });
    });

    return links;
  }

  function buildEmailKey(senderEmail, subject, receivedDateText, convId = '', extraUnique = '') {
    const raw = `${senderEmail || 'unknown'}|${subject || 'no-subject'}|${receivedDateText || ''}|${convId || ''}|${extraUnique || ''}`;
    let hash = 0;
    for (let i = 0; i < raw.length; i += 1) {
      hash = ((hash << 5) - hash) + raw.charCodeAt(i);
      hash |= 0;
    }
    return `outlook-${Math.abs(hash).toString(36)}`;
  }

  function detectReadiness() {
    if (!isOutlookPage()) {
      return { ready: false, reason: 'Không phải trang Outlook Web.' };
    }
    const pane = queryFirst(document, SELECTORS.readingPane);
    const listItems = queryAllUnique(document, SELECTORS.inboxListItems);
    if (!pane && listItems.length === 0) {
      return {
        ready: false,
        reason: 'Giao diện Outlook đang tải hoặc chưa mở hộp thư.'
      };
    }
    return {
      ready: true,
      hasReadingPane: Boolean(pane),
      visibleListCount: listItems.length,
      activeFolder: detectActiveFolder()
    };
  }

  function readActiveEmail(extraMeta = {}) {
    if (!isOutlookPage()) {
      return { ok: false, error: 'Tab hiện tại không phải Outlook Web.' };
    }

    const pane = queryFirst(document, SELECTORS.readingPane);
    if (!pane) {
      return {
        ok: false,
        error: 'Chưa mở email nào hoặc ngăn đọc Outlook chưa sẵn sàng.'
      };
    }

    const subjectEl = queryFirst(pane, SELECTORS.subject);
    let subject = cleanText(subjectEl ? (subjectEl.getAttribute('title') || subjectEl.textContent) : '');
    const { senderName, senderEmail } = parseSender(pane);
    const { receivedDateText, receivedAt } = parseReceivedDate(pane);
    const bodyEl = queryFirst(pane, SELECTORS.body) || pane;
    const bodyText = cleanText(bodyEl ? bodyEl.innerText : '');
    const attachments = extractAttachments(pane);
    const links = extractLinks(bodyEl);

    if (!subject && bodyText) {
      subject = bodyText.slice(0, 90);
    }

    const combinedCheck = `${subject} ${bodyText}`.toLowerCase();
    if (
      combinedCheck.includes('select an item to read') ||
      combinedCheck.includes('nothing is selected') ||
      combinedCheck.includes('chọn một mục để đọc') ||
      (!subject && !bodyText && attachments.length === 0)
    ) {
      return {
        ok: false,
        error: 'Chưa có nội dung email hiển thị. Hãy bấm mở một email cụ thể trong Outlook rồi quét lại.'
      };
    }

    const finalSenderEmail = senderEmail || extraMeta.rowSenderEmail || '';
    const finalSenderName = senderName || extraMeta.rowSenderName || (finalSenderEmail ? finalSenderEmail.split('@')[0] : '') || 'Không rõ người gửi';
    const finalSubject = subject || extraMeta.rowSubject || '(Không có tiêu đề)';

    return {
      ok: true,
      email: {
        emailKey: buildEmailKey(finalSenderEmail, finalSubject, receivedDateText, extraMeta.convId || ''),
        convId: extraMeta.convId || '',
        folderName: extraMeta.folderName || detectActiveFolder(),
        isUnread: Boolean(extraMeta.isUnread),
        hasAttachment: attachments.length > 0 || Boolean(extraMeta.hasAttachmentHint),
        senderName: finalSenderName,
        senderEmail: finalSenderEmail,
        subject: finalSubject,
        receivedDateText,
        receivedAt: receivedAt || extraMeta.rowDateIso || '',
        bodyText: bodyText.slice(0, 6000),
        attachments,
        links,
        sourceUrl: global.location.href,
        rowTextHint: extraMeta.rowTextHint || '',
        scannedAt: new Date().toISOString()
      }
    };
  }

  function readVisibleEmailList(limit = 50) {
    const items = queryAllUnique(document, SELECTORS.inboxListItems).slice(0, limit);
    return items.map((item, idx) => {
      const aria = cleanText(item.getAttribute('aria-label') || '');
      const text = cleanText(item.innerText || '');
      const convid = item.getAttribute('data-convid') || `row-${idx}`;
      const senderEmail = extractEmailAddress(aria || text);
      return {
        emailKey: `list-${convid}`,
        convId: convid,
        summaryText: (aria || text).slice(0, 240),
        senderEmail,
        isUnread: detectRowUnread(item),
        hasAttachmentHint: /attachment|đính kèm|pdf|xml/i.test(aria + ' ' + text)
      };
    });
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function highlightElement(el, color = '#0ea5e9') {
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

  function dismissPreviewOverlayIfAny() {
    const closeBtn = document.querySelector('[role="dialog"] button[aria-label*="Đóng" i], [role="dialog"] button[aria-label*="Close" i]');
    if (closeBtn) {
      closeBtn.click();
      return true;
    }
    return false;
  }

  async function stepOutlookWithArrowDown() {
    const active = document.activeElement && document.activeElement.closest('[role="option"], [role="listbox"]')
      ? document.activeElement
      : document.querySelector('[role="listbox"] [aria-selected="true"], [role="listbox"]');
    if (!active) return false;
    active.focus();
    const opts = { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, which: 40, bubbles: true, cancelable: true };
    active.dispatchEvent(new KeyboardEvent('keydown', opts));
    active.dispatchEvent(new KeyboardEvent('keyup', opts));
    await sleep(420);
    return true;
  }

  function emitCheckpoint(checkpoint) {
    try {
      chrome.runtime.sendMessage({ type: 'SCAN_CHECKPOINT_UPDATE', checkpoint });
    } catch (_) {
      // Ignore if background unavailable
    }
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

  function findScrollableContainer(el) {
    const sampleRow = queryAllUnique(document, SELECTORS.inboxListItems)[0];
    let cur = sampleRow ? sampleRow.parentElement : el;
    while (cur && cur !== document.body) {
      if (canElementScroll(cur)) return cur;
      cur = cur.parentElement;
    }
    cur = el;
    while (cur && cur !== document.body) {
      const style = global.getComputedStyle(cur);
      const oy = style ? style.overflowY : '';
      if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') && cur.scrollHeight > cur.clientHeight + 20) {
        return cur;
      }
      cur = cur.parentElement;
    }
    if (el) {
      const inner = el.querySelector('[data-is-scrollable="true"], [style*="overflow"]');
      if (inner && inner.scrollHeight > inner.clientHeight + 20) return inner;
    }
    return el;
  }

  function isAttachmentOrActionEl(el) {
    if (!el || !el.closest) return false;
    if (el.closest('[role="checkbox"], button, a, [data-testid*="attachment" i], [data-attachment-id], [aria-label*="attachment" i], [aria-label*="đính kèm" i]')) {
      return true;
    }
    const lbl = cleanText(el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '');
    return /\.(?:pdf|xml|zip|xlsx|xls|doc|docx)\b/i.test(lbl) && lbl.length < 120;
  }

  async function safeClickEmailRow(item) {
    if (!item) return;
    if (global.PinOutlookLocator && global.PinOutlookLocator.safeClickRow) {
      await global.PinOutlookLocator.safeClickRow(item);
      return;
    }
    item.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    await sleep(45);
    const r = item.getBoundingClientRect();
    // Click strictly in the top-left sender/subject safe zone (never the bottom/middle attachment pill strip)
    const cx = Math.round(r.left + Math.min(92, Math.max(46, r.width * 0.22)));
    const cy = Math.round(r.top + Math.min(18, Math.max(10, r.height * 0.22)));
    const hitEl = document.elementFromPoint(cx, cy);
    const target = (hitEl && item.contains(hitEl) && !isAttachmentOrActionEl(hitEl)) ? hitEl : item;
    const evOpts = { bubbles: true, cancelable: true, clientX: cx, clientY: cy, view: global };
    target.dispatchEvent(new PointerEvent('pointerdown', evOpts));
    target.dispatchEvent(new MouseEvent('mousedown', evOpts));
    target.dispatchEvent(new PointerEvent('pointerup', evOpts));
    target.dispatchEvent(new MouseEvent('mouseup', evOpts));
    target.click();
  }

  async function batchScanVisibleEmails(options = {}) {
    const maxCount = Math.min(Number(options.maxCount) || 1500, 2500);
    if (Array.isArray(options.folderPaths) && options.folderPaths.length > 0 && !options._subScanSingle) {
      const combined = [];
      const globalSeenKeys = new Set();
      let totalSkipped = 0;
      const scannedFolders = [];
      const expandedTargets = [];
      const seenTargets = new Set();
      for (const fp of options.folderPaths) {
        const cleanFp = cleanText(fp);
        if (!cleanFp) continue;
        // If a mailbox root or parent with includeSubfolders was passed, expand; otherwise scan exact folder
        const metas = buildTreeMetaList();
        const m = metas.find((x) => !x.inFavorites && x.fullPath.toLowerCase() === cleanFp.toLowerCase());
        if (m && m.isMailboxRoot) {
          const subs = await getDescendantScannableFolders(cleanFp);
          subs.forEach((s) => {
            const k = s.fullPath.toLowerCase();
            if (!seenTargets.has(k)) { seenTargets.add(k); expandedTargets.push(s.fullPath); }
          });
        } else {
          const k = cleanFp.toLowerCase();
          if (!seenTargets.has(k)) { seenTargets.add(k); expandedTargets.push(cleanFp); }
        }
      }
      if (expandedTargets.length === 0) {
        return { ok: false, error: 'Không tìm thấy thư mục hợp lệ trong danh sách đã chọn.' };
      }
      for (const targetFp of expandedTargets) {
        const remaining = maxCount - combined.length;
        if (remaining <= 0) break;
        const subRes = await batchScanVisibleEmails({
          ...options,
          folderPaths: null,
          folderName: targetFp,
          maxCount: remaining,
          _subScanSingle: true
        });
        if (subRes && subRes.ok) {
          scannedFolders.push(subRes.folderName || targetFp);
          totalSkipped += subRes.skippedDownloaded || 0;
          for (const em of subRes.emails || []) {
            if (!globalSeenKeys.has(em.emailKey)) {
              globalSeenKeys.add(em.emailKey);
              combined.push(em);
            }
          }
        }
      }
      return {
        ok: true,
        folderName: scannedFolders.length === 1 ? scannedFolders[0] : `${scannedFolders.length} thư mục đã chọn`,
        scannedFolders,
        scannedCount: combined.length,
        skippedDownloaded: totalSkipped,
        emails: combined
      };
    }
    const rawTarget = String(options.folderName || '').trim();
    const isAccountTarget = rawTarget.startsWith('__ACCOUNT__:');
    if ((isAccountTarget || (rawTarget && options.includeSubfolders)) && !options._subScanSingle) {
      const subFolders = await getDescendantScannableFolders(rawTarget);
      if (subFolders.length > 1 || isAccountTarget) {
        if (subFolders.length === 0) {
          return { ok: false, error: `Không tìm thấy thư mục con nào trong "${rawTarget.replace(/^__ACCOUNT__:/, '')}".` };
        }
        const combined = [];
        const globalSeenKeys = new Set();
        let totalSkipped = 0;
        const scannedFolders = [];
        for (const sf of subFolders) {
          const remaining = maxCount - combined.length;
          if (remaining <= 0) break;
          const subRes = await batchScanVisibleEmails({
            ...options,
            folderName: sf.fullPath,
            maxCount: remaining,
            _subScanSingle: true
          });
          if (subRes && subRes.ok) {
            scannedFolders.push(subRes.folderName || sf.fullPath);
            totalSkipped += subRes.skippedDownloaded || 0;
            for (const em of subRes.emails || []) {
              if (!globalSeenKeys.has(em.emailKey)) {
                globalSeenKeys.add(em.emailKey);
                combined.push(em);
              }
            }
          }
        }
        return {
          ok: true,
          folderName: rawTarget.replace(/^__ACCOUNT__:/, ''),
          scannedFolders,
          scannedCount: combined.length,
          skippedDownloaded: totalSkipped,
          emails: combined
        };
      }
    }
    if (rawTarget) {
      await switchOutlookFolder(rawTarget);
    }
    const activeFolder = detectActiveFolder();
    const listbox = document.querySelector('[role="listbox"]');
    let scrollBox = findScrollableContainer(listbox);

    function waitForPaneUpdate(prevKey, timeoutMs = 2000, expectAttachments = false) {
      return new Promise((resolve) => {
        const start = Date.now();
        const paneRoot = queryFirst(document, SELECTORS.readingPane) || document.body;
        let done = false;
        let timer = null;
        const finish = () => {
          if (done) return;
          done = true;
          if (timer) clearInterval(timer);
          observer.disconnect();
          resolve();
        };
        const check = () => {
          const cur = readActiveEmail();
          const elapsed = Date.now() - start;
          if (cur.ok && cur.email && cur.email.emailKey !== prevKey) {
            const em = cur.email;
            const senderReady = Boolean(em.senderEmail) || (em.senderName && em.senderName !== 'Không rõ người gửi');
            const bodyReady = Boolean(em.bodyText && em.bodyText.length > 10 && !/summarize this email\s*$/i.test(em.bodyText));
            const attReady = !expectAttachments || (em.attachments && em.attachments.length > 0) || elapsed >= 650;
            if ((senderReady && bodyReady && attReady) || elapsed >= timeoutMs) {
              finish();
              return;
            }
          }
          if (elapsed >= timeoutMs) {
            finish();
          }
        };
        const observer = new MutationObserver(check);
        observer.observe(paneRoot, { childList: true, subtree: true });
        timer = setInterval(check, 80);
        setTimeout(finish, timeoutMs);
      });
    }

    if (scrollBox && !options.resumeFromCheckpoint) {
      scrollBox.scrollTop = 0;
      scrollBox.dispatchEvent(new Event('scroll', { bubbles: true }));
      await sleep(420);
      if (scrollBox.scrollTop > 5) {
        scrollBox.scrollTop = 0;
        scrollBox.dispatchEvent(new Event('scroll', { bubbles: true }));
        await sleep(320);
      }
    }

    const results = [];
    const seenKeys = new Set();
    const processedRowIds = new Set(Array.isArray(options.resumeProcessedIds) ? options.resumeProcessedIds : []);
    const skipConvIds = new Set(Array.isArray(options.skipConvIds) ? options.skipConvIds.filter(Boolean) : []);
    const skipSubjects = new Set(Array.isArray(options.skipSubjects) ? options.skipSubjects.map((s) => cleanText(s).toLowerCase()).filter(Boolean) : []);
    const skipFileNames = new Set(Array.isArray(options.skipFileNames) ? options.skipFileNames.map((n) => String(n).toLowerCase()) : []);
    let skippedDownloaded = 0;
    let consecutiveOlder = 0;
    let clickedCount = 0;
    let discardedByDate = 0;
    let preClickSkippedNewer = 0;
    let preClickSkippedOlder = 0;
    const sampleSeenDates = [];
    const fromDate = options.fromDate || '';
    const toDate = options.toDate || '';
    const hasDateFilter = Boolean(fromDate || toDate);
    const toYmdLocal = (iso) => {
      if (!iso) return '';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '';
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    const isFastMode = options.scanMode === 'fast';
    const paneTimeout = isFastMode ? 1500 : 2100;
    const afterOpenWait = isFastMode ? 130 : 210;
    const olderLimit = 18;
    const maxIdleScrolls = isFastMode ? 7 : 10;
    let prevKey = '';
    let prevSubject = '';
    let idleScrolls = 0;
    let frameIndex = 0;

    const GROUP_HEADER_RE = /^(?:today|yesterday|last week|two weeks ago|three weeks ago|last month|older|hôm nay|hôm qua|tuần trước|hai tuần trước|tháng trước|cũ hơn)$/i;
    function isGroupHeaderRow(item) {
      if (!item) return true;
      const convId = item.getAttribute('data-convid') || '';
      if (convId) return false;
      const t = cleanText(item.innerText || item.getAttribute('aria-label') || '');
      if (!t || GROUP_HEADER_RE.test(t)) return true;
      return false;
    }

    function getRowUniqueKey(item) {
      if (!item) return '';
      const convId = item.getAttribute('data-convid') || '';
      const rawId = item.id || '';
      const sig = cleanText(item.getAttribute('aria-label') || item.innerText || '').slice(0, 180);
      if (convId && sig) return `${convId}::${sig.slice(0, 80)}`;
      return convId || rawId || sig;
    }

    function getAllLiveRowsSorted() {
      const rows = (global.PinOutlookLocator && global.PinOutlookLocator.locateEmailRows)
        ? global.PinOutlookLocator.locateEmailRows()
        : queryAllUnique(document, SELECTORS.inboxListItems)
            .map((el) => ({ el, rect: el.getBoundingClientRect() }))
            .filter((x) => x.rect && x.rect.height > 10 && x.rect.width > 50)
            .sort((a, b) => a.rect.top - b.rect.top)
            .map((x) => x.el);
      return rows.filter((el) => !isGroupHeaderRow(el));
    }

    function getViewportFrameRows(sBox) {
      const all = getAllLiveRowsSorted();
      if (!sBox) return all;
      const sRect = sBox.getBoundingClientRect();
      if (!sRect || sRect.height < 40) return all;
      const vTop = sRect.top - 4;
      const vBot = sRect.bottom + 4;
      const inView = all.filter((el) => {
        const r = el.getBoundingClientRect();
        return r && r.bottom > vTop + 4 && r.top < vBot - 4;
      });
      return inView.length > 0 ? inView : all;
    }

    function findLiveRowByKey(rowKey, convId) {
      const all = getAllLiveRowsSorted();
      const exact = all.find((el) => getRowUniqueKey(el) === rowKey);
      if (exact) return exact;
      if (convId) {
        const byConv = all.find((el) => (el.getAttribute('data-convid') || '') === convId);
        if (byConv) return byConv;
      }
      return null;
    }

    function sendBgMsg(payload) {
      return new Promise((res) => {
        try {
          if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
            chrome.runtime.sendMessage(payload, (r) => {
              void chrome.runtime.lastError;
              res(r || { ok: false });
            });
            return;
          }
        } catch (_) {}
        res({ ok: false });
      });
    }

    while (results.length < maxCount && idleScrolls < maxIdleScrolls) {
      const allRowsNow = getAllLiveRowsSorted();
      if (allRowsNow.length === 0 && results.length === 0) {
        return { ok: false, error: 'Không tìm thấy danh sách email hiển thị trong Outlook.' };
      }
      const frameRows = getViewportFrameRows(scrollBox);
      const pendingChecklist = [];
      for (let i = 0; i < frameRows.length; i += 1) {
        const el = frameRows[i];
        const rKey = getRowUniqueKey(el);
        if (!rKey || processedRowIds.has(rKey)) continue;
        pendingChecklist.push({
          rowKey: rKey,
          convId: el.getAttribute('data-convid') || '',
          fallbackEl: el,
          verified: false
        });
      }

      let foundNewInPass = pendingChecklist.length > 0;
      if (pendingChecklist.length > 0) {
        frameIndex += 1;
        const capRes = { ok: true, frameId: `local_${frameIndex}`, captured: false, byteSize: 0 };
        const frameId = capRes && capRes.frameId ? capRes.frameId : `local_${frameIndex}`;
        await sendBgMsg({
          type: 'FRAME_SCAN_PROGRESS',
          frameIndex,
          totalInFrame: pendingChecklist.length,
          doneInFrame: 0,
          scannedTotal: results.length,
          captured: Boolean(capRes && capRes.captured),
          byteSize: (capRes && capRes.byteSize) || 0,
          released: false
        });

        for (let idx = 0; idx < pendingChecklist.length; idx += 1) {
          const entry = pendingChecklist[idx];
          if (processedRowIds.has(entry.rowKey)) {
            entry.verified = true;
            continue;
          }
          let item = findLiveRowByKey(entry.rowKey, entry.convId);
          if (!item && entry.fallbackEl && entry.fallbackEl.isConnected) {
            item = entry.fallbackEl;
          }
          if (!item || !item.isConnected) {
            continue;
          }

          processedRowIds.add(entry.rowKey);

          const rowSubjCheck = cleanText(item.getAttribute('aria-label') || item.innerText || '').toLowerCase();
          const alreadyDownloaded =
            (entry.convId && skipConvIds.has(entry.convId)) ||
            (skipSubjects.size > 0 && Array.from(skipSubjects).some((s) => s.length >= 16 && rowSubjCheck.includes(s)));
          if (alreadyDownloaded) {
            skippedDownloaded += 1;
            entry.verified = true;
            continue;
          }

          let unhighlightRow = null;
          try {
            dismissPreviewOverlayIfAny();
            unhighlightRow = highlightElement(item, '#0ea5e9');
            const isUnread = detectRowUnread(item);
            const rowAria = cleanText(item.getAttribute('aria-label') || '');
            const rowText = cleanText(item.innerText || '');
            const rowCombined = `${rowAria} ${rowText}`;
            const hasAttachmentHint = /attachment|đính kèm|pdf|xml|tệp/i.test(rowCombined) || Boolean(item.querySelector('[data-icon-name*="Attach" i], [aria-label*="attach" i], [title*="attach" i], [aria-label*="đính" i]'));
            const rowSenderEmail = extractEmailAddress(rowCombined);
            const rowSenderName = cleanText((item.querySelector('[title], span')?.textContent || '')).slice(0, 80);
            const rowDateIso = extractRowDateFromItem(item);
            const rowDateYmd = toYmdLocal(rowDateIso);

            if (toDate && rowDateYmd && rowDateYmd > toDate) {
              preClickSkippedNewer += 1;
              consecutiveOlder = 0;
              entry.verified = true;
              continue;
            }
            if (fromDate && rowDateYmd && rowDateYmd < fromDate) {
              preClickSkippedOlder += 1;
              consecutiveOlder += 1;
              entry.verified = true;
              if (consecutiveOlder >= olderLimit) break;
              continue;
            }
            consecutiveOlder = 0;
            const rowSubject = cleanText(rowText).slice(0, 140);
            const rowMeta = { convId: entry.convId, folderName: activeFolder, isUnread, hasAttachmentHint, rowSenderEmail, rowSenderName, rowSubject, rowDateIso, rowTextHint: cleanText(rowAria || rowText).slice(0, 220) };

            clickedCount += 1;
            await safeClickEmailRow(item);
            await waitForPaneUpdate(prevKey, paneTimeout, hasAttachmentHint);
            await sleep(afterOpenWait);
            dismissPreviewOverlayIfAny();
            let readRes = readActiveEmail(rowMeta);
            const isStuckOnPrev = (r) => r && r.ok && r.email && (r.email.emailKey === prevKey || (prevSubject && r.email.subject === prevSubject && !rowCombined.toLowerCase().includes(prevSubject.toLowerCase().slice(0, 18))));
            if (isStuckOnPrev(readRes)) {
              const rr = item.getBoundingClientRect();
              const mx = Math.round(rr.left + Math.max(80, rr.width * 0.52));
              const my = Math.round(rr.top + Math.max(18, rr.height * 0.56));
              const hit = document.elementFromPoint(mx, my) || item;
              const evO = { bubbles: true, cancelable: true, clientX: mx, clientY: my, view: global };
              hit.dispatchEvent(new PointerEvent('pointerdown', evO));
              hit.dispatchEvent(new MouseEvent('mousedown', evO));
              hit.dispatchEvent(new PointerEvent('pointerup', evO));
              hit.dispatchEvent(new MouseEvent('mouseup', evO));
              hit.click();
              item.focus();
              item.click();
              await waitForPaneUpdate(prevKey, paneTimeout, hasAttachmentHint);
              await sleep(260);
              dismissPreviewOverlayIfAny();
              readRes = readActiveEmail(rowMeta);
            }
            if (isStuckOnPrev(readRes)) {
              item.focus();
              item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
              item.click();
              await waitForPaneUpdate(prevKey, paneTimeout, hasAttachmentHint);
              await sleep(260);
              readRes = readActiveEmail(rowMeta);
            }
            if (
              readRes.ok &&
              ((hasAttachmentHint && (!readRes.email.attachments || readRes.email.attachments.length === 0)) ||
                readRes.email.senderName === 'Không rõ người gửi')
            ) {
              for (let retry = 0; retry < 2; retry += 1) {
                await sleep(320);
                readRes = readActiveEmail(rowMeta);
                if (readRes.ok && readRes.email && readRes.email.attachments && readRes.email.attachments.length > 0 && readRes.email.senderName !== 'Không rõ người gửi') {
                  break;
                }
              }
            }
            if (readRes.ok && readRes.email) {
              prevKey = readRes.email.emailKey;
              prevSubject = readRes.email.subject || '';
              const recYmd = toYmdLocal(readRes.email.receivedAt);
              if (recYmd && sampleSeenDates.length < 5 && !sampleSeenDates.includes(recYmd)) {
                sampleSeenDates.push(recYmd);
              }
              if (fromDate && recYmd && recYmd < fromDate) {
                discardedByDate += 1;
                consecutiveOlder += 1;
                entry.verified = true;
                if (consecutiveOlder >= olderLimit) break;
                continue;
              }
              if (recYmd) consecutiveOlder = 0;
              if (toDate && recYmd && recYmd > toDate) {
                discardedByDate += 1;
                entry.verified = true;
                continue;
              }
              if (hasDateFilter && !recYmd) {
                discardedByDate += 1;
                entry.verified = true;
                continue;
              }
              if (seenKeys.has(readRes.email.emailKey) && isStuckOnPrev(readRes)) {
                const fbKey = buildEmailKey(rowSenderEmail, rowSubject || rowCombined.slice(0, 80), rowDateIso, entry.convId || '');
                if (!seenKeys.has(fbKey)) {
                  readRes.email = {
                    emailKey: fbKey,
                    convId: entry.convId || '',
                    folderName: activeFolder,
                    isUnread,
                    hasAttachment: Boolean(hasAttachmentHint),
                    senderName: rowSenderName || (rowSenderEmail ? rowSenderEmail.split('@')[0] : 'Không rõ người gửi'),
                    senderEmail: rowSenderEmail || '',
                    subject: rowSubject || rowCombined.slice(0, 120),
                    receivedDateText: '',
                    receivedAt: rowDateIso || '',
                    bodyText: rowCombined.slice(0, 500),
                    attachments: [],
                    links: [],
                    detection: global.PinInvoiceDetector ? global.PinInvoiceDetector.classifyEmail({ subject: rowSubject, senderName: rowSenderName, senderEmail: rowSenderEmail, bodyText: rowCombined, attachments: [], links: [] }).detection : { isInvoiceCandidate: true, classifiedLinks: [] },
                    sourceUrl: global.location.href,
                    scannedAt: new Date().toISOString(),
                    paneSwitchWarning: true
                  };
                }
              }
              if (seenKeys.has(readRes.email.emailKey) && !isStuckOnPrev(readRes)) {
                readRes.email.emailKey = buildEmailKey(
                  readRes.email.senderEmail,
                  readRes.email.subject,
                  readRes.email.receivedDateText,
                  entry.convId || '',
                  entry.rowKey
                );
              }
              if (!seenKeys.has(readRes.email.emailKey)) {
                seenKeys.add(readRes.email.emailKey);
                readRes.email.scrollTopHint = scrollBox ? Math.round(scrollBox.scrollTop) : 0;
                const emailCap = { ok: true, captured: false, byteSize: 0 };
                readRes.email.snapshotMeta = {
                  verified: true,
                  captured: Boolean(emailCap && emailCap.captured),
                  byteSize: (emailCap && emailCap.byteSize) || 0,
                  hasAttachmentHint: Boolean(hasAttachmentHint),
                  attachmentCount: (readRes.email.attachments || []).length
                };
                results.push(readRes.email);
                if (options.autoDownload && readRes.email.attachments && readRes.email.attachments.length > 0) {
                  const allowed = Array.isArray(options.allowedExts) && options.allowedExts.length ? options.allowedExts : ['pdf'];
                  const matchingAtts = readRes.email.attachments.filter((a) => allowed.includes((a.format || '').toLowerCase()) && !skipFileNames.has(String(a.name || '').toLowerCase()));
                  if (matchingAtts.length > 0) {
                    await new Promise((res) => {
                      try {
                        chrome.runtime.sendMessage(
                          {
                            type: 'SET_ACTIVE_EMAIL_CONTEXT',
                            emailContext: { emailKey: readRes.email.emailKey, receivedAt: readRes.email.receivedAt }
                          },
                          () => res()
                        );
                      } catch (_) {
                        res();
                      }
                    });
                    await sleep(100);
                    const hasUnwantedExts = readRes.email.attachments.some((a) => !allowed.includes((a.format || '').toLowerCase()));
                    await triggerAttachmentDownload(allowed, matchingAtts.map((a) => a.name), hasUnwantedExts);
                    matchingAtts.forEach((a) => {
                      if (a && a.name) skipFileNames.add(String(a.name).toLowerCase());
                    });
                    await sleep(650);
                  }
                }
              }
            }
            entry.verified = true;
          } catch (_) {
            // Skip transient DOM error
          } finally {
            if (unhighlightRow) unhighlightRow();
          }

          await sendBgMsg({
            type: 'FRAME_SCAN_PROGRESS',
            frameIndex,
            totalInFrame: pendingChecklist.length,
            doneInFrame: idx + 1,
            scannedTotal: results.length,
            captured: Boolean(capRes && capRes.captured),
            byteSize: (capRes && capRes.byteSize) || 0,
            released: false
          });

          if (results.length > 0 && results.length % 5 === 0) {
            emitCheckpoint({
              folderName: activeFolder,
              processedRowIds: Array.from(processedRowIds).slice(-600),
              scannedCount: results.length,
              lastSubject: results[results.length - 1].subject,
              updatedAt: new Date().toISOString()
            });
          }

          if (results.length >= maxCount || consecutiveOlder >= olderLimit) break;
        }

        await sendBgMsg({ type: 'RELEASE_OUTLOOK_FRAME', frameId });
        await sendBgMsg({
          type: 'FRAME_SCAN_PROGRESS',
          frameIndex,
          totalInFrame: pendingChecklist.length,
          doneInFrame: pendingChecklist.length,
          scannedTotal: results.length,
          captured: false,
          byteSize: 0,
          released: true
        });
      }

      if (results.length >= maxCount || consecutiveOlder >= olderLimit) break;
      if (!scrollBox || !canElementScroll(scrollBox)) {
        scrollBox = findScrollableContainer(listbox);
      }
      if (!scrollBox) break;
      if (!foundNewInPass) {
        idleScrolls += 1;
      } else {
        idleScrolls = 0;
      }
      const prevFrameTailKeys = frameRows.slice(-3).map((el) => getRowUniqueKey(el)).filter(Boolean);
      const prevScroll = scrollBox.scrollTop;
      const viewH = scrollBox.clientHeight || 500;
      const scrollRatio = isFastMode ? 0.56 : 0.42;
      const minStep = isFastMode ? 240 : 150;
      const stepPx = Math.max(Math.floor(viewH * scrollRatio), minStep);
      scrollBox.scrollTop = prevScroll + stepPx;
      scrollBox.dispatchEvent(new Event('scroll', { bubbles: true }));
      if (!foundNewInPass) {
        await stepOutlookWithArrowDown();
      }
      if (scrollBox.scrollTop === prevScroll && frameRows.length > 0) {
        frameRows[frameRows.length - 1].scrollIntoView({ block: 'start' });
      }
      await sleep(foundNewInPass ? (isFastMode ? 300 : 460) : (isFastMode ? 550 : 800));

      // Overlap check: ensure we didn't jump past the tail of the previous frame
      if (foundNewInPass && prevFrameTailKeys.length > 0 && scrollBox.scrollTop > prevScroll + 40) {
        const nextVisibleKeys = new Set(getViewportFrameRows(scrollBox).map((el) => getRowUniqueKey(el)));
        const hasOverlap = prevFrameTailKeys.some((k) => nextVisibleKeys.has(k));
        const atBottom = scrollBox.scrollTop + viewH >= scrollBox.scrollHeight - 10;
        if (!hasOverlap && !atBottom) {
          scrollBox.scrollTop = Math.max(prevScroll + Math.floor(minStep * 0.6), scrollBox.scrollTop - Math.floor(viewH * 0.28));
          scrollBox.dispatchEvent(new Event('scroll', { bubbles: true }));
          await sleep(260);
        }
      }
      if (scrollBox.scrollTop === prevScroll && !foundNewInPass && idleScrolls >= (isFastMode ? 6 : 9)) break;
    }

    emitCheckpoint({
      folderName: activeFolder,
      processedRowIds: Array.from(processedRowIds).slice(-600),
      scannedCount: results.length,
      completed: true,
      updatedAt: new Date().toISOString()
    });

    return {
      ok: true,
      folderName: activeFolder,
      scannedCount: results.length,
      clickedCount,
      discardedByDate,
      preClickSkippedNewer,
      preClickSkippedOlder,
      sampleSeenDates,
      skippedDownloaded,
      emails: results
    };
  }

  function toYmdLocalAdapter(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function extractBodyFingerprintTokens(text) {
    const t = String(text || '');
    const out = {};
    const invM = t.match(/S[ốo]\s*h[óo]a\s*[đd][ơo]n\s*[:\-]?\s*([0-9]{4,10})/i);
    if (invM) out.invNo = invM[1];
    const codeM = t.match(/M[ãa]\s*tra\s*c[ứu]u\s*[:\-]?\s*([A-Z0-9_-]{5,30})/i);
    if (codeM) out.lookupCode = codeM[1].toUpperCase();
    return out;
  }

  function doesActiveEmailMatchMeta(em, meta = {}) {
    if (!em) return false;
    const targetConvId = meta.convId || '';
    const targetYmd = toYmdLocalAdapter(meta.receivedAt || '');
    const emYmd = toYmdLocalAdapter(em.receivedAt || '');
    if (targetYmd && emYmd && emYmd !== targetYmd) return false;
    // Check exact HH:MM timestamp if both have it (distinguishes same-day same-subject emails)
    if (meta.receivedDateText && em.receivedDateText) {
      const tMeta = cleanText(meta.receivedDateText).toLowerCase();
      const tEm = cleanText(em.receivedDateText).toLowerCase();
      if (/\d{1,2}:\d{2}/.test(tMeta) && /\d{1,2}:\d{2}/.test(tEm) && tMeta !== tEm) {
        return false;
      }
    } else if (meta.receivedAt && em.receivedAt && /T\d{2}:\d{2}/.test(meta.receivedAt) && /T\d{2}:\d{2}/.test(em.receivedAt)) {
      const diffMs = Math.abs(new Date(meta.receivedAt).getTime() - new Date(em.receivedAt).getTime());
      if (!Number.isNaN(diffMs) && diffMs > 120000) return false;
    }
    const targetSubj = cleanText(meta.subject || '').toLowerCase();
    const emSubj = cleanText(em.subject || '').toLowerCase();
    const subjOk = !targetSubj || !emSubj || emSubj === targetSubj || emSubj.includes(targetSubj) || targetSubj.includes(emSubj) || (targetSubj.length >= 24 && emSubj.includes(targetSubj.slice(0, 24)));
    if (!subjOk) return false;
    if (targetConvId && em.convId && em.convId !== targetConvId) {
      return false;
    }
    // Verify attachment filenames when both sides have attachments (prevents wrong same-subject email)
    const expFiles = Array.isArray(meta.expectedFileNames) ? meta.expectedFileNames.map((n) => String(n || '').toLowerCase()).filter(Boolean) : [];
    const emFiles = Array.isArray(em.attachments) ? em.attachments.map((a) => String(a.name || '').toLowerCase()).filter(Boolean) : [];
    if (expFiles.length > 0 && emFiles.length > 0) {
      const hasOverlap = expFiles.some((ef) => emFiles.some((af) => af === ef || af.includes(ef.slice(0, 12)) || ef.includes(af.slice(0, 12))));
      if (!hasOverlap) return false;
    }
    // Verify body invoice number / lookup code if available
    if (meta.bodyHint && em.bodyText) {
      const fpMeta = extractBodyFingerprintTokens(meta.bodyHint);
      const fpEm = extractBodyFingerprintTokens(em.bodyText);
      if (fpMeta.invNo && fpEm.invNo && fpMeta.invNo !== fpEm.invNo) return false;
      if (fpMeta.lookupCode && fpEm.lookupCode && fpMeta.lookupCode !== fpEm.lookupCode) return false;
    }
    return true;
  }

  async function openEmailInOutlook(meta = {}) {
    const targetConvId = meta.convId || '';
    const targetSubjFull = cleanText(meta.subject || '').toLowerCase();
    const targetYmd = toYmdLocalAdapter(meta.receivedAt || '');

    const currentOpen = readActiveEmail();
    if (currentOpen.ok && currentOpen.email && doesActiveEmailMatchMeta(currentOpen.email, meta)) {
      return { ok: true, message: 'Email đã đang mở sẵn trên Outlook Web.' };
    }

    const curActiveFolder = detectActiveFolder().toLowerCase();
    const metaLeafFolder = cleanText(String(meta.folderName || '').split(/[›>/]/).pop() || '').toLowerCase();
    if (meta.folderName && curActiveFolder !== cleanText(meta.folderName).toLowerCase() && (!metaLeafFolder || curActiveFolder !== metaLeafFolder)) {
      await switchOutlookFolder(meta.folderName);
    }

    const listbox = document.querySelector('[role="listbox"]');
    const findMatch = () => {
      const items = queryAllUnique(document, SELECTORS.inboxListItems);
      // Pass 1: exact data-convid match ONLY
      if (targetConvId) {
        const byConv = items.find((item) => item.getAttribute('data-convid') === targetConvId);
        if (byConv) return byConv;
      }
      // Pass 2: match when row has no conflicting convId, subject + date match, and score by rowTextHint if multiple match
      const targetRowHint = cleanText(meta.rowTextHint || '').toLowerCase();
      const candidates = items.filter((item) => {
        const rowConv = item.getAttribute('data-convid') || '';
        if (targetConvId && rowConv && rowConv !== targetConvId) return false;
        const combined = cleanText((item.getAttribute('aria-label') || '') + ' ' + (item.innerText || ''));
        const txt = combined.toLowerCase();
        const subjMatch = targetSubjFull && (txt.includes(targetSubjFull) || txt.includes(targetSubjFull.slice(0, 60)));
        if (!subjMatch) return false;
        if (targetYmd) {
          const rowIso = extractRowDateFromItem(item);
          const rowYmd = toYmdLocalAdapter(rowIso);
          if (rowYmd && rowYmd !== targetYmd) return false;
        }
        return true;
      });
      if (candidates.length <= 1 || !targetRowHint) return candidates[0] || null;
      let best = candidates[0];
      let bestScore = -1;
      for (const item of candidates) {
        const txt = cleanText((item.getAttribute('aria-label') || '') + ' ' + (item.innerText || '')).toLowerCase();
        if (txt === targetRowHint || txt.includes(targetRowHint) || targetRowHint.includes(txt)) {
          return item;
        }
        let score = 0;
        const tailSnippet = targetRowHint.slice(-60);
        if (tailSnippet && txt.includes(tailSnippet)) score += 3;
        const midSnippet = targetRowHint.slice(Math.floor(targetRowHint.length * 0.4), Math.floor(targetRowHint.length * 0.4) + 50);
        if (midSnippet.length >= 16 && txt.includes(midSnippet)) score += 2;
        if (score > bestScore) {
          bestScore = score;
          best = item;
        }
      }
      return best;
    };

    const getVisibleDateBounds = (sBox) => {
      const items = queryAllUnique(document, SELECTORS.inboxListItems);
      const sRect = sBox ? sBox.getBoundingClientRect() : null;
      const dates = [];
      for (let i = 0; i < items.length; i += 1) {
        const el = items[i];
        if (sRect) {
          const r = el.getBoundingClientRect();
          if (!r || r.bottom < sRect.top || r.top > sRect.bottom) continue;
        }
        const ymd = toYmdLocalAdapter(extractRowDateFromItem(el));
        if (ymd) dates.push(ymd);
      }
      if (dates.length === 0) return { min: '', max: '' };
      dates.sort();
      return { min: dates[0], max: dates[dates.length - 1] };
    };

    let matched = findMatch();
    const sBox = findScrollableContainer(listbox);

    // 1. Jump directly to saved scrollTopHint (and probe +-450px if virtualized list shifted)
    if (!matched && sBox && typeof meta.scrollTopHint === 'number' && meta.scrollTopHint >= 0) {
      const baseTop = Math.max(0, meta.scrollTopHint - 140);
      const probes = [baseTop, Math.max(0, baseTop - 450), baseTop + 450];
      for (const pos of probes) {
        sBox.scrollTop = pos;
        sBox.dispatchEvent(new Event('scroll', { bubbles: true }));
        await sleep(220);
        matched = findMatch();
        if (matched) break;
      }
    }

    // 2. Smart Date-Aware Directional Seeking (UP if currently below targetYmd, DOWN if currently above targetYmd)
    if (!matched && sBox) {
      let direction = 0; // -1 = scroll UP (to newer), +1 = scroll DOWN (to older)
      if (targetYmd) {
        const bounds = getVisibleDateBounds(sBox);
        if (bounds.max && bounds.max < targetYmd) direction = -1;
        else if (bounds.min && bounds.min > targetYmd) direction = 1;
      }
      if (direction === 0) {
        sBox.scrollTop = 0;
        sBox.dispatchEvent(new Event('scroll', { bubbles: true }));
        await sleep(240);
        matched = findMatch();
        direction = 1;
      }

      let stuckCount = 0;
      let passedZoneCount = 0;
      for (let step = 0; step < 60 && !matched; step += 1) {
        matched = findMatch();
        if (matched) break;

        if (targetYmd) {
          const bounds = getVisibleDateBounds(sBox);
          if (direction === 1 && bounds.max && bounds.max < targetYmd) {
            passedZoneCount += 1;
            if (passedZoneCount >= 3) break; // Passed older than target date -> stop safely
          } else if (direction === -1 && bounds.min && bounds.min > targetYmd) {
            passedZoneCount += 1;
            if (passedZoneCount >= 3) break; // Passed newer than target date -> stop safely
          } else {
            passedZoneCount = 0;
          }
        }

        const before = sBox.scrollTop;
        const stepSize = Math.max(Math.floor((sBox.clientHeight || 480) * 0.72), 280);
        sBox.scrollTop = direction === -1 ? Math.max(0, before - stepSize) : before + stepSize;
        sBox.dispatchEvent(new Event('scroll', { bubbles: true }));
        await sleep(260);
        if (sBox.scrollTop === before) {
          stuckCount += 1;
          if (stuckCount >= 2) break;
        } else {
          stuckCount = 0;
        }
      }
    }

    // 3. Full top-to-bottom fallback scan in case virtualized list or scrollTopHint missed the row
    if (!matched && sBox) {
      sBox.scrollTop = 0;
      sBox.dispatchEvent(new Event('scroll', { bubbles: true }));
      await sleep(260);
      matched = findMatch();
      let fbStuck = 0;
      for (let step = 0; step < 70 && !matched; step += 1) {
        const before = sBox.scrollTop;
        const stepSize = Math.max(Math.floor((sBox.clientHeight || 480) * 0.78), 280);
        sBox.scrollTop = before + stepSize;
        sBox.dispatchEvent(new Event('scroll', { bubbles: true }));
        await sleep(180);
        matched = findMatch();
        if (matched) break;
        if (sBox.scrollTop === before) {
          fbStuck += 1;
          if (fbStuck >= 2) break;
        } else {
          fbStuck = 0;
        }
      }
    }

    if (!matched) {
      return {
        ok: false,
        reason: targetYmd
          ? `Không tìm thấy email ngày ${targetYmd} đúng vùng ngày trên Outlook — đã dừng an toàn để tránh chạy lệch.`
          : 'Không tìm thấy email này trong danh sách hiển thị hiện tại của Outlook.'
      };
    }

    await safeClickEmailRow(matched);
    await sleep(600);
    dismissPreviewOverlayIfAny();
    let afterClickActive = readActiveEmail();
    if (!afterClickActive.ok || !doesActiveEmailMatchMeta(afterClickActive.email, meta)) {
      matched.focus();
      matched.click();
      matched.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
      await sleep(650);
      dismissPreviewOverlayIfAny();
    }
    return { ok: true, message: 'Đã mở email gốc trong Outlook Web.' };
  }

  async function composeReplyInOutlook(replyBodyText) {
    const pane = queryFirst(document, SELECTORS.readingPane);
    if (!pane) {
      return { ok: false, reason: 'Không tìm thấy ngăn đọc email trên Outlook.' };
    }

    const buttons = Array.from(pane.querySelectorAll('button, [role="button"]'));
    const replyBtn = buttons.find((b) => {
      const lbl = cleanText(b.getAttribute('aria-label') || b.getAttribute('title') || b.textContent || '').toLowerCase();
      return (lbl === 'trả lời' || lbl === 'reply' || lbl.startsWith('trả lời ') || lbl.startsWith('reply ')) && !lbl.includes('tất cả') && !lbl.includes('all');
    });

    if (!replyBtn) {
      return { ok: false, reason: 'Không tìm thấy nút "Trả lời" trên email đang mở.' };
    }

    replyBtn.click();
    await sleep(900);

    const editor =
      document.querySelector('[role="textbox"][contenteditable="true"][aria-label*="nội dung" i]') ||
      document.querySelector('[role="textbox"][contenteditable="true"][aria-label*="message body" i]') ||
      document.querySelector('[role="textbox"][contenteditable="true"]');

    if (!editor) {
      return { ok: false, reason: 'Đã mở khung Trả lời nhưng chưa tìm thấy ô nhập nội dung; bạn có thể dán nội dung đã copy.' };
    }

    editor.focus();
    const htmlLines = String(replyBodyText || '')
      .split('\n')
      .map((line) => `<div>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') || '<br>'}</div>`)
      .join('');
    editor.innerHTML = htmlLines + editor.innerHTML;
    editor.dispatchEvent(new Event('input', { bubbles: true }));

    return { ok: true, message: 'Đã điền mẫu trả lời vào khung soạn thảo Outlook. Vui lòng kiểm tra và bấm Gửi.' };
  }

  async function tryFetchAttachmentBlob(attachment) {
    if (!attachment || !attachment.downloadUrl) {
      return {
        ok: false,
        reason: 'Outlook không cung cấp URL tải trực tiếp trong DOM; vui lòng tải tệp thủ công từ email hoặc dùng nút mở tệp.'
      };
    }
    try {
      const resp = await fetch(attachment.downloadUrl, { credentials: 'include' });
      if (!resp.ok) {
        return { ok: false, reason: `HTTP ${resp.status} khi tải tệp từ Outlook.` };
      }
      const buffer = await resp.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 1) {
        binary += String.fromCharCode(bytes[i]);
      }
      return {
        ok: true,
        base64: btoa(binary),
        mimeType: resp.headers.get('content-type') || 'application/octet-stream',
        size: bytes.length
      };
    } catch (err) {
      return {
        ok: false,
        reason: `Không thể tự động tải tệp (${err.message}). Cần thao tác tải thủ công.`
      };
    }
  }

  function waitForConditionWithObserver(targetEl, predicate, timeoutMs = 3200, pollMs = 200) {
    try {
      const immediate = predicate();
      if (immediate) return Promise.resolve(immediate);
    } catch (_) {}
    return new Promise((resolve) => {
      let done = false;
      let observer = null;
      let pollTimer = null;
      let timeoutTimer = null;
      const finish = (val) => {
        if (done) return;
        done = true;
        if (observer) { try { observer.disconnect(); } catch (_) {} }
        if (pollTimer) clearInterval(pollTimer);
        if (timeoutTimer) clearTimeout(timeoutTimer);
        resolve(val || null);
      };
      const check = () => {
        try {
          const res = predicate();
          if (res) finish(res);
        } catch (_) {}
      };
      if (typeof MutationObserver !== 'undefined' && targetEl && typeof targetEl === 'object') {
        try {
          observer = new MutationObserver(check);
          observer.observe(targetEl, { childList: true, subtree: true, attributes: true });
        } catch (_) {}
      }
      pollTimer = setInterval(check, pollMs);
      timeoutTimer = setTimeout(() => finish(null), timeoutMs);
    });
  }

  async function openEmailAndDownload(meta = {}) {
    const openRes = await openEmailInOutlook(meta);
    if (!openRes.ok) {
      return openRes;
    }
    // Auto-expand collapsed message cards if Outlook Conversation View is active
    try {
      const paneEl = queryFirst(document, SELECTORS.readingPane) || document.querySelector('[role="main"]');
      if (paneEl) {
        const collapsedMsgs = Array.from(paneEl.querySelectorAll('[data-testid*="message" i][aria-expanded="false"], [role="region"][aria-expanded="false"], button[aria-expanded="false"][aria-label*="Expand" i], button[aria-expanded="false"][aria-label*="Mở rộng" i]'));
        if (collapsedMsgs.length > 0 && collapsedMsgs.length <= 6) {
          collapsedMsgs.forEach((btn) => { try { btn.click(); } catch (_) {} });
          await sleep(280);
        }
      }
    } catch (_) {}

    // Event-driven MutationObserver wait for reading pane (0ms wasted delay when ready, up to 3.4s when slow)
    const paneTarget = queryFirst(document, SELECTORS.readingPane) || document.querySelector('[role="main"]') || document.body;
    let active = await waitForConditionWithObserver(paneTarget, () => {
      const cur = readActiveEmail();
      if (cur.ok && cur.email && doesActiveEmailMatchMeta(cur.email, meta)) {
        const expected = Array.isArray(meta.expectedFileNames) ? meta.expectedFileNames : [];
        const hasAtts = cur.email.attachments && cur.email.attachments.length > 0;
        if (expected.length === 0 || hasAtts) return cur;
      }
      return null;
    }, 3400, 180);
    if (!active) active = readActiveEmail();
    if (!active.ok || !active.email) {
      return { ok: false, reason: 'Không đọc được nội dung email đang mở trên Outlook.' };
    }
    const targetYmd = toYmdLocalAdapter(meta.receivedAt || '');
    const activeYmd = toYmdLocalAdapter(active.email.receivedAt || '');
    if (targetYmd && activeYmd && activeYmd !== targetYmd) {
      return { ok: false, reason: `Email đang mở (${activeYmd}) không khớp ngày cần tải (${targetYmd}) — đã chặn tải nhầm!` };
    }
    if (!doesActiveEmailMatchMeta(active.email, meta)) {
      return { ok: false, reason: `Email đang mở ("${active.email.subject}") không khớp email đã quét — đã chặn tải nhầm!` };
    }

    const allowedExts = Array.isArray(meta.allowedExts) && meta.allowedExts.length
      ? meta.allowedExts
      : (meta.pdfOnly ? ['pdf'] : ['pdf', 'xml', 'zip', 'excel']);
    const atts = active.email.attachments || [];
    const expectedLower = Array.isArray(meta.expectedFileNames) ? meta.expectedFileNames.map((n) => String(n || '').toLowerCase()).filter(Boolean) : [];
    const matchingAtts = atts.filter((a) => {
      const fmtOk = allowedExts.includes((a.format || '').toLowerCase());
      if (!fmtOk) return false;
      if (expectedLower.length > 0) {
        return expectedLower.includes(String(a.name || '').toLowerCase());
      }
      return true;
    });
    const targetNames = matchingAtts.map((a) => a.name);
    const hasUnwanted = atts.some((a) => !allowedExts.includes((a.format || '').toLowerCase()));
    if (atts.length > 0 && targetNames.length === 0) {
      return { ok: false, reason: `Email không có tệp khớp loại đã chọn (${allowedExts.join(', ').toUpperCase()}) hoặc tên tệp đã quét.` };
    }
    return triggerAttachmentDownload(allowedExts, targetNames, hasUnwanted);
  }

  async function triggerAttachmentDownload(allowedExtsOrPdfOnly = ['pdf'], targetFileNames = [], hasUnwantedExts = false) {
    const allowedExts = Array.isArray(allowedExtsOrPdfOnly)
      ? allowedExtsOrPdfOnly.map((e) => (e === 'excel' ? 'xlsx' : String(e).toLowerCase()))
      : (allowedExtsOrPdfOnly ? ['pdf'] : ['pdf', 'xml', 'zip', 'xlsx', 'xls']);

    const pane = queryFirst(document, SELECTORS.readingPane) || document.querySelector('[role="main"]');
    if (!pane) {
      return { ok: false, reason: 'Không tìm thấy ngăn đọc email trên Outlook.' };
    }

    const clickMenuDownload = async () => {
      const dlMenu = await waitForConditionWithObserver(document.body, () => {
        const menuItems = Array.from(document.querySelectorAll('[role="menuitem"], [role="menu"] button, [role="menu"] [role="button"], .ms-ContextualMenu-link'));
        return menuItems.find((m) => {
          const txt = cleanText(m.textContent || m.getAttribute('aria-label') || m.getAttribute('title') || '').toLowerCase();
          return (txt === 'tải xuống' || txt === 'download' || txt.includes('tải xuống') || txt.includes('download')) &&
                 !txt.includes('onedrive') && !txt.includes('tất cả') && !txt.includes('all') && !txt.includes('xem trước') && !txt.includes('preview');
        }) || null;
      }, 650, 70);
      if (dlMenu) {
        dlMenu.click();
        await sleep(220);
        return true;
      }
      // Close stray menu without clicking Preview
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
      return false;
    };

    const allButtons = Array.from(pane.querySelectorAll('button, [role="button"], a, span[role="button"]'));
    const extRegex = new RegExp(`\\.(${allowedExts.join('|')})(?:\\b|$)`, 'i');
    const getDeepBoxText = (el) => {
      if (!el) return '';
      const parts = [
        el.getAttribute('aria-label') || '',
        el.getAttribute('title') || '',
        el.getAttribute('download') || '',
        el.textContent || ''
      ];
      const subNodes = el.querySelectorAll('[title], [aria-label], [download]');
      for (let i = 0; i < subNodes.length; i += 1) {
        const sn = subNodes[i];
        if (sn.getAttribute('title')) parts.push(sn.getAttribute('title'));
        if (sn.getAttribute('aria-label')) parts.push(sn.getAttribute('aria-label'));
        if (sn.getAttribute('download')) parts.push(sn.getAttribute('download'));
      }
      return cleanText(parts.join(' '));
    };

    const candidates = Array.from(pane.querySelectorAll('[data-testid*="attachment"], [data-attachment-id], [role="listitem"], [role="option"]')).filter((el) => {
      return extRegex.test(getDeepBoxText(el));
    });

    if (candidates.length === 0) {
      const spans = Array.from(pane.querySelectorAll('span, div')).filter((el) => {
        const txt = cleanText(el.textContent || el.getAttribute('aria-label') || '');
        return extRegex.test(txt) && txt.length < 150;
      });
      spans.forEach((s) => {
        const box = s.closest('[role="listitem"], [role="option"], [data-attachment-id]') || s.parentElement;
        if (box && !candidates.includes(box)) candidates.push(box);
      });
    }

    const candidateHasText = (el) => extRegex.test(getDeepBoxText(el));
    // Prefer innermost individual attachment chips rather than an outer list/strip wrapper containing multiple attachments
    const leafCandidates = candidates.filter((box) => !candidates.some((other) => other !== box && box.contains(other) && candidateHasText(other)));
    const seenBoxes = new Set();
    const downloadedNames = new Set();
    let clickedAny = false;
    const matchesTargetName = (boxText, targetName) => {
      const t = String(targetName || '').toLowerCase().trim();
      if (!t) return false;
      if (boxText.includes(t)) return true;
      try {
        const dec = decodeURIComponent(t);
        if (boxText.includes(dec)) return true;
      } catch (_) {}
      const dotIdx = t.lastIndexOf('.');
      const stem = dotIdx > 0 ? t.slice(0, dotIdx) : t;
      const ext = dotIdx > 0 ? t.slice(dotIdx) : '';
      if (stem.length >= 8 && boxText.includes(stem.slice(0, 8)) && (!ext || boxText.includes(ext))) {
        return true;
      }
      return false;
    };

    for (let boxIdx = 0; boxIdx < leafCandidates.length; boxIdx += 1) {
      const box = leafCandidates[boxIdx];
      if (seenBoxes.has(box)) continue;
      seenBoxes.add(box);
      const boxText = getDeepBoxText(box).toLowerCase();
      if (!extRegex.test(boxText)) continue;
      if (targetFileNames.length > 0 && !targetFileNames.some((n) => matchesTargetName(boxText, n))) {
        continue;
      }
      const fnMatch = boxText.match(new RegExp(`([^\\s/\\\\:*?"<>|]+\\.(?:${allowedExts.join('|')}))`, 'i'));
      const matchedName = fnMatch ? fnMatch[1].toLowerCase() : `${boxText.slice(0, 48)}#${boxIdx}`;
      if (downloadedNames.has(matchedName)) continue;
      downloadedNames.add(matchedName);

      const unhl = highlightElement(box, '#10b981');
      try {
        const innerBtns = Array.from(box.querySelectorAll('button, [role="button"]'));
        // ONLY click explicit download icon or chevron/menu button — NEVER click the chip body (which opens Preview!)
        const directChipDl = innerBtns.find((b) => {
          const lb = cleanText(b.getAttribute('aria-label') || b.getAttribute('title') || b.textContent || '').toLowerCase();
          return (lb.includes('tải xuống') || lb.includes('download')) && !lb.includes('onedrive') && !lb.includes('xem') && !lb.includes('preview');
        });
        if (directChipDl) {
          directChipDl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
          directChipDl.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
          directChipDl.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true }));
          directChipDl.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
          directChipDl.click();
          clickedAny = true;
          await sleep(380);
          continue;
        }

        const menuBtn = innerBtns.find((b) => {
          const lb = cleanText(b.getAttribute('aria-label') || b.getAttribute('title') || '').toLowerCase();
          if (lb.includes('xem trước') || lb.includes('preview') || lb.includes('mở tệp') || lb.includes('open file')) return false;
          if (/\.(pdf|xml|zip|xlsx?)\b/i.test(lb) && b.getAttribute('aria-haspopup') !== 'menu') return false;
          const rect = b.getBoundingClientRect();
          if (rect && rect.width > 64 && b.getAttribute('aria-haspopup') !== 'menu') return false;
          return (
            b.getAttribute('aria-haspopup') === 'menu' ||
            b.getAttribute('aria-expanded') !== null ||
            lb.includes('more') ||
            lb.includes('tùy chọn') ||
            lb.includes('thao tác') ||
            lb.includes('menu') ||
            lb.includes('actions') ||
            lb.includes('mở menu') ||
            lb.includes('open menu') ||
            lb.includes('khác')
          );
        }) || innerBtns.find((b) => {
          const rect = b.getBoundingClientRect();
          const lb = cleanText(b.getAttribute('aria-label') || b.getAttribute('title') || '').toLowerCase();
          return rect && rect.width > 0 && rect.width <= 48 && !/\.(pdf|xml|zip|xlsx?)\b/i.test(lb) && !lb.includes('xem') && !lb.includes('preview');
        });

        if (menuBtn) {
          menuBtn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
          menuBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
          menuBtn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true }));
          menuBtn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
          menuBtn.click();
          if (await clickMenuDownload()) {
            clickedAny = true;
            continue;
          }
        }
        // Fallback: right-click contextmenu (never left-click body!)
        box.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
        if (await clickMenuDownload()) {
          clickedAny = true;
        }
      } finally {
        unhl();
        dismissPreviewOverlayIfAny();
      }
    }

    if (clickedAny) {
      return { ok: true, mode: 'selected_exts_menu', message: `Đã kích hoạt tải riêng tệp (${allowedExts.join(', ').toUpperCase()}) từ email.` };
    }
    if (hasUnwantedExts) {
      return { ok: false, reason: `Email có nhiều loại tệp nhưng chưa tìm được nút tải riêng (${allowedExts.join(', ').toUpperCase()}) — không tải tất cả để tránh tải nhầm.` };
    }

    const downloadAllBtn = !hasUnwantedExts ? allButtons.find((btn) => {
      const txt = cleanText(btn.textContent || btn.getAttribute('aria-label') || '').toLowerCase();
      return txt.includes('tải xuống tất cả') || txt.includes('download all');
    }) : null;

    if (downloadAllBtn) {
      downloadAllBtn.click();
      return { ok: true, mode: 'download_all', message: 'Đã kích hoạt nút "Tải xuống tất cả" trên Outlook.' };
    }

    const singleDlBtn = allButtons.find((btn) => {
      const label = cleanText(btn.getAttribute('aria-label') || btn.getAttribute('title') || btn.textContent || '').toLowerCase();
      return (label.includes('tải xuống') || label.includes('download')) && !label.includes('onedrive') && !label.includes('xem') && !label.includes('preview');
    });

    if (singleDlBtn) {
      singleDlBtn.click();
      return { ok: true, mode: 'single_download', message: 'Đã kích hoạt nút tải tệp đính kèm trên Outlook.' };
    }

    const attMoreBtn = allButtons.find((btn) => {
      const label = cleanText(btn.getAttribute('aria-label') || btn.getAttribute('title') || '').toLowerCase();
      return label.includes('tùy chọn khác') || label.includes('more actions') || label.includes('attachment actions') || label.includes('thao tác tệp') || label.includes('open menu') || label.includes('mở menu');
    });
    if (attMoreBtn) {
      attMoreBtn.click();
      await sleep(300);
      const menuItems = Array.from(document.querySelectorAll('[role="menuitem"], [role="menu"] button'));
      const dlMenu = menuItems.find((m) => {
        const t = cleanText(m.textContent || m.getAttribute('aria-label') || '').toLowerCase();
        return t === 'tải xuống' || t === 'download' || t.includes('tải xuống');
      });
      if (dlMenu) {
        dlMenu.click();
        return { ok: true, mode: 'menu_download', message: 'Đã kích hoạt tải tệp từ menu đính kèm.' };
      }
    }

    return { ok: false, reason: 'Không tìm thấy nút tải xuống tệp đính kèm trong giao diện email.' };
  }

  function diagnoseOutlookDom() {
    if (!isOutlookPage()) {
      return { ok: false, error: 'Tab hiện tại không phải Outlook Web.' };
    }
    if (global.PinOutlookLocator && global.PinOutlookLocator.calibrateAndHighlight) {
      const activeRes = readActiveEmail();
      return global.PinOutlookLocator.calibrateAndHighlight(
        detectActiveFolder(),
        activeRes.ok ? activeRes.email : null
      );
    }
    const listbox = document.querySelector('[role="listbox"]');
    const scrollBox = findScrollableContainer(listbox);
    const rows = queryAllUnique(document, SELECTORS.inboxListItems);
    const pane = queryFirst(document, SELECTORS.readingPane);
    const activeFolder = detectActiveFolder();
    const activeRes = readActiveEmail();

    const cleanups = [];
    if (listbox) cleanups.push(highlightElement(listbox, '#0284c7'));
    if (pane) cleanups.push(highlightElement(pane, '#059669'));

    const sampleRows = rows.slice(0, 3).map((row, idx) => {
      const r = row.getBoundingClientRect();
      const cx = Math.round(r.left + Math.min(92, Math.max(46, r.width * 0.22)));
      const cy = Math.round(r.top + Math.min(18, Math.max(10, r.height * 0.22)));
      const hitEl = document.elementFromPoint(cx, cy);
      const safe = Boolean(hitEl && row.contains(hitEl) && !isAttachmentOrActionEl(hitEl));
      const dot = document.createElement('div');
      dot.style.cssText = `position:fixed;left:${cx - 6}px;top:${cy - 6}px;width:12px;height:12px;border-radius:50%;background:${safe ? '#16a34a' : '#dc2626'};border:2px solid #fff;z-index:999999;pointer-events:none;box-shadow:0 0 0 2px rgba(0,0,0,0.25);`;
      document.body.appendChild(dot);
      cleanups.push(() => dot.remove());
      return {
        index: idx + 1,
        convId: row.getAttribute('data-convid') || '',
        dateText: toYmdLocalAdapter(extractRowDateIso(cleanText((row.getAttribute('aria-label') || '') + ' ' + (row.innerText || '')))),
        safeClickPoint: { x: cx, y: cy, safe }
      };
    });

    if (pane) {
      const attNodes = pane.querySelectorAll('[data-testid*="attachment" i], [data-attachment-id]');
      attNodes.forEach((n) => cleanups.push(highlightElement(n, '#d97706')));
    }

    setTimeout(() => {
      cleanups.forEach((fn) => { try { fn(); } catch (_) {} });
    }, 3500);

    return {
      ok: true,
      activeFolder,
      hasListbox: Boolean(listbox),
      hasScrollBox: Boolean(scrollBox),
      scrollHeight: scrollBox ? scrollBox.scrollHeight : 0,
      clientHeight: scrollBox ? scrollBox.clientHeight : 0,
      visibleRowCount: rows.length,
      hasReadingPane: Boolean(pane),
      sampleRows,
      activeEmail: activeRes.ok ? {
        subject: activeRes.email.subject,
        senderName: activeRes.email.senderName,
        senderEmail: activeRes.email.senderEmail,
        receivedAt: activeRes.email.receivedAt,
        attachmentCount: (activeRes.email.attachments || []).length,
        attachments: (activeRes.email.attachments || []).map((a) => a.name),
        linkCount: (activeRes.email.links || []).length
      } : null
    };
  }

  global.PinOutlookAdapter = {
    OUTLOOK_HOSTS,
    isOutlookPage,
    detectReadiness,
    getAccessibleFolders,
    getDescendantScannableFolders,
    detectActiveFolder,
    switchOutlookFolder,
    readActiveEmail,
    readVisibleEmailList,
    batchScanVisibleEmails,
    openEmailInOutlook,
    openEmailAndDownload,
    triggerAttachmentDownload,
    composeReplyInOutlook,
    tryFetchAttachmentBlob,
    diagnoseOutlookDom
  };
})(typeof window !== 'undefined' ? window : globalThis);
