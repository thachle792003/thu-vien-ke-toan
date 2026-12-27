(() => {
  const MAX_RESULTS = 3;
  const FETCH_TIMEOUT_MS = 12000;
  const IMAGE_TIMEOUT_MS = 15000;
  const MAX_IMAGE_BYTES = 12 * 1024 * 1024; // 12 MB safety cap

  function withTimeout(ms) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    return { signal: ctrl.signal, clear: () => clearTimeout(timer) };
  }

  function decodeHtmlEntities(str) {
    return String(str || "")
      .replace(/&quot;/g, '"')
      .replace(/&#34;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&#(\d+);/g, (_, n) => {
        const code = Number(n);
        return Number.isFinite(code) ? String.fromCharCode(code) : "";
      });
  }

  function cleanUrl(u) {
    if (!u || typeof u !== "string") return "";
    const trimmed = u.trim();
    if (!/^https?:\/\//i.test(trimmed)) return "";
    return trimmed;
  }

  function isLikelyBadImageUrl(u) {
    return /\.(svg|ico)(\?|$)/i.test(u) || /data:image\//i.test(u);
  }

  function dedupeResults(list) {
    const seen = new Set();
    const out = [];
    for (const item of list) {
      const key = item.imageUrl || item.thumbUrl;
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(item);
      if (out.length >= MAX_RESULTS) break;
    }
    return out;
  }

  // Source 1: Bing Images (best for Vietnamese descriptions & specific equipment/products)
  async function searchBing(query) {
    const url =
      `https://www.bing.com/images/search?q=${encodeURIComponent(query)}` +
      `&form=HDRSC2&first=1&tsc=ImageHoverTitle&qft=+filterui:photo-photo`;
    const t = withTimeout(FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        signal: t.signal,
        headers: {
          "Accept": "text/html,application/xhtml+xml",
          "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7"
        }
      });
      if (!res.ok) throw new Error(`Bing HTTP ${res.status}`);
      const html = await res.text();

      const results = [];
      const re = /\bm="([^"]+)"/g;
      let match;
      while ((match = re.exec(html)) !== null && results.length < 18) {
        try {
          const decoded = decodeHtmlEntities(match[1]);
          const data = JSON.parse(decoded);
          const imageUrl = cleanUrl(data.murl);
          const thumbUrl = cleanUrl(data.turl) || imageUrl;
          if (!imageUrl || isLikelyBadImageUrl(imageUrl)) continue;
          const title = String(data.t || data.desc || query)
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 90);
          results.push({
            id: `bing_${results.length}_${Date.now()}`,
            title: title || query,
            imageUrl,
            thumbUrl,
            source: "Bing",
            pageUrl: cleanUrl(data.purl)
          });
        } catch {
          // Skip malformed attribute
        }
      }
      return dedupeResults(results);
    } finally {
      t.clear();
    }
  }

  // Source 2: Openverse API (free, no key, CC photos)
  async function searchOpenverse(query) {
    const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=12&format=json`;
    const t = withTimeout(FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        signal: t.signal,
        headers: { "Accept": "application/json" }
      });
      if (!res.ok) throw new Error(`Openverse HTTP ${res.status}`);
      const json = await res.json();
      const rows = Array.isArray(json?.results) ? json.results : [];
      const results = [];
      for (const r of rows) {
        const imageUrl = cleanUrl(r.url);
        const thumbUrl = cleanUrl(r.thumbnail) || imageUrl;
        if (!imageUrl || isLikelyBadImageUrl(imageUrl)) continue;
        results.push({
          id: `ov_${results.length}_${Date.now()}`,
          title: String(r.title || query).trim().slice(0, 90),
          imageUrl,
          thumbUrl,
          source: "Openverse",
          pageUrl: cleanUrl(r.foreign_landing_url)
        });
      }
      return dedupeResults(results);
    } finally {
      t.clear();
    }
  }

  // Source 3: Wikimedia Commons API (free, no key, great for objects/buildings/equipment)
  async function searchWikimedia(query) {
    const url =
      `https://commons.wikimedia.org/w/api.php?action=query&generator=search` +
      `&gsrsearch=${encodeURIComponent(query)}&gsrnamespace=6&gsrlimit=12` +
      `&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=800&format=json&origin=*`;
    const t = withTimeout(FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        signal: t.signal,
        headers: { "Accept": "application/json" }
      });
      if (!res.ok) throw new Error(`Wikimedia HTTP ${res.status}`);
      const json = await res.json();
      const pages = Object.values(json?.query?.pages || {});
      const results = [];
      for (const p of pages) {
        const info = Array.isArray(p.imageinfo) ? p.imageinfo[0] : null;
        if (!info) continue;
        const mime = String(info.mime || "").toLowerCase();
        if (!mime.startsWith("image/") || mime.includes("svg")) continue;
        const imageUrl = cleanUrl(info.thumburl || info.url);
        const thumbUrl = cleanUrl(info.thumburl || info.url);
        if (!imageUrl) continue;
        const rawTitle = String(p.title || "").replace(/^File:/i, "").replace(/\.[^.]+$/, "");
        results.push({
          id: `wiki_${results.length}_${Date.now()}`,
          title: rawTitle.slice(0, 90) || query,
          imageUrl,
          thumbUrl,
          source: "Wikimedia",
          pageUrl: cleanUrl(info.descriptionurl)
        });
      }
      return dedupeResults(results);
    } finally {
      t.clear();
    }
  }

  async function handleSearchImages(rawQuery) {
    const query = String(rawQuery || "").trim();
    if (!query) return { ok: false, error: "Vui lòng nhập mô tả ảnh cần tìm." };

    const errors = [];
    const sources = [
      { name: "Bing", fn: searchBing },
      { name: "Openverse", fn: searchOpenverse },
      { name: "Wikimedia", fn: searchWikimedia }
    ];

    for (const s of sources) {
      try {
        const items = await s.fn(query);
        if (items && items.length > 0) {
          return {
            ok: true,
            source: s.name,
            results: items.slice(0, MAX_RESULTS)
          };
        }
      } catch (err) {
        errors.push(`${s.name}: ${err.name === "AbortError" ? "hết thời gian chờ" : err.message}`);
      }
    }

    return {
      ok: false,
      error: errors.length
        ? `Không tìm được ảnh phù hợp (${errors.join(" | ")}). Hãy thử từ khóa ngắn hoặc rõ hơn.`
        : "Không tìm thấy ảnh phù hợp với mô tả này. Hãy thử từ khóa khác."
    };
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    let binary = "";
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode.apply(null, slice);
    }
    return btoa(binary);
  }

  async function fetchOneImage(url) {
    const t = withTimeout(IMAGE_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        signal: t.signal,
        headers: {
          "Accept": "image/avif,image/webp,image/apng,image/jpeg,image/png,image/*,*/*;q=0.8"
        }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const contentType = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (contentType && !contentType.startsWith("image/") && contentType !== "application/octet-stream") {
        throw new Error(`Không phải tệp ảnh (${contentType})`);
      }
      const buf = await res.arrayBuffer();
      if (!buf || buf.byteLength === 0) throw new Error("Dữ liệu ảnh rỗng");
      if (buf.byteLength > MAX_IMAGE_BYTES) throw new Error("Ảnh quá lớn (> 12 MB)");

      const base64 = arrayBufferToBase64(buf);
      const mime = contentType.startsWith("image/") ? contentType : "image/jpeg";
      return {
        dataUrl: `data:${mime};base64,${base64}`,
        mime,
        size: buf.byteLength
      };
    } finally {
      t.clear();
    }
  }

  async function handleDownloadImage(imageUrl, thumbUrl) {
    const candidates = [cleanUrl(imageUrl), cleanUrl(thumbUrl)].filter(Boolean);
    const unique = [...new Set(candidates)];
    if (!unique.length) return { ok: false, error: "URL ảnh không hợp lệ." };

    const errs = [];
    for (const url of unique) {
      try {
        const img = await fetchOneImage(url);
        return { ok: true, usedUrl: url, ...img };
      } catch (err) {
        errs.push(err.name === "AbortError" ? "hết thời gian tải" : err.message);
      }
    }
    return {
      ok: false,
      error: `Không tải được ảnh từ nguồn (${errs.join(" / ")}). Hãy chọn ảnh khác.`
    };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== "object") return false;
    if (msg.type === "BIA_SEARCH_IMAGES") {
      handleSearchImages(msg.query)
        .then(sendResponse)
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }
    if (msg.type === "BIA_DOWNLOAD_IMAGE") {
      handleDownloadImage(msg.imageUrl, msg.thumbUrl)
        .then(sendResponse)
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }
    return false;
  });
})();
