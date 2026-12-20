'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const P=require('../lib/parse');
const {fetchFile,saveResponse,checkURL,DownloadQueue,transfer}=require('../lib/download');
test('真实模板结构：课程标题、老师、实体与不同参数顺序',()=>{
  const html='<li><a href="https://mooc1.chaoxing.com/visit/stucoursemiddle?cpi=3&amp;clazzid=2&amp;courseid=1"><span class="course-name" title="数学 &amp; 物理">数学</span></a><p class="line2 color3" title="张老师">张老师</p></li>';
  const result=P.courses(html);assert.equal(result.length,1);assert.equal(result[0].name,'数学 & 物理');assert.equal(result[0].teacher,'张老师');assert.equal(result[0].cpi,'3');
  assert.throws(()=>P.courseRef('https://evil.test/?courseid=1&clazzid=2'));
});
test('资料文件夹及文件：不执行 onclick',()=>{
  const html=`<dt onclick="toOpen('%E7%AC%AC%E4%B8%80%E7%AB%A0','afolder',12,'a','b','c',0,0,'d','folderenc')"></dt><dt onclick="toOpen('intro.pdf','pdf',13,'a','b','c',0,0,'d','fileenc')"></dt>`;
  const items=P.materials(html);assert.equal(items.length,2);assert.equal(items[0].name,'第一章');assert.equal(items[0].folder,true);assert.equal(items[0].enc,'folderenc');assert.equal(items[1].dataId,'13');
});
test('章节和 iframe JSON 去重且保留原名',()=>{
  const id='a'.repeat(32);const html=`<div class="chapter_item" id="cur123"><span class="clicktitle">第一章</span></div><iframe data='{"objectid":"${id}","name":"课件.pptx","type":"document"}'></iframe><script>var x={"objectid":"${id}"}</script>`;
  assert.deepEqual(P.chapters(html),[{id:'123',name:'第一章'}]);assert.equal(P.attachments(html).length,1);assert.equal(P.attachments(html)[0].name,'课件.pptx');
});
test('Windows 路径、保留名、文件扩展名和恶意域名',()=>{
  assert.equal(P.safeName('../CON'),'.._CON');assert.equal(P.safeName('CON.txt'),'_CON.txt');assert.equal(P.safeName('a/b\\c:?. '),'a_b_c__');assert.equal(P.fileName('第一章',"attachment; filename*=UTF-8''abc.pptx"),'第一章.pptx');
  assert.throws(()=>checkURL('https://chaoxing.com.evil.test/a'));assert.throws(()=>checkURL('http://127.0.0.1/a'));assert.equal(checkURL('https://d0.cldisk.com/a'),'https://d0.cldisk.com/a');
  assert.equal(checkURL('http://d0.cldisk.com/a'),'https://d0.cldisk.com/a');
});
test('带域作用域 Cookie 跳转，拒绝跳转到本机',async()=>{
  const seen=[],context={cookies:async u=>[{name:'scope',value:new URL(u).hostname}]};
  const response=await fetchFile('https://mooc1.chaoxing.com/a',context,new AbortController().signal,async(u,o)=>{seen.push([u,o.headers.Cookie]);return seen.length===1?new Response(null,{status:302,headers:{location:'https://d0.cldisk.com/b'}}):new Response('abc');});
  assert.equal(await response.text(),'abc');assert.match(seen[1][1],/d0.cldisk.com/);
  await assert.rejects(()=>fetchFile('https://mooc1.chaoxing.com/a',context,new AbortController().signal,async()=>new Response(null,{status:302,headers:{location:'https://127.0.0.1/'}})),/资源域名/);
});
test('下载完整文件、重复文件不覆盖、错误响应不落盘、取消清理临时文件',async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'xuexi-test-'));
  const course={name:'课程'},item={folder:'章节/第一章'},choice={name:'课件.pdf',type:'pdf'},controller=new AbortController();
  try{
    const payload=Buffer.from('%PDF-1.7\n'+'x'.repeat(10000));
    const a={},b={};for(const task of [a,b])await saveResponse(new Response(payload,{headers:{'content-length':payload.length,'content-type':'application/pdf'}}),root,course,item,choice,task,controller.signal,()=>{});
    assert.notEqual(a.path,b.path);assert.deepEqual(await fs.readFile(a.path),payload);assert.equal(a.received,payload.length);
    await assert.rejects(()=>saveResponse(new Response('无权限下载'),root,course,item,choice,{},controller.signal,()=>{}),/错误信息/);
    await assert.rejects(()=>saveResponse(new Response('<html>login</html>',{headers:{'content-type':'text/html'}}),root,course,item,choice,{},controller.signal,()=>{}),/登录页/);
    const aborted=new AbortController();aborted.abort();await assert.rejects(()=>saveResponse(new Response(payload),root,course,item,choice,{},aborted.signal,()=>{}));
    const files=await fs.readdir(path.dirname(a.path));assert.equal(files.length,2);assert.equal(files.some(f=>f.endsWith('.part')),false);
  }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('队列去重，失败与取消可重试',async()=>{
  const item={id:'x',courseId:'c',name:'x.pdf',folder:'资料'},course={name:'课'};
  const q=new DownloadQueue({},()=>course,id=>id==='x'?item:null,'unused',()=>{});q.running=true;q.workers=3;
  assert.equal(q.enqueue(['x','x']),1);assert.equal(q.enqueue(['x']),0);q.cancel();assert.equal(q.tasks[0].status,'cancelled');q.retry(q.tasks[0].id);assert.equal(q.tasks[0].status,'waiting');assert.throws(()=>q.enqueue(['unknown']));
});
test('未声明 Accept-Ranges 的 CDN 分段并发、校验拼接与整文件回退',async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'xuexi-range-')),payload=Buffer.alloc(9*1024*1024,42);payload.write('%PDF-1.7\n');
  const context={cookies:async()=>[]},choice={url:'https://d0.cldisk.com/file',name:'大文件.pdf',type:'pdf'},course={name:'课'},item={folder:'资料'};
  let active=0,maxActive=0,ranges=0;
  const fetcher=async(_url,options)=>{
    const range=options.headers.Range;
    if(!range)return new Response(payload,{headers:{'content-length':String(payload.length),'content-type':'application/pdf'}});
    const [,start,end]=range.match(/bytes=(\d+)-(\d+)/);ranges++;active++;maxActive=Math.max(maxActive,active);await new Promise(r=>setTimeout(r,10));active--;
    return new Response(payload.subarray(Number(start),Number(end)+1),{status:206,headers:{'content-range':`bytes ${start}-${end}/${payload.length}`}});
  };
  try{
    const task={};await transfer(choice,context,root,course,item,task,new AbortController().signal,()=>{},fetcher);assert.equal(ranges,4);assert.ok(maxActive>1);assert.deepEqual(await fs.readFile(task.path),payload);
    const fallback={};await transfer(choice,context,root,course,item,fallback,new AbortController().signal,()=>{},async()=>new Response(payload,{headers:{'content-length':String(payload.length)}}));assert.deepEqual(await fs.readFile(fallback.path),payload);assert.notEqual(task.path,fallback.path);
    assert.equal((await fs.readdir(root)).some(f=>f.startsWith('.xuexi-parts')),false);
  }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('Windows 加密会话可往返且落盘不含明文', {skip:process.platform!=='win32'},async()=>{
  const store=require('../lib/session-store'),root=await fs.mkdtemp(path.join(os.tmpdir(),'xuexi-session-')),file=path.join(root,'session.dpapi'),cookies=[{name:'test-cookie',value:'fake-value-not-a-secret'}];
  try{await store.save(file,cookies);assert.deepEqual(await store.load(file),cookies);assert.equal((await fs.readFile(file)).includes(Buffer.from(cookies[0].value)),false);}finally{await fs.rm(root,{recursive:true,force:true});}
});
test('下载期间新加入的任务立即使用空闲并发槽',async()=>{
  const q=new DownloadQueue({},()=>({name:'课'}),id=>({id,name:id,courseId:'c',folder:'资料'}),'unused',()=>{});
  let finish;const gate=new Promise(r=>finish=r);let active=0;
  q.worker=async()=>{const t=q.tasks.find(t=>t.status==='waiting');if(t){t.status='downloading';active++;await gate;t.status='done';}};
  q.enqueue(['a']);q.enqueue(['b']);assert.equal(active,2);assert.equal(q.workers,2);finish();await new Promise(r=>setTimeout(r,10));assert.equal(q.running,false);assert.equal(q.tasks.filter(t=>t.status==='done').length,2);
});
test('目录记录保留空文件夹、教师课件入口和原始顺序',async()=>{
  const {Chaoxing}=require('../lib/chaoxing'),folders=[],files=[],client=new Chaoxing('unused',()=>{});
  client.text=async target=>{
    const u=new URL(target);
    if(u.pathname.includes('stu-datalist'))return u.searchParams.has('dataId')?'<div class="dataBody">暂无资料</div>':`<script id="stu-tch-courseware" type="text/x-jqote-template"></script><dt onclick="toOpen('课堂PPT','afolder',12,'a','b','c',0,0,'d','folderenc')"></dt>`;
    if(u.pathname.includes('getStudentCourseWareList'))return JSON.stringify({result:1,data:{allCount:0,list:[]}});
    if(u.pathname.includes('studentcourse'))return '<div id="cur30" title="第一章"></div>';
    if(u.pathname.includes('/knowledge/cards'))return '';
    throw Error('意外的网络请求');
  };
  const warnings=await client.scan({id:'c',courseid:'1',clazzid:'2',cpi:'3',host:'mooc2-ans.chaoxing.com',url:'https://mooc2-ans.chaoxing.com/'},f=>files.push(f),new AbortController().signal,f=>folders.push(f));
  assert.deepEqual(warnings,[]);assert.deepEqual(files,[]);assert.deepEqual(folders.map(f=>f.path),['资料/教师课件','资料/课堂PPT','章节/第一章']);assert.equal(folders[0].order,-1);
});
test('记录上限清理旧的结束任务，保护下载和等待任务',()=>{
  const q=new DownloadQueue({},()=>null,()=>null,'unused',()=>{});
  q.tasks=[{id:'old',status:'done',created:1},{id:'failed',status:'failed',created:2},{id:'active',status:'downloading',created:0},{id:'waiting',status:'waiting',created:0},{id:'new',status:'done',created:3}];
  assert.equal(q.setHistoryLimit(3),2);assert.deepEqual(q.tasks.map(t=>t.id),['active','waiting','new']);
  q.setHistoryLimit(1);assert.deepEqual(q.tasks.map(t=>t.id),['active','waiting']);assert.equal(q.tasks.length,2);
  q.tasks[0].status='done';q.trimHistory();assert.deepEqual(q.tasks.map(t=>t.id),['waiting']);assert.throws(()=>q.setHistoryLimit(0));assert.throws(()=>q.setHistoryLimit(1.5));
});
test('清除失效和完成记录、逐条删除并中止活动任务',()=>{
  const q=new DownloadQueue({},()=>null,()=>null,'unused',()=>{}),abort=new AbortController();
  q.tasks=[{id:'done',status:'done',path:'保留文件'},{id:'failed',status:'failed'},{id:'cancelled',status:'cancelled'},{id:'active',status:'downloading'},{id:'waiting',status:'waiting'}];q.controllers.set('active',abort);
  assert.equal(q.clearRecords('invalid'),2);assert.deepEqual(q.tasks.map(t=>t.id),['done','active','waiting']);assert.equal(q.clearRecords('completed'),1);assert.equal(q.remove('active'),1);assert.equal(abort.signal.aborted,true);assert.equal(q.remove('waiting'),1);assert.equal(q.tasks.length,0);assert.equal(q.remove('unknown'),0);assert.throws(()=>q.clearRecords('everything'));
});
test('后台无窗口，失效时单独弹出登录，登录后后台继续工作',{skip:process.platform!=='win32'},async()=>{
  const {chromium}=require('playwright-core'),{Chaoxing}=require('../lib/chaoxing'),{EventEmitter}=require('node:events');
  const original=chromium.launchPersistentContext,root=await fs.mkdtemp(path.join(os.tmpdir(),'xuexi-background-')),launched=[];
  chromium.launchPersistentContext=async(profile,options)=>{
    const c=new EventEmitter();c.cookieList=[];c.cookies=async()=>c.cookieList;c.addCookies=async cookies=>{c.cookieList=cookies;};c.close=async()=>{c.closed=true;c.emit('close');};c.page={goto:async target=>{c.target=target;},bringToFront:async()=>{}};c.pages=()=>[c.page];
    c.request={get:async()=>({text:async()=>'<title>用户登录</title>',url:()=> 'https://passport2.chaoxing.com/login',ok:()=>true,dispose:async()=>{}})};
    launched.push({profile,options,context:c});return c;
  };
  const client=new Chaoxing(path.join(root,'browser'),()=>{});let popups=0;client.onLoginRequired=()=>popups++;
  try{
    const background=await client.browser();assert.equal(launched[0].options.headless,true);assert.equal(await client.browser(),background);assert.equal(launched.length,1);
    await assert.rejects(()=>client.text('https://mooc2-ans.chaoxing.com/test'),/登录已失效/);assert.equal(launched.length,2);assert.equal(launched[1].options.headless,false);assert.notEqual(launched[0].profile,launched[1].profile);assert.equal(popups,1);assert.equal(background.closed,undefined);
    await assert.rejects(()=>client.text('https://mooc2-ans.chaoxing.com/test'),/登录已失效/);assert.equal(launched.length,2);assert.equal(popups,1);
    client.loginContext.cookieList=[{name:'_uid',value:'fake-session',domain:'.chaoxing.com',path:'/'}];await client.finishLogin();assert.equal(client.loginContext,null);assert.equal(launched[1].context.closed,true);assert.equal(background.cookieList[0].value,'fake-session');assert.equal(background.closed,undefined);
  }finally{await client.close();chromium.launchPersistentContext=original;await fs.rm(root,{recursive:true,force:true});}
});
test('下载目录开关控制实际落盘，新任务记录加入时的开关状态',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'xuexi-layout-')),course={name:'课程'},item={folder:'资料/课堂PPT'},choice={name:'文件.pdf',type:'pdf'};
 try{const flat={preserveStructure:false},tree={preserveStructure:true};for(const task of [flat,tree])await saveResponse(new Response('%PDF-1.7\ncontent'),root,course,item,choice,task,new AbortController().signal,()=>{});assert.equal(path.dirname(flat.path),root);assert.equal(path.dirname(tree.path),path.join(root,'课程','资料','课堂PPT'));
 const q=new DownloadQueue({},()=>course,id=>({...item,id,name:id+'.pdf',courseId:'c'}),root,()=>{});q.workers=3;q.enqueue(['a']);q.preserveStructure=true;q.enqueue(['b']);assert.equal(q.tasks[0].preserveStructure,false);assert.equal(q.tasks[1].preserveStructure,true);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('旧章节缓存中的 I/O 是一个名称；保存和新扫描均保留真实层级',async()=>{
 const Paths=require('../public/paths'),root=await fs.mkdtemp(path.join(os.tmpdir(),'xuexi-slash-'));
 try{
   const legacy={source:'章节',folder:'章节/实验六 i/o'};assert.deepEqual(Paths.parts(legacy),['章节','实验六 i/o']);assert.deepEqual(Paths.parts({source:'章节',path:'章节/实验六 i/o'},'path'),['章节','实验六 i/o']);
   const explicit={folder:'资料/I/O/讲义',folderParts:['资料','I/O','讲义']};assert.deepEqual(Paths.parts(explicit),['资料','I/O','讲义']);assert.equal(Paths.within(['资料','I/O'],['资料','I']),false);
   const task={preserveStructure:true};await saveResponse(new Response('%PDF-1.7\ncontent'),root,{name:'Java'},legacy,{name:'实验六.pdf',type:'pdf'},task,new AbortController().signal,()=>{});assert.equal(path.dirname(task.path),path.join(root,'Java','章节','实验六 i_o'));assert.equal((await fs.readdir(path.join(root,'Java','章节'))).length,1);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('账号昵称和头像来自实际账号节点，不从缓存猜测身份',async()=>{
 const profile=P.accountProfile('<html><body><h3 aria-label="账号：测试昵称"></h3><img class="icon-head" src="http://photo.chaoxing.com/p/test_80"></body></html>');assert.equal(profile.name,'测试昵称');assert.equal(profile.loggedIn,true);assert.equal(profile.avatarURL,'https://photo.chaoxing.com/p/test_80');assert.throws(()=>P.accountProfile('<html><body>登录</body></html>'),/未能读取/);
 const external=P.accountProfile('<h3 aria-label="账号：用户"></h3><img class="icon-head" src="https://evil.test/avatar.jpg">');assert.equal(external.avatarURL,'');
 const {Chaoxing}=require('../lib/chaoxing'),client=new Chaoxing('test-profile',()=>{});client.text=async target=>{assert.equal(target,'https://i.chaoxing.com/base');return '<h3 aria-label="账号：接口测试"></h3>';};assert.equal(typeof client.readProfile,'function');assert.equal((await client.readProfile()).name,'接口测试');assert.equal(client.profile,'test-profile');
});
