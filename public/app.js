'use strict';
const $=id=>document.getElementById(id);
const Paths=globalThis.XuexiPaths;
let savedFileMode='tree';try{if(localStorage.getItem('xuexi-file-mode')==='flat')savedFileMode='flat';}catch{}
const state={data:null,view:'courses',courseId:'',source:'全部',treeSource:'资料',fileMode:savedFileMode,folder:[],selected:new Set(),descending:false,busy:false,renderKey:'',error:'',profileRenderKey:'',bank:null,bankSelected:new Set(),bankPreviewId:'',bankLoadedKey:'',bankDOMKey:'',bankLoading:false,bankSelectAllNext:false};
let toastTimer,pollTimer;
function el(tag,className,text){const n=document.createElement(tag);if(className)n.className=className;if(text!==undefined)n.textContent=text;return n;}
function toast(message,error=false){$('toast').textContent=message;$('toast').className='toast'+(error?' error':'');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.add('hidden'),6000);}
async function api(endpoint,data){const r=await fetch('/api/'+endpoint,{method:data===undefined?'GET':'POST',headers:{'X-Xuexi-Drive':'1','Content-Type':'application/json'},...(data===undefined?{}:{body:JSON.stringify(data)}),signal:AbortSignal.timeout(90000)});const value=await r.json();if(!r.ok)throw Error(value.error || '操作失败');return value;}
async function act(fn){try{return await fn();}catch(e){state.error=e.message;toast(e.message,true);renderStatus();return null;}}
function setView(view){state.view=view;state.renderKey='';render();}
function course(){return state.data?.courses.find(c=>c.id===state.courseId);}
function iconType(name){const ext=(name.split('.').pop() || '').toLowerCase();if(/^(ppt|pptx|pps|ppsx|pot|potx)$/.test(ext))return'ppt';if(/^(doc|docx|rtf|odt)$/.test(ext))return'doc';if(/^(xls|xlsx|xlsm|csv|ods)$/.test(ext))return'xls';if(/^(zip|rar|7z|tar|gz)$/.test(ext))return'zip';if(/^(jpg|jpeg|png|gif|bmp|webp|svg|tif|tiff|heic)$/.test(ext))return'image';if(ext==='pdf')return'pdf';return'file';}
function fileIcon(name){const type=iconType(name);return el('span','file-icon '+type,type==='file'?'FILE':type.toUpperCase());}
function bytes(n){if(!n)return'0 B';const unit=['B','KB','MB','GB'],i=Math.min(3,Math.floor(Math.log(n)/Math.log(1024)));return(n/1024**i).toFixed(i?1:0)+' '+unit[i];}
function profilePhoto(profile,className){
  const picture=el('span','profile-photo '+className,(profile.name||'学').slice(0,1));picture.setAttribute('aria-hidden','true');
  if(profile.avatar?.startsWith('/api/profile/avatar?')){const img=el('img');img.alt='';img.src=profile.avatar;img.onerror=()=>img.remove();picture.append(img);}return picture;
}
function renderProfile(){
  const profile=state.data.profile||{loggedIn:false,name:'',avatar:''},key=JSON.stringify(profile);if(state.profileRenderKey===key)return;state.profileRenderKey=key;
  $('login').classList.toggle('logged-in',profile.loggedIn);$('logout').classList.toggle('hidden',!profile.loggedIn);
  if(profile.loggedIn){
    const text=el('span','profile-button-text');text.append(el('strong','profile-button-name',profile.name),el('small','','已登录学习通'));
    $('login').replaceChildren(profilePhoto(profile,'sidebar-profile-photo'),text);$('login').title=profile.name+' · 账号菜单';$('account').replaceChildren(profilePhoto(profile,'header-profile-photo'));$('account').title=profile.name+' · 账号菜单';$('account').setAttribute('aria-label',profile.name+'，账号菜单');
    $('profile-menu-avatar').replaceChildren(profilePhoto(profile,'menu-profile-photo'));$('profile-menu-name').textContent=profile.name;
  }else{
    $('login').replaceChildren(el('b','','＋'),document.createTextNode('登录学习通'));$('login').title='登录学习通';$('account').textContent='学';$('account').title='打开学习通登录窗口';$('account').setAttribute('aria-label','登录学习通');$('profile-menu-avatar').replaceChildren();$('profile-menu-name').textContent='';$('account-dialog').close();
  }
}
function accountAction(){if(state.data?.profile?.loggedIn)$('account-dialog').showModal();else void login();}
function treeSource(){return state.treeSource;}
function files(ignoreType=false){
  const q=$('search').value.toLowerCase(),type=ignoreType?'':$('type-filter').value,tree=state.fileMode==='tree',source=tree?treeSource():state.source;let folder=tree?(state.folder.length?state.folder:[treeSource()]):[];
  if(!tree&&$('folder-filter').value){try{folder=JSON.parse($('folder-filter').value);}catch{folder=[];}}
  return(state.data?.files||[]).filter(f=>f.courseId===state.courseId&&(source==='全部'||f.source===source)&&(!q||(f.name+' '+f.folder).toLowerCase().includes(q))&&(!type||iconType(f.name)===type)&&(!folder.length||(tree?Paths.within(Paths.parts(f),folder):Paths.equal(Paths.parts(f),folder)))).sort((a,b)=>(state.descending?-1:1)*a.name.localeCompare(b.name,'zh-CN',{numeric:true}));
}
function folderMembers(folder){return files().filter(f=>Paths.within(Paths.parts(f),folder));}
function childFolders(list){
  const result=new Map(),parent=state.folder;
  const q=$('search').value.toLowerCase(),unfiltered=!q&&!$('type-filter').value;
  for(const folder of state.data.directories||[]){
    const parts=Paths.parts(folder,'path');if(folder.courseId!==state.courseId||folder.source!==treeSource()||!Paths.within(parts,parent)||parts.length!==parent.length+1)continue;
    if(unfiltered||list.some(f=>Paths.within(Paths.parts(f),parts))||(!list.length&&folder.name.toLowerCase().includes(q)&&!$('type-filter').value))result.set(Paths.key(parts),{path:parts.join('/'),parts,name:folder.name,count:0,order:folder.order});
  }
  for(const f of list){const full=Paths.parts(f);if(full.length<=parent.length)continue;const parts=full.slice(0,parent.length+1),key=Paths.key(parts);if(!result.has(key))result.set(key,{path:parts.join('/'),parts,name:parts[parts.length-1],count:0});result.get(key).count++;}
  return [...result.values()].sort((a,b)=>!state.descending&&a.order!==undefined&&b.order!==undefined?a.order-b.order:(state.descending?-1:1)*a.name.localeCompare(b.name,'zh-CN',{numeric:true}));
}
function openFolder(parts){state.folder=[...parts];renderFiles();}
function renderFolderNav(){
  const tree=state.fileMode==='tree';$('folder-filter').classList.toggle('hidden',tree);$('folder-nav').classList.toggle('hidden',!tree);
  if(!$('preserve-structure').disabled)$('preserve-structure').checked=!!state.data.preserveStructure;
  const rootPath=treeSource(),rootParts=[rootPath];if(tree&&!Paths.within(state.folder,rootParts))state.folder=rootParts;
  document.querySelectorAll('[data-source]').forEach(b=>{b.classList.toggle('hidden',tree&&b.dataset.source==='全部');b.classList.toggle('active',b.dataset.source===(tree?treeSource():state.source));if(b.dataset.source==='资料')b.textContent=tree?'资料目录':'课程资料';if(b.dataset.source==='章节')b.textContent=tree?'章节目录':'章节课件';});
  document.querySelectorAll('[data-file-mode]').forEach(b=>{const active=b.dataset.fileMode===state.fileMode;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
  const nav=$('folder-nav');nav.replaceChildren();if(!tree)return;
  const up=el('button','outline folder-up','↑ 上一级');up.disabled=state.folder.length<=1;up.onclick=()=>openFolder(state.folder.slice(0,-1));nav.append(up);
  const root=el('button','text-button',rootPath==='资料'?'资料根目录':'章节根目录');root.dataset.folderRoot='1';root.onclick=()=>openFolder(rootParts);nav.append(root);
  let parts=rootParts;for(const name of state.folder.slice(1)){parts=[...parts,name];const target=parts,button=el('button','text-button',name);button.onclick=()=>openFolder(target);nav.append(el('span','muted','›'),button);}
}
function renderStatus(){
  const d=state.data;if(!d)return;
  const busy=d.scan.running || d.reading || state.busy||d.bankScan?.running||d.bankExport?.running;
  $('status').className='status'+(busy?' busy':state.error?' error':'');
  $('status-text').textContent=state.error || (d.loginOpen?'请在弹出的学习通窗口完成登录或验证，完成后窗口会自动关闭。':state.view==='bank'?d.bankExport?.running&&d.bankExport.courseId===state.courseId?d.bankExport.message:d.bankScan?.courseId===state.courseId?d.bankScan.message:'读取已发布作业，导出适合 AI 阅读的含图题库。':d.reading?'正在读取课程…':d.scan.running?d.scan.message:state.view==='files'?d.scan.courseId===state.courseId?d.scan.message:'点击“重新扫描”读取课程文件。':d.courses.length?`已读取 ${d.courses.length} 门课程，点击课程查看课件。`:'先登录学习通，再读取你的课程。');
  $('refresh').disabled=d.reading || state.busy;$('rescan').disabled=d.scan.running;
  $('stop-scan').classList.toggle('hidden',!d.scan.running);
  const show=d.scan.courseId===state.courseId && state.view==='files' && d.scan.warnings.length;
  $('warnings').classList.toggle('hidden',!show);$('warnings').replaceChildren();
  if(show){const details=el('details'),summary=el('summary','',`${d.scan.warnings.length} 条扫描提示 · 点击查看`);details.append(summary);for(const w of d.scan.warnings)details.append(el('p','',w));$('warnings').append(details);}
}
function renderCourses(){
  const q=$('search').value.toLowerCase(),list=state.data.courses.filter(c=>(c.name+' '+(c.teacher || '')).toLowerCase().includes(q));
  $('course-count').textContent=list.length;$('course-grid').replaceChildren();$('course-empty').classList.toggle('hidden',list.length>0);
  const palette=[['#e8f0fe','#3569ad'],['#e6f4ea','#347653'],['#fef3df','#a77122'],['#f1e8ff','#8154ab'],['#fce8e6','#af5954'],['#e0f3f7','#347b88']];
  list.forEach((c,i)=>{const card=el('button','course-card');card.title=c.name;const cover=el('div','course-cover');cover.style.background=palette[i%6][0];cover.style.color=palette[i%6][1];cover.append(el('span','course-monogram',c.name.slice(0,4)));const meta=el('div','course-meta'),p=el('p','',c.teacher || '学习通课程');p.append(el('span','','查看课件 →'));meta.append(el('h3','',c.name),p);card.append(cover,meta);card.addEventListener('click',()=>void openCourse(c.id));$('course-grid').append(card);});
}
async function openCourse(id){state.courseId=id;state.folder=[];state.selected.clear();state.error='';state.source='全部';state.treeSource='资料';$('type-filter').value='';$('folder-filter').value='';$('search').value='';setView('files');if(!state.data.files.some(f=>f.courseId===id) && !state.data.scan.running)await startScan();}
async function startScan(){await act(async()=>{await api('scan',{id:state.courseId});state.error='';await poll();});}
function renderFiles(){
  const folderMap=new Map();for(const f of state.data.files.filter(f=>f.courseId===state.courseId)){const parts=Paths.parts(f);folderMap.set(Paths.key(parts),parts);}
  const folders=[...folderMap.values()].sort((a,b)=>a.join(' / ').localeCompare(b.join(' / '),'zh-CN',{numeric:true}));
  const current=$('folder-filter').value;$('folder-filter').replaceChildren(new Option('所有文件夹 / 章节',''),...folders.map(f=>new Option(f.join(' / '),Paths.key(f))));$('folder-filter').value=current;
  document.querySelectorAll('[data-source]').forEach(b=>b.classList.toggle('active',b.dataset.source===state.source));
  renderFolderNav();
  const all=files(),tree=state.fileMode==='tree',foldersShown=tree?childFolders(all):[],list=tree?all.filter(f=>Paths.equal(Paths.parts(f),state.folder)):all;
  $('file-count').textContent=tree?`${foldersShown.length} 个文件夹，${list.length} 个文件 · 共 ${all.length} 个文件`:`${list.length} 个文件`;
  $('file-list').replaceChildren();$('file-empty').classList.toggle('hidden',all.length>0||foldersShown.length>0);
  $('file-empty').querySelector('h2').textContent=tree?'当前文件夹中没有匹配文件':'暂时没有找到课件';
  for(const folder of foldersShown){
    const tr=el('tr','folder-row');tr.dataset.folderRow=folder.path;tr.dataset.folderParts=Paths.key(folder.parts);
    const box=el('input');box.type='checkbox';box.disabled=!folder.count;box.setAttribute('aria-label','选择文件夹 '+folder.name);const cell=el('td','checkbox-cell');cell.append(box);
    const name=el('td'),button=el('button','folder-open file-name');button.dataset.folder=folder.path;button.append(el('span','folder-icon'),el('span','',folder.name));button.onclick=()=>openFolder(folder.parts);name.append(button);
    const source=el('td');source.append(el('span','badge','文件夹'));const action=el('td'),down=el('button','row-download','↓');down.disabled=!folder.count;down.title='下载文件夹内所有匹配文件';down.setAttribute('aria-label','下载文件夹 '+folder.name);down.onclick=()=>void enqueue(folderMembers(folder.parts).map(f=>f.id));action.append(down);
    tr.append(cell,name,el('td','',folder.path),source,el('td','',`${folder.count} 个文件（含子目录）`),action);
    box.onchange=()=>{for(const f of folderMembers(folder.parts))box.checked?state.selected.add(f.id):state.selected.delete(f.id);renderSelection();};
    tr.onclick=e=>{if(!e.target.closest('button,input'))openFolder(folder.parts);};$('file-list').append(tr);
  }
  for(const f of list){const tr=el('tr',state.selected.has(f.id)?'selected':''),box=el('input');tr.dataset.fileId=f.id;box.type='checkbox';box.checked=state.selected.has(f.id);box.setAttribute('aria-label','选择 '+f.name);const td=el('td','checkbox-cell');td.append(box);const name=el('td'),nameWrap=el('div','file-name');nameWrap.append(fileIcon(f.name),el('span','',f.name));name.append(nameWrap);const folder=el('td','',f.folder);folder.title=f.folder;const source=el('td');source.append(el('span','badge',f.source));const type=el('td','',f.name.includes('.')?f.name.split('.').pop().toUpperCase():f.type),action=el('td'),down=el('button','row-download','↓');down.title='下载此文件';down.setAttribute('aria-label','下载 '+f.name);down.addEventListener('click',e=>{e.stopPropagation();void enqueue([f.id]);});action.append(down);tr.append(td,name,folder,source,type,action);const toggle=()=>{box.checked?state.selected.add(f.id):state.selected.delete(f.id);tr.classList.toggle('selected',box.checked);renderSelection();};box.addEventListener('change',toggle);tr.addEventListener('click',e=>{if(e.target.closest('button,input'))return;box.checked=!box.checked;toggle();});$('file-list').append(tr);}
  renderSelection();
}
function renderSelection(){const shown=files(),selected=shown.filter(f=>state.selected.has(f.id)).length,all=!!shown.length&&selected===shown.length;$('selected-count').textContent=`已选择 ${state.selected.size} 项`;$('download').disabled=!state.selected.size;$('download').textContent=state.selected.size?`↓ 下载所选 (${state.selected.size})`:'↓ 下载所选';$('check-all').checked=all;$('check-all').indeterminate=selected>0&&selected<shown.length;$('select-all').textContent=all?'全不选':'全选';$('select-all').setAttribute('aria-pressed',String(all));$('select-all').title=all?'取消当前列表全部选择（含子目录）':'选择当前列表全部文件（含子目录）';$('select-all').disabled=!shown.length;const scope=files(true);document.querySelectorAll('[data-select-type]').forEach(b=>{const matching=scope.filter(f=>iconType(f.name)===b.dataset.selectType),all=matching.length>0&&matching.every(f=>state.selected.has(f.id));b.classList.toggle('active',all);b.setAttribute('aria-pressed',String(all));b.title=`${all?'取消选择':'选择'}当前范围内全部${b.textContent}文件（${matching.length} 个）`;});
  document.querySelectorAll('[data-folder-row]').forEach(row=>{const members=folderMembers(JSON.parse(row.dataset.folderParts)),count=members.filter(f=>state.selected.has(f.id)).length,box=row.querySelector('input');box.checked=!!members.length&&count===members.length;box.indeterminate=count>0&&count<members.length;row.classList.toggle('selected',box.checked);});
}
function selectAll(value=true){for(const f of files())value?state.selected.add(f.id):state.selected.delete(f.id);renderFiles();}
function selectType(type,label){const matching=files(true).filter(f=>iconType(f.name)===type),cancel=matching.length>0&&matching.every(f=>state.selected.has(f.id));for(const f of matching)cancel?state.selected.delete(f.id):state.selected.add(f.id);renderFiles();toast(`${cancel?'已取消选择':'已选中'}当前范围内 ${matching.length} 个${label}文件`);}
async function enqueue(ids){await act(async()=>{const result=await api('download',{ids,preserveStructure:$('preserve-structure').checked});toast(`已加入 ${result.count} 个下载任务`);await poll();});}
function renderDownloads(){
  const tasks=state.data.tasks,rate=tasks.filter(t=>t.status==='downloading').reduce((n,t)=>n+(t.speed || 0),0);$('download-empty').classList.toggle('hidden',tasks.length>0);$('download-summary').textContent=`下载任务 · ${tasks.filter(t=>t.status==='done').length}/${tasks.length} 已完成 · 记录上限 ${state.data.historyLimit || 200} 条`+(rate?' · '+bytes(rate)+'/s':'');$('download-list').replaceChildren();
  $('clear-invalid').disabled=!tasks.some(t=>['failed','cancelled'].includes(t.status));$('clear-completed').disabled=!tasks.some(t=>t.status==='done');$('cancel-all').disabled=!tasks.some(t=>['waiting','downloading'].includes(t.status));
  const labels={waiting:'等待下载',downloading:'正在下载',done:'已完成',failed:'下载失败',cancelled:'已取消'};
  for(const t of [...tasks].reverse()){
    const row=el('div','task'),content=el('div','task-content');row.dataset.taskId=t.id;content.append(el('div','task-title',t.name),el('div','task-detail',t.course+' / '+t.folder));
    if(t.status==='downloading'){const p=el('progress');if(t.total){p.max=t.total;p.value=t.received;}content.append(p,el('div','task-detail',bytes(t.received)+(t.total?' / '+bytes(t.total):' · 接收中')+' · '+bytes(t.speed || 0)+'/s'+(t.connections>1?' · '+t.connections+' 连接':'')));}
    if(t.error)content.append(el('div','task-error',t.error));
    const actions=el('div','task-actions');let button;
    if(t.status==='done'){button=el('button','text-button','在文件夹中显示');button.onclick=()=>void act(async()=>{await api('reveal',{id:t.id});toast('已在资源管理器中定位文件');});}
    else if(['failed','cancelled'].includes(t.status)){button=el('button','text-button','重试');button.onclick=()=>void act(async()=>{await api('retry',{id:t.id});await poll();});}
    else{button=el('button','text-button','取消');button.onclick=()=>void act(async()=>{await api('cancel',{id:t.id});await poll();});}
    const remove=el('button','text-button delete-task','删除');remove.title=['waiting','downloading'].includes(t.status)?'停止此任务并删除记录':'仅删除记录，保留已下载文件';remove.setAttribute('aria-label','删除任务 '+t.name);remove.onclick=()=>{if(['waiting','downloading'].includes(t.status)&&!confirm('删除此任务并停止下载？已下载的文件会保留。'))return;void act(async()=>{await api('tasks/delete',{id:t.id});toast('已删除任务记录，已下载的文件保留');await poll();});};
    actions.append(button,remove);row.append(fileIcon(t.name),content,el('span','task-status '+t.status,labels[t.status]),actions);$('download-list').append(row);
  }
}
async function loadBank(force=false){
  const id=state.courseId,key=id+':'+(state.data?.bankRevision||0);if(state.bankLoading||(!force&&state.bankLoadedKey===key))return;
  state.bankLoading=true;
  try{
    const result=await api('bank?courseId='+encodeURIComponent(id));if(state.courseId!==id)return;
    const changed=state.bank?.courseId!==result.bank?.courseId;state.bank=result.bank;state.bankLoadedKey=key;state.bankDOMKey='';
    if(changed||state.bankSelectAllNext){state.bankSelected=new Set(result.bank?.assignments.map(a=>a.id)||[]);if(!state.data?.bankScan?.running)state.bankSelectAllNext=false;}
    const available=new Set(result.bank?.assignments.map(a=>a.id)||[]);for(const selected of state.bankSelected)if(!available.has(selected))state.bankSelected.delete(selected);
    if(!available.has(state.bankPreviewId))state.bankPreviewId=result.bank?.assignments.find(a=>a.questions.length)?.id||result.bank?.assignments[0]?.id||'';
    if(state.view==='bank')renderBank();
  }catch(e){state.error=e.message;renderStatus();}finally{state.bankLoading=false;}
}
async function openBank(){
  if(!course())return toast('请先选择课程',true);state.error='';setView('bank');await loadBank();
  if(!state.bank&&!state.data.bankScan?.running&&!state.data.bankExport?.running)await readBank();
}
async function readBank(){await act(async()=>{state.error='';state.bankSelectAllNext=true;await api('bank/read',{id:state.courseId});await poll();toast('正在读取课程的全部作业与随堂练习');});}
function appendQuestionText(parent,text){
  const raw=String(text||'');let start=0;
  for(const m of raw.matchAll(/\[\[图片:([a-f0-9]{24})\]\]/g)){
    if(m.index>start)parent.append(document.createTextNode(raw.slice(start,m.index)));
    const image=el('img','question-image');image.loading='lazy';image.alt=state.bank?.resources[m[1]]?.alt||'题目图片';image.src='/api/bank/image?'+new URLSearchParams({courseId:state.courseId,assetId:m[1]});
    image.onerror=()=>image.replaceWith(el('span','bank-error','[图片未能读取；导出时将标注缺失]'));parent.append(image);start=m.index+m[0].length;
  }
  if(start<raw.length)parent.append(document.createTextNode(raw.slice(start)));
}
function questionBlock(label,text){const section=el('div','bank-question-block');if(label)section.append(el('strong','',label));const content=el('div','bank-rich');appendQuestionText(content,text);section.append(content);return section;}
function bankAssignments(){const q=$('search').value.toLowerCase();return(state.bank?.assignments||[]).filter(a=>!q||(a.title+' '+a.questions.map(x=>x.stem).join(' ')).toLowerCase().includes(q));}
function renderBank(){
  const d=state.data,bank=state.bank,reading=!!d.bankScan?.running,exporting=!!d.bankExport?.running,ownRead=reading&&d.bankScan.courseId===state.courseId,ownExport=exporting&&d.bankExport.courseId===state.courseId;
  $('read-bank').disabled=reading||exporting;$('stop-bank').classList.toggle('hidden',!ownRead);$('stop-bank-export').classList.toggle('hidden',!ownExport);
  const count=(bank?.assignments||[]).reduce((n,a)=>n+a.questions.length,0);$('export-bank').disabled=reading||exporting||!state.bankSelected.size||!count;
  const hw=(bank?.assignments||[]).filter(a=>a.kind!=='practice').length,pr=(bank?.assignments||[]).filter(a=>a.kind==='practice').length;
  $('bank-summary').textContent=bank?`${[hw?`${hw} 份作业`:'',pr?`${pr} 个随堂练习`:''].filter(Boolean).join(' · ')||'0 项'} · ${count} 道题 · 已选 ${state.bankSelected.size} 项`:'尚未读取作业或随堂练习';
  const result=d.bankExport?.courseId===state.courseId?d.bankExport:null;$('bank-export-result').classList.toggle('hidden',!result?.message);$('bank-export-message').textContent=result?.message||'';$('bank-export-message').classList.toggle('bank-error',!!result?.error);$('open-bank-export').classList.toggle('hidden',!result?.result?.path);$('bank-export-path').textContent=result?.result?.path||'';
  const list=bankAssignments(),all=list.length>0&&list.every(a=>state.bankSelected.has(a.id));$('bank-check-all').checked=all;$('bank-check-all').indeterminate=!all&&list.some(a=>state.bankSelected.has(a.id));$('bank-check-all').disabled=reading||!list.length;
  const key=JSON.stringify([state.courseId,d.bankRevision||0,state.bankPreviewId,[...state.bankSelected],$('search').value]);if(state.bankDOMKey===key)return;state.bankDOMKey=key;
  $('bank-empty').classList.toggle('hidden',!!bank?.assignments.length||ownRead);$('bank-list').replaceChildren();$('bank-preview').replaceChildren();if(bank?.warnings?.length)$('bank-list').append(el('p','bank-error',bank.warnings.join('；')));
  for(const a of list){
    const kind=a.kind==='practice'?'随堂练习':'作业';
    const row=el('div','bank-assignment'+(a.id===state.bankPreviewId?' active':'')),box=el('input');box.type='checkbox';box.checked=state.bankSelected.has(a.id);box.disabled=reading;box.setAttribute('aria-label',`选择${kind} ${a.title}`);box.onchange=()=>{box.checked?state.bankSelected.add(a.id):state.bankSelected.delete(a.id);renderBank();};
    const content=el('div','bank-assignment-content'),title=el('button','bank-title',a.title);title.onclick=()=>{state.bankPreviewId=a.id;renderBank();};content.append(title,el('p','muted',`${kind} · ${a.status} · ${a.questions.length} 道题`));if(a.error)content.append(el('p','bank-error',a.error));row.append(box,content);$('bank-list').append(row);
  }
  const selected=bank?.assignments.find(a=>a.id===state.bankPreviewId);if(!selected){$('bank-preview').append(el('p','muted','读取完成后，点击作业或随堂练习名称查看题目和配图。'));return;}
  $('bank-preview').append(el('h2','',(selected.kind==='practice'?'随堂练习：':'')+selected.title));if(selected.error)$('bank-preview').append(el('p','bank-error',selected.error));
  for(const [index,q] of selected.questions.entries()){
    const article=el('article','bank-question');article.append(el('h3','',`${index+1}. ${q.type}`));if(q.context)article.append(questionBlock('材料 / 上下文',q.context));article.append(questionBlock('',q.stem));
    for(const warning of q.warnings||[])article.append(el('p','bank-error',warning));
    for(const option of q.options)article.append(questionBlock(option.label+'.',option.text));
    const answers=el('details','bank-answers');answers.append(el('summary','','查看页面公开的答案与解析'));answers.append(questionBlock('正确答案',q.correctAnswer||'页面未公开'));if(q.studentAnswer)answers.append(questionBlock('我的作答（不代表正确答案）',q.studentAnswer));if(q.analysis)answers.append(questionBlock('解析',q.analysis));article.append(answers);$('bank-preview').append(article);
  }
  if(!selected.questions.length)$('bank-preview').append(el('p','muted','此项目暂未读取到可导出的题目，请查看读取提示。'));
}
function render(){
  if(!state.data)return;
  renderProfile();
  $('nav-courses').classList.toggle('active',state.view!=='downloads');$('nav-downloads').classList.toggle('active',state.view==='downloads');
  $('course-view').classList.toggle('hidden',state.view!=='courses');$('file-view').classList.toggle('hidden',state.view!=='files');$('download-view').classList.toggle('hidden',state.view!=='downloads');
  $('bank-view').classList.toggle('hidden',state.view!=='bank');
  $('title').textContent=state.view==='files'||state.view==='bank'?(course()?.name || '课程')+(state.view==='bank'?' · 作业与随堂练习':''):state.view==='downloads'?'下载管理':'我的课程';
  $('search').placeholder=state.view==='bank'?'搜索作业、随堂练习标题或题目':'搜索课程或当前课程中的课件';
  $('breadcrumb').replaceChildren();if(state.view==='files'||state.view==='bank'){const back=el('button','','我的课程');back.onclick=()=>setView('courses');$('breadcrumb').append(back,el('span','',state.view==='bank'?'› 作业与随堂练习':'› 课程课件'));}else $('breadcrumb').textContent=state.view==='downloads'?'我的空间 / 下载管理':'我的空间';
  $('welcome').classList.toggle('hidden',state.view!=='courses'||state.data.courses.length>0||!!state.data.profile?.loggedIn);
  $('refresh').classList.toggle('hidden',state.view!=='courses');$('import').classList.toggle('hidden',state.view!=='courses');$('rescan').classList.toggle('hidden',state.view!=='files');
  $('open-bank').classList.toggle('hidden',!['files','bank'].includes(state.view));$('open-bank').textContent=state.view==='bank'?'返回课件':'作业/随堂练习';
  $('save-dir').textContent='保存到：'+state.data.downloadDir;$('save-dir').title=state.data.downloadDir;
  const active=state.data.tasks.filter(t=>['waiting','downloading'].includes(t.status)).length;$('queue-count').textContent=active || '';
  renderStatus();if(state.view==='courses')renderCourses();if(state.view==='files')renderFiles();if(state.view==='downloads')renderDownloads();if(state.view==='bank')renderBank();
}
async function poll(){
  try {const data=await api('state');const key=JSON.stringify(data);state.data=data;if(key!==state.renderKey){state.renderKey=key;render();}if(state.view==='bank')await loadBank();}
  catch(e){$('status').className='status error';$('status-text').textContent='本地服务未连接。请重新运行启动脚本。';}
}
async function login(){await act(async()=>{state.busy=true;renderStatus();try{const r=await api('login',{});toast(r.message);state.error='';}finally{state.busy=false;await poll();}});}
async function readCourses(){await act(async()=>{state.busy=true;state.error='';renderStatus();try{const r=await api('courses',{});toast(r.count?`读取到 ${r.count} 门课程`:'账号内没有识别到课程，可尝试导入课程链接。');await poll();}finally{state.busy=false;renderStatus();}});}
$('login').onclick=accountAction;$('welcome-login').onclick=login;$('account').onclick=accountAction;$('refresh').onclick=readCourses;$('rescan').onclick=startScan;
$('profile-relogin').onclick=()=>{$('account-dialog').close();void login();};$('profile-logout').onclick=()=>{$('account-dialog').close();$('logout').click();};
$('open-bank').onclick=()=>{if(state.view==='bank')setView('files');else void openBank();};$('read-bank').onclick=readBank;$('stop-bank').onclick=()=>void act(()=>api('bank/cancel',{}));
$('export-bank').onclick=()=>void act(async()=>{await api('bank/export',{id:state.courseId,assignmentIds:[...state.bankSelected]});await poll();toast('正在导出 Markdown、JSON 与图片');});
$('stop-bank-export').onclick=()=>void act(()=>api('bank/export/cancel',{}));$('open-bank-export').onclick=()=>void act(()=>api('bank/export/open',{}));
$('bank-check-all').onchange=e=>{for(const a of bankAssignments())e.target.checked?state.bankSelected.add(a.id):state.bankSelected.delete(a.id);renderBank();};
$('stop-scan').onclick=()=>void act(()=>api('scan/cancel',{}));$('nav-courses').onclick=()=>setView('courses');$('nav-downloads').onclick=()=>setView('downloads');
$('open-folder').onclick=()=>void act(async()=>{await api('open-folder',{});toast('已打开下载文件夹');});$('download').onclick=()=>void enqueue([...state.selected]);$('select-all').onclick=()=>{const shown=files();selectAll(!shown.length || !shown.every(f=>state.selected.has(f.id)));};$('check-all').onchange=e=>selectAll(e.target.checked);$('clear-selection').onclick=()=>{state.selected.clear();renderFiles();};
$('search').oninput=()=>render();$('type-filter').onchange=renderFiles;$('folder-filter').onchange=renderFiles;$('sort-name').onclick=()=>{state.descending=!state.descending;renderFiles();};
document.querySelectorAll('[data-source]').forEach(b=>b.onclick=()=>{if(state.fileMode==='tree')state.treeSource=b.dataset.source;else state.source=b.dataset.source;state.folder=[];renderFiles();});
document.querySelectorAll('[data-file-mode]').forEach(b=>b.onclick=()=>{state.fileMode=b.dataset.fileMode;try{localStorage.setItem('xuexi-file-mode',state.fileMode);}catch{}renderFiles();});
document.querySelectorAll('[data-select-type]').forEach(b=>b.onclick=()=>selectType(b.dataset.selectType,b.textContent));
$('invert-selection').onclick=()=>{for(const f of files())state.selected.has(f.id)?state.selected.delete(f.id):state.selected.add(f.id);renderFiles();};
$('preserve-structure').onchange=async e=>{const box=e.target,value=box.checked;box.disabled=true;await act(async()=>{await api('settings',{preserveStructure:value});await poll();toast(value?'新任务将保留原文件结构':'新任务将直接保存到下载目录');});box.disabled=false;box.checked=!!state.data.preserveStructure;};
function settings(){$('directory').value=state.data.downloadDir;$('history-limit').value=state.data.historyLimit || 200;$('settings-dialog').showModal();}
$('settings').onclick=settings;$('change-dir').onclick=settings;$('import').onclick=()=>$('import-dialog').showModal();document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
$('settings-form').onsubmit=e=>{e.preventDefault();void act(async()=>{await api('settings',{downloadDir:$('directory').value.trim(),historyLimit:Number($('history-limit').value)});$('settings-dialog').close();toast('下载设置已保存');await poll();});};
$('import-form').onsubmit=e=>{e.preventDefault();void act(async()=>{const c=await api('import',{url:$('course-url').value.trim(),name:$('course-name').value.trim()});$('import-dialog').close();await poll();await openCourse(c.id);});};
$('cancel-all').onclick=()=>void act(async()=>{await api('cancel',{});await poll();});
$('clear-invalid').onclick=()=>void act(async()=>{const r=await api('tasks/clear',{kind:'invalid'});toast(`已清除 ${r.count} 条失败或已取消的记录`);await poll();});
$('clear-completed').onclick=()=>void act(async()=>{const r=await api('tasks/clear',{kind:'completed'});toast(`已清除 ${r.count} 条已完成记录，文件保留`);await poll();});
$('logout').onclick=()=>{if(confirm('退出账号并清除本机保存的学习通登录状态？已下载的文件会保留。'))void act(async()=>{await api('logout',{});state.courseId='';state.selected.clear();state.bank=null;state.bankSelected.clear();state.bankLoadedKey='';state.error='';await poll();setView('courses');toast('已退出账号');});};
$('shutdown').onclick=()=>{if(confirm('关闭本地服务？未完成的下载和扫描将停止。'))void act(async()=>{await api('shutdown',{});clearTimeout(pollTimer);$('status-text').textContent='本地服务已关闭，可关闭此页面。';toast('服务已关闭，下次双击启动脚本即可继续');});};
document.addEventListener('keydown',e=>{if(e.ctrlKey&&e.key.toLowerCase()==='k'){e.preventDefault();$('search').focus();}if(e.ctrlKey&&e.key.toLowerCase()==='a'&&state.view==='files'&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)){e.preventDefault();selectAll();}});
window.addEventListener('unhandledrejection',e=>{toast(e.reason?.message || '操作失败',true);});
async function tick(){await poll();pollTimer=setTimeout(tick,1000);}void tick();
