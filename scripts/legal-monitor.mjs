import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";

const ROOT=process.cwd(), DIR=path.join(ROOT,"legal-monitor");
const WATCH=path.join(DIR,"watchlist.json"), STATE=path.join(DIR,"state.json");
const LATEST=path.join(DIR,"latest.json"), HISTORY=path.join(DIR,"history.json");
const TIMEOUT_MS=25000, HISTORY_LIMIT=90;

function decodeXml(s=""){return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").trim()}
function readRssTag(block,tag){
 const patterns={
  title:/<title[^>]*>([\s\S]*?)<\/title>/i,
  link:/<link[^>]*>([\s\S]*?)<\/link>/i,
  pubDate:/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i,
  description:/<description[^>]*>([\s\S]*?)<\/description>/i
 };
 const match=(patterns[tag]||/<$^>/).exec(block);
 return match?decodeXml(match[1]):"";
}
export function parseRss(xml){
 const out=[];
 const blocks=xml.match(/<item[^>]*>[\s\S]*?<\/item>/gi)||[];
 for(const block of blocks){
  const title=readRssTag(block,"title"),url=readRssTag(block,"link"),pubDate=readRssTag(block,"pubDate"),description=readRssTag(block,"description");
  if(title&&url)out.push({title,url,pubDate,description:description.slice(0,450)});
 }
 return out;
}
export function isOfficialUrl(value,domains){
 try{const u=new URL(value);const h=u.hostname.toLowerCase();return u.protocol==="https:"&&domains.some(d=>h===d||h.endsWith("."+d))}catch{return false}
}
function normalize(text){return text.replace(/<script\b[\s\S]*?<\/script>/gi," ").replace(/<style\b[\s\S]*?<\/style>/gi," ").replace(/<svg\b[\s\S]*?<\/svg>/gi," ").replace(/<!--[\s\S]*?-->/g," ").replace(/<[^>]+>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/&amp;/gi,"&").replace(/&lt;/gi,"<").replace(/&gt;/gi,">").replace(/\s+/g," ").trim()}
function hash(s){return crypto.createHash("sha256").update(s).digest("hex")}
function write(file,data){fs.writeFileSync(file,JSON.stringify(data,null,2)+"\n","utf8")}
async function fetchText(url){
 const r=await fetch(url,{headers:{"user-agent":"FinHub-Legal-Monitor/1.4.1","accept":"text/html,application/rss+xml,application/xml;q=0.9,*/*;q=0.8"},signal:AbortSignal.timeout(TIMEOUT_MS),redirect:"follow"});
 if(!r.ok)throw new Error("HTTP "+r.status);
 return {body:await r.text(),url:r.url||url,contentType:r.headers.get("content-type")||""};
}
function uniqueAlerts(list){const s=new Set();return list.filter(a=>{const k=[a.type,a.sourceId,a.queryId,a.url,a.title].join("|");if(s.has(k))return false;s.add(k);return true})}
async function run(){
 const watch=JSON.parse(fs.readFileSync(WATCH,"utf8")),state=JSON.parse(fs.readFileSync(STATE,"utf8"));
 state.sources||={};state.queries||={};
 const now=new Date(),runAt=now.toISOString(),alerts=[],sources=[],searchResults=[],errors=[];
 let success=0,failed=0;
 for(const src of watch.sources||[]){
  if(src.snapshot===false){sources.push({id:src.id,label:src.label,toolIds:src.toolIds,url:src.url,status:"discovery_only",checkedAt:runAt,note:"Không tải/hash nội dung trang này; chỉ có truy vấn phát hiện liên quan. Không tính là đã xác minh tình trạng hiệu lực."});continue}
  try{
   const r=await fetchText(src.url);
   if(!isOfficialUrl(r.url,watch.officialDomains))throw new Error("Redirect tới tên miền ngoài danh sách chính thức");
   const body=normalize(r.body);
   if(body.length<500)throw new Error("Nội dung nguồn quá ngắn/không đủ để so sánh");
   const digest=hash(body),prev=state.sources[src.id],changed=!!prev&&prev.hash!==digest;
   sources.push({id:src.id,label:src.label,toolIds:src.toolIds,url:r.url,status:changed?"content_changed":prev?"content_unchanged":"baseline_created",checkedAt:runAt,hash:digest});
   if(changed)alerts.push({type:"source_content_changed",severity:"warning",sourceId:src.id,toolIds:src.toolIds,title:"Nội dung trang nguồn đã thay đổi",detail:"Phát hiện khác biệt kỹ thuật so với lần trước. Đây có thể là thay đổi trình bày hoặc nội dung; cần mở văn bản gốc để xác minh hiệu lực và tác động.",url:r.url});
   state.sources[src.id]={hash:digest,checkedAt:runAt,url:r.url,label:src.label};success++;
  }catch(e){
   failed++;const message=String(e.message||e);
   sources.push({id:src.id,label:src.label,toolIds:src.toolIds,url:src.url,status:"unavailable",checkedAt:runAt,error:message});
   errors.push({scope:"source",id:src.id,message});
   alerts.push({type:"source_unavailable",severity:"danger",sourceId:src.id,toolIds:src.toolIds,title:"Không kiểm tra được nguồn pháp lý",detail:src.label+" không truy cập/đọc được trong lần chạy này. Không được hiểu là không có thay đổi.",url:src.url});
   if(state.sources[src.id])state.sources[src.id]={...state.sources[src.id],lastErrorAt:runAt};
  }
 }
 for(const q of watch.queries||[]){
  try{
   const url="https://www.bing.com/search?format=rss&q="+encodeURIComponent(q.query),r=await fetchText(url);
   const hits=parseRss(r.body).filter(x=>isOfficialUrl(x.url,watch.officialDomains));
   const prev=new Set(state.queries[q.id]?.seenUrls||[]),first=!state.queries[q.id];
   const fresh=first?[]:hits.filter(x=>!prev.has(x.url));
   for(const x of fresh)alerts.push({type:"new_official_search_result",severity:"warning",queryId:q.id,toolIds:q.toolIds,title:"Có kết quả mới từ tên miền chính thức",detail:x.title+(x.pubDate?" · "+x.pubDate:"")+" — kết quả tìm kiếm chỉ là tín hiệu, cần mở văn bản gốc.",url:x.url});
   for(const x of hits)searchResults.push({queryId:q.id,queryLabel:q.label,toolIds:q.toolIds,...x,isNew:fresh.some(y=>y.url===x.url)});
   state.queries[q.id]={checkedAt:runAt,seenUrls:[...new Set([...hits.map(x=>x.url),...(state.queries[q.id]?.seenUrls||[])])].slice(0,500)};
   success++;
  }catch(e){
   failed++;const message=String(e.message||e);errors.push({scope:"search",id:q.id,message});
   alerts.push({type:"search_unavailable",severity:"danger",queryId:q.id,toolIds:q.toolIds,title:"Không kiểm tra được truy vấn phát hiện",detail:q.label+" không có kết quả kiểm tra do lỗi nguồn tìm kiếm. Phạm vi giám sát hôm nay chưa đầy đủ."});
  }
 }
 const firstRun=!state.lastRunAt,unique=uniqueAlerts(alerts);
 const status=firstRun?"pending":failed===0?(unique.length?"warning":"ok"):success?"partial":"error";
 const latest={
  schemaVersion:2,runAt,timezone:"UTC (07:00 Asia/Ho_Chi_Minh theo lịch GitHub Actions)",
  status,baseline:firstRun,monitorMode:"public-web-discovery",
  confidence:"limited",
  summary:firstRun?"Đã tạo dữ liệu nền; chưa có đủ lịch sử để so sánh thay đổi.":status==="ok"?"Không phát hiện khác biệt trong các nguồn và truy vấn công khai đã kiểm tra. Đây không phải xác nhận đầy đủ về tình trạng hiệu lực hoặc tính tuân thủ.":status==="warning"?"Có thay đổi nội dung hoặc kết quả tìm kiếm mới cần xác minh văn bản gốc.":status==="partial"?"Chỉ kiểm tra được một phần. Có nguồn/truy vấn lỗi; không được coi là trạng thái an toàn.":"Không hoàn tất được lượt kiểm tra.",
  coverage:{sourcesConfigured:(watch.sources||[]).length,queriesConfigured:(watch.queries||[]).length,successfulChecks:success,failedChecks:failed,officialApiConnected:false,officialApiNote:"Chưa có thông tin cấp quyền/đầu mối NDXP hoặc API credentials để kết nối trực tiếp CSDLQGPL. Bing RSS chỉ là lớp phát hiện công khai dự phòng."},
  counts:{monitoredSources:sources.length,successfulChecks:success,failedChecks:failed,alerts:unique.length,newSearchResults:searchResults.filter(x=>x.isNew).length},
  alerts:unique,sources,searchResults:searchResults.slice(0,200),errors
 };
 state.lastRunAt=runAt;state.lastStatus=status;
 write(STATE,state);write(LATEST,latest);
 let history=[];try{history=JSON.parse(fs.readFileSync(HISTORY,"utf8"))}catch{}
 history.push({runAt,status,counts:latest.counts,coverage:latest.coverage,alerts:unique});
 write(HISTORY,history.slice(-HISTORY_LIMIT));
 console.log(JSON.stringify({status,runAt,coverage:latest.coverage,counts:latest.counts,errors},null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)run().catch(e=>{console.error(e);process.exitCode=1});
