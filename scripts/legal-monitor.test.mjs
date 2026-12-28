import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseRss, isOfficialUrl } from "./legal-monitor.mjs";

test("parses RSS items and decodes XML entities", () => {
 const xml='<?xml version="1.0"?><rss><channel><item><title>Thông tư 89 &amp; hướng dẫn</title><link>https://vbpl.vn/item/1</link><pubDate>Sun, 27 Dec 2026 00:00:00 GMT</pubDate><description><![CDATA[Thông tin &amp; cập nhật]]></description></item></channel></rss>';
 const items=parseRss(xml);
 assert.equal(items.length,1);
 assert.equal(items[0].title,"Thông tư 89 & hướng dẫn");
 assert.equal(items[0].url,"https://vbpl.vn/item/1");
 assert.equal(items[0].pubDate,"Sun, 27 Dec 2026 00:00:00 GMT");
});

test("accepts only HTTPS official domains and rejects lookalikes",()=>{
 const domains=["vbpl.vn","mof.gov.vn"];
 assert.equal(isOfficialUrl("https://vbpl.vn/van-ban/1",domains),true);
 assert.equal(isOfficialUrl("https://sub.mof.gov.vn/a",domains),true);
 assert.equal(isOfficialUrl("https://vbpl.vn.example.com/a",domains),false);
 assert.equal(isOfficialUrl("http://vbpl.vn/a",domains),false);
 assert.equal(isOfficialUrl("javascript:alert(1)",domains),false);
});

test("all catalog tools are represented in legal coverage inventory",()=>{
 const tools=JSON.parse(fs.readFileSync("tools.json","utf8"));
 const coverage=JSON.parse(fs.readFileSync("legal-monitor/coverage.json","utf8"));
 const reviewRequired=tools.filter(x=>x.legalReviewRequired===true);
 assert.ok(reviewRequired.length>0);
 assert.equal(coverage.tools.length,reviewRequired.length);
 assert.deepEqual(new Set(coverage.tools.map(x=>x.id)),new Set(reviewRequired.map(x=>x.id)));
 assert.ok(coverage.tools.every(x=>x.reviewRequired===true&&["confirmed","potential","unreviewed"].includes(x.level)));
});
