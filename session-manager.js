(() => {
'use strict';
const navigationEntry=performance.getEntriesByType('navigation')[0];
if(navigationEntry?.type==='reload'){location.replace('./index.html');return;}
const frame=document.getElementById('toolFrame'),statusBox=document.getElementById('status'),titleBox=document.getElementById('toolName');
let ending=false,channel=null,sessionToken=(window.crypto&&crypto.randomUUID)?crypto.randomUUID():String(Date.now())+'-'+Math.random().toString(36).slice(2);
function setStatus(message,isError=false){statusBox.hidden=false;statusBox.textContent=message;statusBox.className=isError?'error':''}
function announceSession(){
 if(!('BroadcastChannel'in window))return;
 channel=new BroadcastChannel('finhub-tool-session');
 channel.onmessage=e=>{const m=e.data||{};if(m.type==='new-session'&&m.token!==sessionToken)endBecauseAnotherSession()};
 channel.postMessage({type:'new-session',id:new URLSearchParams(location.search).get('id'),token:sessionToken});
}
async function endBecauseAnotherSession(){
 if(ending)return;
 ending=true;
 setStatus('Một công cụ khác vừa được mở. Đang kết thúc phiên hiển thị cũ…');
 try{
  frame.src='about:blank';
  await new Promise(resolve=>{let done=false;const finish=()=>{if(done)return;done=true;resolve()};frame.addEventListener('load',finish,{once:true});setTimeout(finish,500)});
  // Closing a session must never delete localStorage or IndexedDB: those stores contain user work.
  location.replace('./index.html');
 }catch(e){setStatus(e.message||'Không thể kết thúc phiên cũ.',true)}
}
async function loadSession(){
 const id=new URLSearchParams(location.search).get('id');
 if(!id)throw new Error('Thiếu mã công cụ trong đường dẫn.');
 const response=await fetch('./tools.json?session='+Date.now(),{cache:'no-store'});
 if(!response.ok)throw new Error('Không tải được danh sách công cụ FinHub.');
 const tools=await response.json(),tool=tools.find(x=>x.id===id);
 if(!tool||!tool.path)throw new Error('Không tìm thấy công cụ trong tools.json.');
 titleBox.textContent=tool.name||'Công cụ FinHub';
 frame.title=tool.name||'Công cụ FinHub';
 announceSession();
 setStatus('Đang mở công cụ…');
 frame.addEventListener('load',()=>{statusBox.hidden=true},{once:true});
 frame.src=tool.path;
}
window.addEventListener('pagehide',()=>{
 try{frame.src='about:blank'}catch(_){}
 try{if(channel)channel.close()}catch(_){}
});
loadSession().catch(e=>setStatus(e.message||'Không thể mở công cụ.',true));
})();