(() => {
'use strict';
const SESSION_DATA = {
  "smart-query": { indexedDB:["smart_query_v1_db"] },
  "smart-audit": { localStorageKeys:["smartaudit_user_prefs","sa13_templates","sa13_ap","sa13_tax_profile","sa13_dark","SmartAudit_BCTC_TT99_Mapping_v2","sa-sidebar-collapsed","sa-nav-labels"], indexedDB:["smartaudit","SmartAuditTemplateLibrary","SmartAudit_ExtModules_v1"] },
  "tncn-tax-return": { indexedDB:["tncn05"] },
  "pin-financial-intelligence": { localStorageKeys:["pin_mapping_profiles","pin_custom_kb"], localStoragePrefixes:["pin_materiality_","pin_tb_map_","pin_thresholds_"] },
  "fo-cash-flow-forecast": { localStoragePrefixes:["cff2."] },
  "one-for-all-v2": { localStorageKeys:["dc2-templates","dc2-hd-hide2","dc2-theme"], indexedDB:["doi-chieu-v2"] },
  "tax-return-summary": { localStorageKeys:["tool_tong_hop_tk_v1"], indexedDB:["tool_tong_hop_tk_xml"] },
  "hotel-cost-sales": { localStorageKeys:["hotelCostSalesMappingV5","hotelCostSalesMappingV4"] },
  // Preserve legacy workspace data so the upgraded contract tool can migrate it into the first company.
  "theo-doi-chung-tu": { localStorageKeys:["finhub_custom_sheet_id_v1","finhub_gas_secret_token_v1","finhub_last_sync_info_v1","finhub_gas_webhook_url_v1"] }
};
const frame=document.getElementById('toolFrame'),statusBox=document.getElementById('status'),titleBox=document.getElementById('toolName');
let activeSpec=null,ending=false,channel=null,sessionToken=(window.crypto&&crypto.randomUUID)?crypto.randomUUID():String(Date.now())+'-'+Math.random().toString(36).slice(2);
function setStatus(message,isError=false){statusBox.hidden=false;statusBox.textContent=message;statusBox.className=isError?'error':''}
function removeKeys(store,exact=[],prefixes=[]){if(!store)return;exact.forEach(k=>{try{store.removeItem(k)}catch(_){}});if(prefixes.length){const found=[];for(let i=0;i<store.length;i++){const k=store.key(i);if(k&&prefixes.some(p=>k.startsWith(p)))found.push(k)}found.forEach(k=>{try{store.removeItem(k)}catch(_){}})}}
function allDatabaseNames(){return [...new Set(Object.values(SESSION_DATA).flatMap(s=>s.indexedDB||[]))]}
function deleteDatabases(names){if(!names.length||!window.indexedDB)return Promise.resolve();return Promise.all(names.map(name=>new Promise((resolve,reject)=>{let done=false,timer;const finish=(err)=>{if(done)return;done=true;clearTimeout(timer);err?reject(err):resolve()};try{const req=indexedDB.deleteDatabase(name);req.onsuccess=()=>finish();req.onerror=()=>finish(new Error('Không thể dọn cơ sở dữ liệu tạm: '+name));req.onblocked=()=>{setStatus('Đang chờ đóng kết nối dữ liệu cũ: '+name+'…');timer=setTimeout(()=>finish(new Error('Cơ sở dữ liệu "'+name+'" vẫn đang được một tab khác sử dụng. Hãy đóng tab công cụ cũ rồi tải lại FinHub.')),10000)}}catch(e){finish(e)}})))}
async function clearSpec(spec){if(!spec)return;removeKeys(localStorage,spec.localStorageKeys,spec.localStoragePrefixes);removeKeys(sessionStorage,spec.sessionStorageKeys,spec.sessionStoragePrefixes);await deleteDatabases(spec.indexedDB||[])}
async function clearAllToolData(){Object.values(SESSION_DATA).forEach(s=>{removeKeys(localStorage,s.localStorageKeys,s.localStoragePrefixes);removeKeys(sessionStorage,s.sessionStorageKeys,s.sessionStoragePrefixes)});await deleteDatabases(allDatabaseNames())}
function announceSession(){if(!('BroadcastChannel'in window))return;channel=new BroadcastChannel('finhub-tool-session');channel.onmessage=e=>{const m=e.data||{};if(m.type==='new-session'&&m.token!==sessionToken)endBecauseAnotherSession()};channel.postMessage({type:'new-session',id:new URLSearchParams(location.search).get('id'),token:sessionToken})}
async function endBecauseAnotherSession(){if(ending)return;ending=true;setStatus('Một công cụ khác vừa được mở. Đang tự kết thúc phiên cũ…');try{frame.src='about:blank';await new Promise(resolve=>{let done=false;const finish=()=>{if(done)return;done=true;resolve()};frame.addEventListener('load',finish,{once:true});setTimeout(finish,500)});await clearSpec(activeSpec);location.replace('./index.html')}catch(e){setStatus(e.message||'Không thể dọn phiên cũ.',true)}}
async function loadSession(){const id=new URLSearchParams(location.search).get('id');if(!id)throw new Error('Thiếu mã công cụ trong đường dẫn.');const response=await fetch('./tools.json?session='+Date.now(),{cache:'no-store'});if(!response.ok)throw new Error('Không tải được danh sách công cụ FinHub.');const tools=await response.json(),tool=tools.find(x=>x.id===id);if(!tool||!tool.path)throw new Error('Không tìm thấy công cụ trong tools.json.');activeSpec=SESSION_DATA[id]||{};titleBox.textContent=tool.name||'Công cụ FinHub';frame.title=tool.name||'Công cụ FinHub';announceSession();setStatus('Đang dọn dữ liệu còn lại từ các phiên trước…');await clearAllToolData();frame.addEventListener('load',()=>{statusBox.hidden=true},{once:true});frame.src=tool.path}
window.addEventListener('pagehide',()=>{try{frame.src='about:blank'}catch(_){}try{if(activeSpec){removeKeys(localStorage,activeSpec.localStorageKeys,activeSpec.localStoragePrefixes);removeKeys(sessionStorage,activeSpec.sessionStorageKeys,activeSpec.sessionStoragePrefixes);(activeSpec.indexedDB||[]).forEach(n=>{try{indexedDB.deleteDatabase(n)}catch(_){}})}}catch(_){}try{if(channel)channel.close()}catch(_){}});
loadSession().catch(e=>setStatus(e.message||'Không thể mở công cụ.',true));
})();