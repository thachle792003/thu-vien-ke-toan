import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, "legal-monitor");
const WATCHLIST_PATH = path.join(DATA_DIR, "watchlist.json");
const STATE_PATH = path.join(DATA_DIR, "state.json");
const LATEST_PATH = path.join(DATA_DIR, "latest.json");
const TIMEOUT_MS = 25000;

function decodeXml(value = "") {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim();
}
export function parseRss(xml) {
  const items = [];
  for (const match of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const block = match[1];
    const read = tag => decodeXml((block.match(new RegExp("<" + tag + "\\b[^>]*>([\\s\\S]*?)<\\/" + tag + ">", "i")) || [,""])[1]);
    const title = read("title"), url = read("link"), pubDate = read("pubDate"), description = read("description");
    if (title && url) items.push({ title, url, pubDate, description: description.slice(0, 450) });
  }
  return items;
}
export function isOfficialUrl(value, domains) {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return domains.some(d => host === d || host.endsWith("." + d));
  } catch { return false; }
}
async function fetchText(url) {
  const response = await fetch(url, {
    headers: { "user-agent": "FinHub-Legal-Monitor/1.0 (+https://github.com/thachle792003/thu-vien-ke-toan)", "accept": "text/html,application/rss+xml,application/xml;q=0.9,*/*;q=0.8" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: "follow"
  });
  if (!response.ok) throw new Error("HTTP " + response.status);
  const finalUrl = response.url || url;
  return { body: await response.text(), finalUrl, contentType: response.headers.get("content-type") || "" };
}
function writeJson(file, data) { fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n", "utf8"); }
function normalizeSourceBody(text) {
  return text
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ").trim();
}
function sha256(text) { return crypto.createHash("sha256").update(text).digest("hex"); }
function uniqueAlerts(alerts) {
  const seen = new Set();
  return alerts.filter(a => { const k = [a.type,a.sourceId,a.queryId,a.url,a.title].join("|"); if(seen.has(k))return false;seen.add(k);return true; });
}
async function run() {
  const watchlist = JSON.parse(fs.readFileSync(WATCHLIST_PATH, "utf8"));
  const state = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
  state.sources ||= {}; state.queries ||= {};
  const now = new Date(), runAt = now.toISOString(), alerts = [], sources = [], searchResults = [], errors = [];
  let successCount = 0, failureCount = 0;

  for (const source of watchlist.sources || []) {
    if (source.snapshot === false) {
      sources.push({ id: source.id, label: source.label, toolIds: source.toolIds, url: source.url, status: "search_only", checkedAt: runAt, note: source.monitorNote || "Theo dõi qua kết quả tìm kiếm; không so sánh nội dung trang." });
      continue;
    }
    try {
      const result = await fetchText(source.url);
      if (!isOfficialUrl(result.finalUrl, watchlist.officialDomains)) throw new Error("Redirect tới domain không nằm trong danh sách nguồn chính thức: " + new URL(result.finalUrl).hostname);
      const hash = sha256(normalizeSourceBody(result.body)), previous = state.sources[source.id];
      const changed = !!previous && previous.hash !== hash;
      if (changed) alerts.push({
        type: "source_changed", severity: "warning", sourceId: source.id,
        toolIds: source.toolIds, title: "Nội dung nguồn chính sách đã thay đổi",
        detail: source.label + " có nội dung khác lần kiểm tra trước. Cần mở nguồn và xác minh đây là cập nhật pháp lý hay thay đổi trình bày website.",
        url: result.finalUrl
      });
      sources.push({ id: source.id, label: source.label, toolIds: source.toolIds, url: result.finalUrl, status: changed ? "changed" : previous ? "unchanged" : "baseline_created", checkedAt: runAt, hash });
      state.sources[source.id] = { hash, checkedAt: runAt, url: result.finalUrl, label: source.label };
      successCount++;
    } catch (error) {
      failureCount++;
      const previous = state.sources[source.id];
      sources.push({ id: source.id, label: source.label, toolIds: source.toolIds, url: source.url, status: "unavailable", checkedAt: runAt, error: String(error.message || error) });
      errors.push({ scope: "source", id: source.id, message: String(error.message || error) });
      alerts.push({ type: "source_unavailable", severity: "danger", sourceId: source.id, toolIds: source.toolIds, title: "Không truy cập được nguồn pháp lý", detail: source.label + " không kiểm tra được hôm nay. Không thể kết luận không có thay đổi.", url: source.url });
      if (previous) state.sources[source.id] = { ...previous, lastErrorAt: runAt };
    }
  }

  for (const query of watchlist.queries || []) {
    try {
      const url = "https://www.bing.com/search?format=rss&q=" + encodeURIComponent(query.query);
      const result = await fetchText(url);
      const hits = parseRss(result.body).filter(item => isOfficialUrl(item.url, watchlist.officialDomains));
      const previous = new Set(state.queries[query.id]?.seenUrls || []);
      const firstRun = !state.queries[query.id];
      const fresh = firstRun ? [] : hits.filter(item => !previous.has(item.url));
      for (const item of fresh) alerts.push({
        type: "new_official_result", severity: "warning", queryId: query.id,
        toolIds: query.toolIds, title: "Có kết quả pháp lý mới cần kiểm tra",
        detail: item.title + (item.pubDate ? " · " + item.pubDate : ""),
        url: item.url
      });
      for (const item of hits) searchResults.push({ queryId: query.id, queryLabel: query.label, toolIds: query.toolIds, ...item, isNew: fresh.some(x => x.url === item.url) });
      state.queries[query.id] = { checkedAt: runAt, seenUrls: [...new Set([...hits.map(x => x.url), ...(state.queries[query.id]?.seenUrls || [])])].slice(0, 250) };
      successCount++;
    } catch (error) {
      failureCount++;
      errors.push({ scope: "search", id: query.id, message: String(error.message || error) });
    }
  }

  const baseline = !state.lastRunAt;
  const unique = uniqueAlerts(alerts);
  const status = baseline ? "pending" : failureCount === 0 ? (unique.length ? "warning" : "ok") : successCount ? "partial" : "error";
  const latest = {
    schemaVersion: 1, runAt, timezone: "UTC (07:00 giờ Việt Nam theo lịch chạy)",
    status, baseline,
    summary: baseline
      ? "Đã tạo dữ liệu nền lần đầu. Từ lần chạy sau, hệ thống mới có thể so sánh thay đổi."
      : status === "ok" ? "Không phát hiện khác biệt trên các nguồn và kết quả tìm kiếm đã theo dõi trong lần chạy này. Đây không phải kết luận pháp lý rằng mọi công cụ đều tuân thủ."
      : status === "warning" ? "Có thay đổi hoặc kết quả mới từ nguồn chính thức cần người phụ trách mở văn bản gốc và đánh giá tác động."
      : status === "partial" ? "Một phần nguồn không kiểm tra được. Các kết quả có được chỉ phản ánh phần nguồn truy cập thành công; không được coi là trạng thái an toàn."
      : "Không thể hoàn tất kiểm tra. Cần kiểm tra lại nguồn và workflow.",
    counts: { monitoredSources: sources.length, successfulChecks: successCount, failedChecks: failureCount, alerts: unique.length, newSearchResults: searchResults.filter(x=>x.isNew).length },
    alerts: unique, sources, searchResults: searchResults.slice(0, 100), errors
  };
  state.lastRunAt = runAt;
  state.lastStatus = status;
  writeJson(STATE_PATH, state);
  writeJson(LATEST_PATH, latest);
  console.log(JSON.stringify({ status, baseline, counts: latest.counts, errors }, null, 2));

}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  run().catch(error => { console.error(error); process.exitCode = 1; });
}
