(function(){
'use strict';
const $=id=>document.getElementById(id),CONFIG_KEY='finhub_github_import_config_v1',TOKEN_KEY='finhub_github_pat_v1';
const EXT=new Set(['.html','.htm','.css','.js','.ts','.jsx','.tsx','.json','.md','.txt','.csv','.xml','.svg']);
let selected=[],busy=false,previewFolder='';
function config(){try{return JSON.parse(localStorage.getItem(CONFIG_KEY))||{}}catch{return {}}}
function token(){return $('ghToken').value.trim()||localStorage.getItem(TOKEN_KEY)||sessionStorage.getItem(TOKEN_KEY)||''}
function persist(){const p=$('ghRepo').value.trim().split('/'),dest=$('ghDestination').value.trim().replace(/^\/+|\/+$/g,'');if(p.length!==2||p.some(x=>!x||!/^[A-Za-z0-9_.-]+$/.test(x)))throw Error('Owner / Repository cần đúng định dạng owner/repository.');if(!$('ghBaseBranch').value.trim()||!dest||dest.split('/').some(x=>!x||x==='.'||x==='..'))throw Error('Base Branch hoặc Thư mục đích không hợp lệ.');const c={owner:p[0],repo:p[1],baseBranch:$('ghBaseBranch').value.trim(),destination:dest,mode:$('ghMode').value,autoPr:$('ghAutoPr').checked,token:token()};localStorage.setItem(CONFIG_KEY,JSON.stringify({repo:p[0]+'/'+p[1],baseBranch:c.baseBranch,destination:dest+'/',mode:c.mode,autoPr:c.autoPr}));if($('ghToken').value.trim()){if($('ghSessionOnly').checked){localStorage.removeItem(TOKEN_KEY);sessionStorage.setItem(TOKEN_KEY,$('ghToken').value.trim())}else{sessionStorage.removeItem(TOKEN_KEY);localStorage.setItem(TOKEN_KEY,$('ghToken').value.trim())}}return c}
function slug(s){return String(s||'goi-nap').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,55)||'goi-nap'}
function stamp(){const d=new Date();return d.getFullYear()+String(d.getMonth()+1).padStart(2,'0')+String(d.getDate()).padStart(2,'0')+'-'+String(d.getHours()).padStart(2,'0')+String(d.getMinutes()).padStart(2,'0')}
function folder(){if(!previewFolder){const dest=$('ghDestination').value.trim().replace(/^\/+|\/+$/g,'')||'incoming-tools';previewFolder=dest+'/'+slug($('ghPackageName').value||'goi-nap')+'-'+stamp()}return previewFolder}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function size(n){return n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(2)+' MB'}
function status(s,bad=false){$('ghConnectionStatus').textContent=s;$('ghConnectionStatus').style.color=bad?'var(--red)':'var(--muted)'}
function progress(s,n=0,total=1){$('ghProgressText').textContent=s;$('ghProgressBar').style.width=Math.min(100,total?n/total*100:0)+'%'}
function addFiles(items,directory=false){
 const rejected=[];
 for(const item of Array.from(items||[])){const f=item.file||item;let rel=item.relativePath||f.webkitRelativePath||f.name;if(directory)rel=String(rel).split('/').slice(1).join('/');rel=String(rel).replace(/\\/g,'/').replace(/^\/+/, '');const parts=rel.split('/'),name=parts[parts.length-1],ext='.'+(name.split('.').pop()||'').toLowerCase();
 if(!rel||parts.some(p=>!p||p==='.'||p==='..')||parts.some(p=>['.git','node_modules'].includes(p.toLowerCase()))||name.toLowerCase()==='.env'){rejected.push(f.name+': đường dẫn/tệp bị cấm');continue}
 if(!EXT.has(ext)){rejected.push(f.name+': định dạng không hỗ trợ');continue}
 if(f.size>2*1024*1024){rejected.push(f.name+': vượt 2 MB');continue}
 if(name.toUpperCase()==='IMPORT_REQUEST.MD'){rejected.push(f.name+': tên dành riêng cho file yêu cầu AI');continue}
 if(selected.some(x=>x.path===rel)){rejected.push(f.name+': trùng đường dẫn');continue}
 selected.push({file:f,path:rel});
 }
 if(selected.length&&!previewFolder)folder();render();$('ghRejected').textContent=rejected.length?'Đã bỏ qua: '+rejected.join(' · '):'';
}
function render(){
 const body=$('ghFileRows');if(!selected.length){body.innerHTML='<tr><td colspan="4" class="muted">Chưa chọn file.</td></tr>';$('ghUpload').disabled=true;return}
 const root=folder();body.innerHTML=selected.map((x,i)=>'<tr><td class="path">'+esc(root+'/'+x.path)+'</td><td>'+size(x.file.size)+'</td><td>Sẵn sàng</td><td><button type="button" class="remove" data-remove="'+i+'">Xóa</button></td></tr>').join('');
 body.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{selected.splice(Number(b.dataset.remove),1);if(!selected.length)previewFolder='';render()});$('ghUpload').disabled=busy||!selected.length;
}
async function check(){try{const c=persist();if(!c.token)throw Error('Nhập GitHub Personal Access Token trước.');status('Đang kiểm tra repository và nhánh...');const r=await FinHubGitHubSync.checkConnection(c);status('Kết nối thành công: '+r.fullName+' · '+r.branch+(r.canPush===true?' · quyền ghi đã xác nhận':r.canPush===false?' · không có quyền ghi':' · chưa xác minh được quyền ghi'))}catch(e){status(e.message,true)}}
async function walk(entry,prefix=''){
 if(entry.isFile)return new Promise(resolve=>entry.file(file=>resolve([{file,relativePath:prefix+file.name}]),()=>resolve([])));
 if(entry.isDirectory){const reader=entry.createReader(),out=[];while(true){const batch=await new Promise(resolve=>reader.readEntries(resolve,()=>resolve([])));if(!batch.length)break;for(const child of batch)out.push(...await walk(child,prefix+entry.name+'/'))}return out}return [];
}
async function drop(items){const files=[];for(const item of Array.from(items||[])){const entry=item.webkitGetAsEntry?.();if(entry)files.push(...await walk(entry));else if(item.getAsFile?.())files.push(item.getAsFile())}addFiles(files,false)}
async function upload(){
 if(busy)return;try{const c=persist();if(!c.token)throw Error('Chưa có GitHub token.');if(!selected.length)throw Error('Chưa chọn file.');if(c.mode==='direct'&&!confirm('Bạn đang đẩy trực tiếp vào nhánh '+c.baseBranch+'. Tiếp tục?'))return;
 busy=true;render();$('ghImportResult').innerHTML='';const root=folder(),packageName=$('ghPackageName').value.trim()||'Gói nạp',note=$('ghAiNote').value.trim(),files=[];
 progress('Đang kiểm tra repository...',0,selected.length+4);
 for(let i=0;i<selected.length;i++){progress('Đang chuẩn bị '+(i+1)+'/'+selected.length+' file...',i+1,selected.length+4);files.push({path:root+'/'+selected[i].path,content:await selected[i].file.text()})}
 const request='# Yêu cầu nhập công cụ vào FinHub\n\n- Thời gian nạp: '+new Date().toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})+'\n- Tên gói: '+packageName+'\n\n## Danh sách file\n'+files.map(f=>'- '+f.path).join('\n')+'\n\n## Ghi chú yêu cầu cho AI\n'+(note||'Chưa có ghi chú bổ sung.')+'\n\n## Hướng dẫn tích hợp\nĐọc toàn bộ file trong thư mục này; kiểm tra cấu trúc, phụ thuộc và bảo mật; chuẩn hóa giao diện theo design system FinHub; đề xuất thay đổi tối thiểu. Không tự ý sửa logic nghiệp vụ hoặc dữ liệu nguồn. Tích hợp qua Pull Request và chạy kiểm thử. Không ghi đè file hệ thống ngoài thư mục nhập.\n';
 files.push({path:root+'/IMPORT_REQUEST.md',content:request});
 const result=await FinHubGitHubSync.upload({...c,packageName,folderPath:root,createPr:c.mode==='branch'&&c.autoPr},files,progress);
 const prompt='Hãy kiểm tra thư mục '+root+' trên nhánh '+result.branch+', đọc IMPORT_REQUEST.md, chuẩn hóa các file HTML/code theo cấu trúc repo hiện tại và tích hợp vào web FinHub. Không tự ý thay đổi logic nghiệp vụ hoặc dữ liệu nguồn; tạo Pull Request và chạy kiểm thử.';
 const link=result.pullRequestUrl||result.folderUrl;$('ghImportResult').innerHTML='<div class="result"><strong>Đã nạp '+files.length+' file vào nhánh '+esc(result.branch)+'.</strong><br><a href="'+esc(link)+'" target="_blank" rel="noopener noreferrer">'+(result.pullRequestUrl?'Mở Pull Request':'Mở thư mục trên GitHub')+' ↗</a>'+(result.pullRequestError?'<p class="status">Đã nạp thành công nhưng chưa tạo được Pull Request: '+esc(result.pullRequestError)+'. Bạn vẫn có thể mở thư mục trên GitHub.</p>':'')+'<br><button id="ghCopyPrompt" class="primary" type="button">Sao chép lệnh nhắc AI</button></div>';
 $('ghCopyPrompt').onclick=async()=>{try{await navigator.clipboard.writeText(prompt);status('Đã sao chép lệnh nhắc AI.')}catch{status('Không thể sao chép tự động.',true)}};
 }catch(e){progress(e.message||'Nạp file thất bại.');status(e.message||'Nạp file thất bại.',true)}finally{busy=false;render()}
}
// First use defaults to sessionStorage; an existing localStorage token preserves the user's prior explicit persistent choice.
function openSettings(){const c=config();$('ghRepo').value=c.repo||'thachle792003/thu-vien-ke-toan';$('ghBaseBranch').value=c.baseBranch||'main';$('ghDestination').value=c.destination||'incoming-tools/';$('ghMode').value=c.mode||'branch';$('ghAutoPr').checked=c.autoPr!==false;$('ghToken').value=localStorage.getItem(TOKEN_KEY)||sessionStorage.getItem(TOKEN_KEY)||'';$('ghSessionOnly').checked=!!sessionStorage.getItem(TOKEN_KEY)||!localStorage.getItem(TOKEN_KEY);render()}
function closeSettings(){if(!busy)location.href='./index.html'}
$('ghCheck').onclick=check;$('ghDeleteToken').onclick=()=>{localStorage.removeItem(TOKEN_KEY);sessionStorage.removeItem(TOKEN_KEY);$('ghToken').value='';status('Đã xóa token khỏi localStorage và sessionStorage.')};
$('ghChooseFiles').onclick=()=>$('ghFilesInput').click();$('ghChooseFolder').onclick=()=>$('ghFolderInput').click();
$('ghFilesInput').addEventListener('change',e=>{addFiles(e.target.files,false);e.target.value=''});$('ghFolderInput').addEventListener('change',e=>{addFiles(e.target.files,true);e.target.value=''});
$('ghClearFiles').onclick=()=>{if(!busy){selected=[];previewFolder='';render();$('ghRejected').textContent=''}};$('ghUpload').onclick=upload;
$('ghDropZone').addEventListener('dragover',e=>{e.preventDefault();e.currentTarget.classList.add('dragover')});$('ghDropZone').addEventListener('dragleave',e=>e.currentTarget.classList.remove('dragover'));$('ghDropZone').addEventListener('drop',async e=>{e.preventDefault();e.currentTarget.classList.remove('dragover');await drop(e.dataTransfer.items)});
$('ghPackageName').addEventListener('input',()=>{previewFolder='';if(selected.length)folder();render()});$('ghDestination').addEventListener('change',()=>{previewFolder='';if(selected.length)folder();render()});
const c=config();$('ghRepo').value=c.repo||'thachle792003/thu-vien-ke-toan';$('ghBaseBranch').value=c.baseBranch||'main';$('ghDestination').value=c.destination||'incoming-tools/';$('ghMode').value=c.mode||'branch';$('ghAutoPr').checked=c.autoPr!==false;$('ghToken').value=localStorage.getItem(TOKEN_KEY)||sessionStorage.getItem(TOKEN_KEY)||'';$('ghSessionOnly').checked=!!sessionStorage.getItem(TOKEN_KEY)||!localStorage.getItem(TOKEN_KEY);
})();
