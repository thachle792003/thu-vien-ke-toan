(function(){
'use strict';
if(window.__finhubAccessLoaded)return;window.__finhubAccessLoaded=true;
var API_KEY='finhub_access_api_v1',CODE_KEY='finhub_access_code_v1',NAME_KEY='finhub_access_name_v1',ROLE_KEY='finhub_access_role_v1';
var SESSION=/\/session\.html$/i.test(location.pathname),AUTH_CLASS='fh-authenticated';
document.documentElement.classList.add('fh-auth-pending');
var css='html.fh-auth-pending #app,html.fh-auth-pending body{visibility:hidden!important}html.fh-auth-pending .fh-access-overlay{visibility:visible!important}html.fh-authenticated #app,html.fh-authenticated body{visibility:visible!important}.fh-access-overlay{position:fixed;inset:0;z-index:10000;display:grid;place-items:center;padding:16px;background:rgba(15,23,42,.58);font:14px/1.45 -apple-system,BlinkMacSystemFont,Segoe UI,Arial,sans-serif;color:#1f2937;visibility:visible}.fh-access-box{width:min(440px,100%);max-height:90vh;overflow:auto;background:#fff;border:1px solid #e5e7eb;border-radius:14px;padding:22px;box-shadow:0 18px 60px #0003}.fh-access-box h2{font-size:18px;margin:0 0 6px}.fh-access-box p{color:#64748b;font-size:13px;margin:0 0 16px}.fh-access-box label{display:block;font-size:12px;font-weight:650;margin:12px 0 5px}.fh-access-box input,.fh-access-box select{width:100%;min-height:39px;border:1px solid #cbd5e1;border-radius:7px;padding:8px 10px;font:inherit;color:#1f2937;background:#fff}.fh-access-actions{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:16px}.fh-access-actions button,.fh-access-btn{border:1px solid #cbd5e1;border-radius:7px;padding:8px 12px;background:#f8fafc;color:#1f2937;font:inherit;font-size:13px;cursor:pointer}.fh-access-actions .primary{background:#0969da;border-color:#0969da;color:#fff}.fh-access-error{min-height:18px;color:#b42318;font-size:12px;margin-top:10px}.fh-access-note{font-size:11px;color:#64748b;margin-top:10px}.fh-access-overlay.admin{place-items:center}.fh-admin-box{width:min(980px,100%);max-height:92vh;overflow:auto}.fh-admin-head{display:flex;justify-content:space-between;align-items:center;gap:12px}.fh-admin-table-wrap{overflow:auto;border:1px solid #e2e8f0;border-radius:8px;margin-top:10px}.fh-admin-table{border-collapse:collapse;width:100%;font-size:12px;white-space:nowrap}.fh-admin-table th,.fh-admin-table td{padding:8px 9px;border-bottom:1px solid #e2e8f0;text-align:left}.fh-admin-table th{background:#f8fafc;position:sticky;top:0}.fh-admin-table button{font:inherit;border:1px solid #cbd5e1;border-radius:5px;padding:4px 7px;background:#fff;cursor:pointer}.fh-admin-section{margin-top:18px}.fh-admin-section h3{font-size:14px;margin:0}.fh-admin-add{display:grid;grid-template-columns:1fr 150px auto;gap:8px;align-items:end;margin-top:10px}.fh-admin-add label{margin:0}.fh-admin-add button{height:39px}@media(max-width:600px){.fh-access-box{padding:18px}.fh-admin-add{grid-template-columns:1fr}.fh-admin-add button{width:100%}}';
function addStyle(){var s=document.createElement('style');s.textContent=css;document.head.appendChild(s)}
function get(k){try{return localStorage.getItem(k)||''}catch(_){return''}}
function set(k,v){try{localStorage.setItem(k,v)}catch(_){}}
function del(k){try{localStorage.removeItem(k)}catch(_){}}
function clearCode(){[CODE_KEY,NAME_KEY,ROLE_KEY].forEach(del);window.FinHubAccessUser=null}
function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function endpointValid(u){try{var x=new URL(u);return x.protocol==='https:'&&x.hostname==='script.google.com'&&/^\/macros\/s\/[^/]+\/exec\/?$/.test(x.pathname)}catch(_){return false}}
function request(url,data){return fetch(url,{method:'POST',redirect:'follow',cache:'no-store',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(data)}).then(function(r){if(!r.ok)throw new Error('Máy chủ trả HTTP '+r.status);return r.text()}).then(function(t){var d;try{d=JSON.parse(t)}catch(_){throw new Error('Phản hồi Apps Script không phải JSON hợp lệ. Hãy kiểm tra URL /exec và quyền triển khai.')};if(!d||typeof d!=='object')throw new Error('Phản hồi máy chủ không hợp lệ.');return d})}
function overlay(title,subtitle,body,klass){var ov=document.createElement('div');ov.className='fh-access-overlay '+(klass||'');var box=document.createElement('div');box.className='fh-access-box '+(klass==='admin'?'fh-admin-box':'');box.innerHTML='<h2>'+esc(title)+'</h2><p>'+esc(subtitle)+'</p>'+body;ov.appendChild(box);document.body.appendChild(ov);return{overlay:ov,box:box,close:function(){ov.remove()}}}
function reveal(user){document.documentElement.classList.remove('fh-auth-pending');document.documentElement.classList.add(AUTH_CLASS);window.FinHubAccessUser=user;document.dispatchEvent(new CustomEvent('finhub:authenticated',{detail:user}));if(!SESSION)setupAccountUI(user)}
function setupAccountUI(user){
 var wrap=document.querySelector('.avatar-wrap');if(!wrap)return;
 var old=document.getElementById('fhAccessAdminBtn');if(old)old.remove();
 wrap.style.display='flex';wrap.style.alignItems='center';wrap.style.gap='6px';
 if(user.role==='Quản trị'){
  var b=document.createElement('button');b.id='fhAccessAdminBtn';b.type='button';b.className='fh-access-btn';b.textContent='Quản trị';b.title='Quản trị người truy cập';b.style.padding='6px 8px';b.addEventListener('click',openAdmin);wrap.insertBefore(b,wrap.firstChild);
 }
 var menu=document.getElementById('avatarMenu');
 if(user.role!=='Khách'&&menu&&!menu.querySelector('[data-fh-logout]')){var out=document.createElement('button');out.className='menu-item';out.type='button';out.setAttribute('data-fh-logout','1');out.textContent='⇥ Đăng xuất';out.addEventListener('click',logout);menu.appendChild(out)}
}
function logout(){var url=get(API_KEY);clearCode();if(SESSION){location.replace('./index.html');return}location.reload()}
function showLogin(error){
 var url=get(API_KEY),needUrl=!endpointValid(url);
 var body=(needUrl?'<label for="fhApi">URL Google Apps Script Web App</label><input id="fhApi" type="url" placeholder="https://script.google.com/macros/s/.../exec" autocomplete="url">':'')+
 '<label for="fhCode">Mã truy cập cá nhân</label><input id="fhCode" type="password" autocomplete="off" placeholder="Nhập mã truy cập" autofocus>'+
 '<div class="fh-access-error" id="fhLoginError">'+esc(error||'')+'</div><div class="fh-access-actions"><button class="primary" id="fhLoginBtn" type="button">Xác thực và vào FinHub</button></div><div class="fh-access-note">Mã truy cập được kiểm tra trên máy chủ. Nếu chưa có mã, hãy liên hệ quản trị viên.</div>';
 var dlg=overlay('Đăng nhập FinHub','Vui lòng nhập thông tin truy cập để tiếp tục.',body);
 var btn=dlg.box.querySelector('#fhLoginBtn');
 btn.addEventListener('click',function(){
  var api=needUrl?dlg.box.querySelector('#fhApi').value.trim():url,code=dlg.box.querySelector('#fhCode').value.trim(),err=dlg.box.querySelector('#fhLoginError');
  if(!endpointValid(api)){err.textContent='URL không hợp lệ. Dùng URL Web App của Google Apps Script kết thúc bằng /exec.';return}
  set(API_KEY,api);
  if(!code){err.textContent='Vui lòng nhập mã truy cập.';return}
  btn.disabled=true;btn.textContent='Đang xác thực…';err.textContent='';
  request(api,{action:'login',code:code}).then(function(d){
   if(!d.ok||!d.allowed)throw new Error(d.message||'Mã truy cập không hợp lệ hoặc đã bị chặn.');
   set(API_KEY,api);set(CODE_KEY,code);set(NAME_KEY,d.user.name||'');set(ROLE_KEY,d.user.role||'Người dùng');dlg.close();reveal(d.user);
  }).catch(function(e){err.textContent=e.message||'Không thể xác thực.';btn.disabled=false;btn.textContent='Xác thực và vào FinHub'});
 });
 dlg.box.querySelector('#fhCode').addEventListener('keydown',function(e){if(e.key==='Enter')btn.click()});
}
function showBusy(){var d=overlay('Đang kiểm tra quyền truy cập','FinHub đang xác minh mã truy cập với máy chủ.','<div style="font-size:13px;color:#64748b">Vui lòng chờ trong giây lát…</div>');return d}
function apiAndCode(){return{api:get(API_KEY),code:get(CODE_KEY)}}
function guestUser(){return{code:'',name:'Khách',role:'Khách',status:'Chưa bật quản lý truy cập'}}
function loadSessionManager(){var s=document.createElement('script');s.src='./session-manager.js';s.async=false;document.body.appendChild(s)}
function bootIndex(){
 var saved=apiAndCode();if(!endpointValid(saved.api)){clearCode();reveal(guestUser());return}if(!saved.code){showLogin('');return}
 var busy=showBusy();
 request(saved.api,{action:'login',code:saved.code}).then(function(d){if(!d.ok||!d.allowed)throw new Error(d.message||'Mã truy cập đã bị từ chối.');set(NAME_KEY,d.user.name||'');set(ROLE_KEY,d.user.role||'Người dùng');busy.close();reveal(d.user)}).catch(function(e){busy.close();clearCode();showLogin(e.message||'Không xác thực được.');});
}
function bootSession(){
 var c=apiAndCode();if(!endpointValid(c.api)){clearCode();reveal(guestUser());loadSessionManager();return}if(!c.code){location.replace('./index.html');return}
 var toolId=new URLSearchParams(location.search).get('id')||'';
 fetch('./tools.json?access='+Date.now(),{cache:'no-store'}).then(function(r){return r.ok?r.json():[]}).catch(function(){return[]}).then(function(list){
  var tool=Array.isArray(list)?list.find(function(t){return t.id===toolId}):null;
  var toolName=tool?(tool.displayName||tool.name||tool.id):toolId;
  return request(c.api,{action:'tool_open',code:c.code,toolId:toolId,toolName:toolName});
 }).then(function(d){
  if(!d.ok||!d.allowed)throw new Error(d.message||'Tài khoản không còn quyền truy cập.');
  reveal(d.user);loadSessionManager();
 }).catch(function(){clearCode();location.replace('./index.html?access=required')});
}
function openAdmin(){
 var api=get(API_KEY),code=get(CODE_KEY);
 var dlg=overlay('Quản trị truy cập','Danh sách tài khoản và 20 lượt truy cập gần nhất.','<div id="fhAdminContent">Đang tải dữ liệu…</div><div class="fh-access-actions"><button type="button" id="fhAdminLogout">Đăng xuất</button><button type="button" id="fhAdminRefresh">Làm mới</button><button type="button" id="fhAdminClose">Đóng</button></div>','admin');
 dlg.box.querySelector('#fhAdminClose').onclick=dlg.close;
 dlg.box.querySelector('#fhAdminLogout').onclick=function(){dlg.close();logout()};
 function load(createdCode){
  var c=dlg.box.querySelector('#fhAdminContent');c.textContent='Đang tải dữ liệu…';
  request(api,{action:'admin_list',code:code}).then(function(d){
   if(!d.ok)throw new Error(d.message||'Không tải được danh sách.');
   var users=d.users||[],logs=d.logs||[];
   c.innerHTML=(createdCode?'<div class="fh-access-note" style="padding:10px;border:1px solid #b7dfc5;border-radius:7px;background:#f0fff4;color:#14532d">Mã truy cập mới: <strong>'+esc(createdCode)+'</strong> — hãy sao chép và gửi riêng cho người dùng.</div>':'')+'<div class="fh-admin-section"><h3>Người truy cập ('+users.length+')</h3><div class="fh-admin-add"><label>Họ tên<input id="fhNewName" placeholder="Tên người dùng"></label><label>Vai trò<select id="fhNewRole"><option>Người dùng</option><option>Quản trị</option></select></label><button type="button" id="fhAddUser">Thêm mã mới</button></div><div class="fh-access-error" id="fhAdminError"></div><div id="fhNewCode" class="fh-access-note"></div><div class="fh-admin-table-wrap"><table class="fh-admin-table"><thead><tr><th>Họ tên</th><th>Mã truy cập</th><th>Vai trò</th><th>Trạng thái</th><th>Lần truy cập cuối</th><th>Số lần</th><th>Thao tác</th></tr></thead><tbody>'+users.map(function(u){return'<tr><td>'+esc(u.name)+'</td><td><code>'+esc(u.code)+'</code></td><td>'+esc(u.role)+'</td><td>'+esc(u.status)+'</td><td>'+esc(u.lastAccess||'—')+'</td><td>'+esc(u.count||0)+'</td><td><button type="button" data-toggle="'+esc(u.code)+'" data-status="'+esc(u.status)+'">'+(u.status==='Hoạt động'?'Chặn':'Mở khóa')+'</button> <button type="button" data-delete="'+esc(u.code)+'">Xóa</button></td></tr>'}).join('')+'</tbody></table></div></div><div class="fh-admin-section"><h3>Nhật ký truy cập gần nhất</h3><div class="fh-admin-table-wrap"><table class="fh-admin-table"><thead><tr><th>Thời gian</th><th>Mã truy cập</th><th>Họ tên</th><th>Hành động / Công cụ</th><th>Trạng thái</th></tr></thead><tbody>'+logs.map(function(l){return'<tr><td>'+esc(l.time)+'</td><td>'+esc(l.code)+'</td><td>'+esc(l.name)+'</td><td>'+esc(l.action)+'</td><td>'+esc(l.status)+'</td></tr>'}).join('')+'</tbody></table></div></div>';
   c.querySelector('#fhAddUser').onclick=function(){var name=c.querySelector('#fhNewName').value.trim(),role=c.querySelector('#fhNewRole').value,err=c.querySelector('#fhAdminError');if(!name){err.textContent='Nhập họ tên người dùng.';return}request(api,{action:'admin_add',code:code,name:name,role:role}).then(function(x){if(!x.ok)throw new Error(x.message||'Không thêm được.');load(x.accessCode)}).catch(function(e){err.textContent=e.message})};
   c.querySelectorAll('[data-toggle]').forEach(function(b){b.onclick=function(){var status=b.dataset.status==='Hoạt động'?'Đã chặn':'Hoạt động';request(api,{action:'admin_toggle',code:code,targetCode:b.dataset.toggle,status:status}).then(function(x){if(!x.ok)throw new Error(x.message||'Không cập nhật được.');load()}).catch(function(e){c.querySelector('#fhAdminError').textContent=e.message})}});
   c.querySelectorAll('[data-delete]').forEach(function(b){b.onclick=function(){if(!confirm('Xóa mã truy cập này? Nhật ký cũ sẽ được giữ lại.'))return;request(api,{action:'admin_delete',code:code,targetCode:b.dataset.delete}).then(function(x){if(!x.ok)throw new Error(x.message||'Không xóa được.');load()}).catch(function(e){c.querySelector('#fhAdminError').textContent=e.message})}});
  }).catch(function(e){c.textContent=e.message||'Lỗi tải danh sách';});
 }
 dlg.box.querySelector('#fhAdminRefresh').onclick=load;load();
}
window.FinHubAccess={logout:logout,request:request,getUser:function(){return window.FinHubAccessUser||null}};
addStyle();
function start(){if(SESSION)bootSession();else bootIndex()}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();