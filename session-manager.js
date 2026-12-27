(() => {
'use strict';
const SESSION_DATA = {
  "smart-audit": {
    localStorageKeys: ["smartaudit_user_prefs","sa13_templates","sa13_ap","sa13_tax_profile","sa13_dark","SmartAudit_BCTC_TT99_Mapping_v2","sa-sidebar-collapsed","sa-nav-labels"],
    indexedDB: ["smartaudit","SmartAuditTemplateLibrary","SmartAudit_ExtModules_v1"]
  },
  "tncn-tax-return": { indexedDB: ["tncn05"] },
  "pin-financial-intelligence": {
    localStorageKeys: ["pin_mapping_profiles","pin_custom_kb"],
    localStoragePrefixes: ["pin_materiality_","pin_tb_map_","pin_thresholds_"]
  },
  "fo-cash-flow-forecast": { localStoragePrefixes: ["cff2."] },
  "one-for-all-v2": {
    localStorageKeys: ["dc2-templates","dc2-hd-hide2","dc2-theme"],
    indexedDB: ["doi-chieu-v2"]
  },
  "tax-return-summary": {
    localStorageKeys: ["tool_tong_hop_tk_v1"],
    indexedDB: ["tool_tong_hop_tk_xml"]
  },
  "hotel-cost-sales": { localStorageKeys: ["hotelCostSalesMappingV5","hotelCostSalesMappingV4"] }
};
const frame = document.getElementById('toolFrame');
const statusBox = document.getElementById('status');
const titleBox = document.getElementById('toolName');
const endButton = document.getElementById('endSession');
let activeSpec = null;
let ending = false;

function setStatus(message, isError=false) {
  statusBox.hidden = false;
  statusBox.textContent = message;
  statusBox.className = isError ? 'error' : '';
}
function removeKeys(store, exact=[], prefixes=[]) {
  if (!store) return;
  exact.forEach(key => { try { store.removeItem(key); } catch (_) {} });
  if (!prefixes.length) return;
  const remove=[];
  for (let i=0;i<store.length;i++) {
    const key=store.key(i);
    if (key && prefixes.some(prefix => key.startsWith(prefix))) remove.push(key);
  }
  remove.forEach(key => { try { store.removeItem(key); } catch (_) {} });
}
function deleteDatabases(names=[]) {
  if (!names.length || !window.indexedDB) return Promise.resolve();
  return Promise.all(names.map(name => new Promise((resolve,reject) => {
    let settled=false;
    const request=window.indexedDB.deleteDatabase(name);
    request.onsuccess=()=>{if(!settled){settled=true;resolve();}};
    request.onerror=()=>{if(!settled){settled=true;reject(new Error('Không thể xóa dữ liệu IndexedDB: '+name));}};
    request.onblocked=()=>{if(!settled){settled=true;reject(new Error('Cơ sở dữ liệu "'+name+'" đang được mở ở tab khác. Hãy đóng các tab công cụ FinHub đang chạy rồi mở lại.'));}};
  })));
}
async function clearToolData(spec) {
  if (!spec) return;
  removeKeys(window.localStorage,spec.localStorageKeys,spec.localStoragePrefixes);
  removeKeys(window.sessionStorage,spec.sessionStorageKeys,spec.sessionStoragePrefixes);
  await deleteDatabases(spec.indexedDB || []);
}
async function loadSession() {
  const id = new URLSearchParams(location.search).get('id');
  if (!id) throw new Error('Thiếu mã công cụ trong đường dẫn.');
  const response = await fetch('./tools.json?session='+Date.now(),{cache:'no-store'});
  if (!response.ok) throw new Error('Không tải được danh sách công cụ FinHub.');
  const tools = await response.json();
  const tool = tools.find(item => item.id === id);
  if (!tool || !tool.path) throw new Error('Không tìm thấy công cụ trong tools.json.');
  activeSpec = SESSION_DATA[id] || {};
  titleBox.textContent = tool.name || 'Công cụ FinHub';
  frame.title = tool.name || 'Công cụ FinHub';
  setStatus('Đang xóa dữ liệu còn sót của phiên trước…');
  await clearToolData(activeSpec);
  frame.addEventListener('load',()=>{statusBox.hidden=true;},{once:true});
  frame.src = tool.path;
}
async function finishSession() {
  if (ending) return;
  ending = true;
  endButton.disabled = true;
  setStatus('Đang kết thúc phiên và dọn dữ liệu tạm thời…');
  frame.src = 'about:blank';
  await new Promise(resolve=>setTimeout(resolve,250));
  try {
    await clearToolData(activeSpec);
    setStatus('Đã kết thúc phiên. Đang quay về FinHub…');
    setTimeout(()=>location.replace('./index.html'),350);
  } catch (error) {
    ending = false;
    endButton.disabled = false;
    setStatus(error.message || 'Không thể dọn dữ liệu phiên.',true);
  }
}
endButton.addEventListener('click',finishSession);
window.addEventListener('pagehide',()=>{
  try { frame.src='about:blank'; } catch (_) {}
  try {
    if (activeSpec) {
      removeKeys(window.localStorage,activeSpec.localStorageKeys,activeSpec.localStoragePrefixes);
      removeKeys(window.sessionStorage,activeSpec.sessionStorageKeys,activeSpec.sessionStoragePrefixes);
      (activeSpec.indexedDB||[]).forEach(name=>{try{window.indexedDB.deleteDatabase(name);}catch(_){}});
    }
  } catch (_) {}
});
loadSession().catch(error=>setStatus(error.message || 'Không thể mở công cụ.',true));
})();