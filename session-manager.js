(() => {
'use strict';
// Open each selected tool as a true standalone page in its own browser tab.
// The FinHub catalog remains open in the original tab; no iframe or shared
// single-session channel is used, so multiple tools can remain open at once.
async function openStandaloneTool(){
 const id=new URLSearchParams(location.search).get('id');
 if(!id) throw new Error('Thiếu mã công cụ trong đường dẫn.');
 const response=await fetch('./tools.json?session='+Date.now(),{cache:'no-store'});
 if(!response.ok) throw new Error('Không tải được danh sách công cụ FinHub.');
 const list=await response.json();
 const tool=list.find(item=>item.id===id);
 if(!tool||!tool.path) throw new Error('Không tìm thấy công cụ trong tools.json.');
 const target=new URL(tool.path,location.href);
 if(target.origin!==location.origin) throw new Error('Đường dẫn công cụ không hợp lệ.');
 location.replace(target.href);
}
openStandaloneTool().catch(error=>{
 const status=document.getElementById('status');
 if(status){status.hidden=false;status.textContent=error.message||'Không thể mở công cụ.';status.className='error'}
});
})();