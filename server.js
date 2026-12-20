'use strict';
const http=require('node:http');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {spawn}=require('node:child_process');
const {Chaoxing}=require('./lib/chaoxing');
const {DownloadQueue}=require('./lib/download');
const {courseRef}=require('./lib/parse');
const {readHomeworkBank,publicBank,digest}=require('./lib/question-bank');
const {getAsset,exportBank}=require('./lib/bank-export');
const Paths=require('./public/paths');
const PORTABLE=require('node:fs').existsSync(path.join(__dirname,'portable.flag'));
const PORT=Number(process.env.XUEXI_PORT || (PORTABLE?18764:18763));
const DATA=PORTABLE?path.join(__dirname,'data'):(process.env.XUEXI_DATA || path.join(process.env.LOCALAPPDATA || os.homedir(),'XuexiDrive'));
const PUBLIC=path.join(__dirname,'public');
const courses=new Map(),items=new Map(),directories=new Map();
const banks=new Map(),assetCache=path.join(DATA,'question-assets');
let bankRevision=0,bankController=null,exportController=null;
let bankScan={running:false,courseId:'',message:'',completed:0,error:''},bankExport={running:false,courseId:'',message:'',result:null,error:''};
let accountProfile={loggedIn:false,name:'',avatarURL:'',avatarId:''},profileRead=null,profileEpoch=0;
let config={downloadDir:path.join(os.homedir(),'Downloads','学习通课件'),historyLimit:200,preserveStructure:false},scan={running:false,message:'',courseId:'',warnings:[]},controller=null,reading=false,loginWatch=null;
const client=new Chaoxing(path.join(DATA,'browser'),message=>{scan.message=message;});
client.onLoginRequired=()=>{profileEpoch++;accountProfile={loggedIn:false,name:'',avatarURL:'',avatarId:''};watchLogin();};
const queue=new DownloadQueue(client,id=>courses.get(id),id=>items.get(id),config.downloadDir,()=>scheduleSave());
let saveTimer,saveChain=Promise.resolve();
function scheduleSave(){clearTimeout(saveTimer);saveTimer=setTimeout(()=>{saveChain=saveChain.then(async()=>{
  const records={'history.json':queue.tasks,'catalog.json':{courses:[...courses.values()],files:[...items.values()],directories:[...directories.values()]},'question-banks.json':[...banks.values()]};
  for(const [name,value] of Object.entries(records)){const file=path.join(DATA,name);await fs.writeFile(file+'.tmp',JSON.stringify(value));await fs.rename(file+'.tmp',file);}
}).catch(()=>{});},400);}
function watchLogin(){
  clearInterval(loginWatch);let checks=0;
  loginWatch=setInterval(()=>{void(async()=>{
    if(++checks>240 || !client.loginContext){clearInterval(loginWatch);return;}
    if(reading)return;
    const cookies=await client.loginContext.cookies('https://i.chaoxing.com/');
    const landed=client.loginContext.pages().some(p=>/https:\/\/(?:i|mooc\d[^.]*|mooc2-ans)\.chaoxing\.com\//.test(p.url()) && !/login|passport/.test(p.url()));
    if(!landed || !cookies.some(c=>['_uid','UID','uf'].includes(c.name)))return;
    reading=true;
    try{await client.syncLogin();const list=await client.courses();for(const c of list)courses.set(c.id,c);await refreshProfile().catch(()=>{});await client.finishLogin();scheduleSave();clearInterval(loginWatch);}
    catch{/* 登录跳转尚未结束时，下次继续识别。 */}
    finally{reading=false;}
  })().catch(()=>{});},3000);
}
async function refreshProfile(){
  const epoch=profileEpoch;if(profileRead?.epoch===epoch)return profileRead.promise;
  const pending={epoch,promise:null};pending.promise=(async()=>{const info=await client.readProfile();if(profileEpoch===epoch)accountProfile={...info,avatarId:digest(info.avatarURL+'|'+Date.now())};return profileSnapshot();})();profileRead=pending;
  try{return await pending.promise;}finally{if(profileRead===pending)profileRead=null;}
}
function profileSnapshot(){return {loggedIn:accountProfile.loggedIn,name:accountProfile.name,avatar:accountProfile.loggedIn&&accountProfile.avatarURL?'/api/profile/avatar?v='+accountProfile.avatarId:''};}
function snapshot(){return {app:'XuexiDrive',version:'0.1.0',courses:[...courses.values()].map(({id,name,teacher,courseid})=>({id,name,teacher,courseid})),files:[...items.values()].map(({id,name,folder,folderParts,type,size,source,courseId})=>({id,name,folder,folderParts,type,size,source,courseId})),directories:[...directories.values()],scan,reading,tasks:queue.tasks,downloadDir:config.downloadDir,historyLimit:queue.historyLimit,preserveStructure:config.preserveStructure,browserOpen:!!client.context,loginOpen:!!client.loginContext,profile:profileSnapshot(),bankScan,bankExport,bankRevision,banks:[...banks.values()].map(b=>({courseId:b.courseId,assignments:b.assignments.length,questions:b.assignments.reduce((n,a)=>n+a.questions.length,0),updatedAt:b.updatedAt}))};}
function json(res,status,value){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value));}
async function body(req){let text='';for await(const chunk of req){text+=chunk;if(text.length>1000000)throw Error('请求过大');}return text?JSON.parse(text):{};}
function openLocal(target,select=false){
  return new Promise((resolve,reject)=>{
    if(process.platform!=='win32')return reject(Error('仅支持在 Windows 上打开文件夹'));
    const explorer=path.join(process.env.SystemRoot || process.env.windir || 'C:\\Windows','explorer.exe');
    const child=spawn(explorer,select?['/select,',target]:[target],{stdio:'ignore'});
    child.once('error',e=>reject(Error('无法打开资源管理器：'+e.message)));
    child.once('spawn',()=>{child.unref();resolve();});
  });
}
async function route(req,res){
  if(req.headers.host!==`127.0.0.1:${PORT}`)return json(res,403,{error:'访问地址不正确'});
  const u=new URL(req.url,`http://127.0.0.1:${PORT}`);
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  if(u.pathname.startsWith('/api/')) {
    const imageRequest=['/api/bank/image','/api/profile/avatar'].includes(u.pathname)&&req.method==='GET'&&req.headers['sec-fetch-site']==='same-origin'&&req.headers['sec-fetch-dest']==='image';
    if((req.headers['x-xuexi-drive']!=='1'&&!imageRequest) || (req.headers.origin && req.headers.origin!==`http://127.0.0.1:${PORT}`))return json(res,403,{error:'仅允许本机应用页面访问'});
    if(u.pathname==='/api/state' && req.method==='GET')return json(res,200,snapshot());
    if(u.pathname==='/api/profile'&&req.method==='GET')return json(res,200,profileSnapshot());
    if(u.pathname==='/api/profile/avatar'&&req.method==='GET'){
      if(!accountProfile.loggedIn||!accountProfile.avatarURL)return json(res,404,{error:'尚未读取到账号头像'});
      const info=await getAsset(client,{id:accountProfile.avatarId,url:accountProfile.avatarURL,alt:'账号头像'},path.join(DATA,'profile-assets'));res.setHeader('Content-Type',info.mime);res.setHeader('Cache-Control','private, max-age=3600');res.setHeader('Cross-Origin-Resource-Policy','same-origin');return res.end(await fs.readFile(info.file));
    }
    if(u.pathname==='/api/bank'&&req.method==='GET')return json(res,200,{bank:publicBank(banks.get(u.searchParams.get('courseId')))});
    if(u.pathname==='/api/bank/image'&&req.method==='GET'){
      const asset=banks.get(u.searchParams.get('courseId'))?.resources?.[u.searchParams.get('assetId')];if(!asset)return json(res,404,{error:'题目图片不存在，请重新读取作业'});
      const info=await getAsset(client,asset,assetCache);res.setHeader('Content-Type',info.mime);res.setHeader('Cache-Control','private, max-age=86400');res.setHeader('Cross-Origin-Resource-Policy','same-origin');return res.end(await fs.readFile(info.file));
    }
    if(req.method!=='POST')return json(res,405,{error:'请求方法不正确'});
    const b=await body(req);
    switch(u.pathname){
      case '/api/login':return json(res,200,await client.login());
      case '/api/courses': {
        if(reading)throw Error('课程正在读取，请稍候');reading=true;
        try{const list=await client.courses();for(const c of list)courses.set(c.id,c);await refreshProfile().catch(()=>{});scheduleSave();return json(res,200,{count:list.length});}finally{reading=false;}
      }
      case '/api/profile/refresh':return json(res,200,await refreshProfile());
      case '/api/import': {const c=courseRef(String(b.url || ''));const old=courses.get(c.id);courses.set(c.id,{...c,...old,name:old?.name || String(b.name || c.name).slice(0,100)});scheduleSave();return json(res,200,{id:c.id});}
      case '/api/scan': {
        if(scan.running)throw Error('已有课程正在扫描，请先等待或停止扫描');
        const c=courses.get(b.id);if(!c)throw Error('课程不存在，请先读取课程');
        for(const item of items.values())if(item.courseId===c.id && !queue.tasks.some(t=>t.itemId===item.id && ['waiting','downloading'].includes(t.status)))items.delete(item.id);
        for(const folder of directories.values())if(folder.courseId===c.id)directories.delete(folder.id);
        controller=new AbortController();const signal=controller.signal;
        scan={running:true,courseId:c.id,message:'准备扫描…',warnings:[]};
        void client.scan(c,item=>{items.set(item.id,item);scheduleSave();},signal,folder=>{directories.set(folder.id,folder);scheduleSave();}).then(warnings=>{scan.warnings=warnings.map(w=>cleanError({message:w}));scan.message=warnings.length?'扫描完成，部分位置需要检查':'扫描完成';}).catch(e=>{scan.message=signal.aborted?'扫描已停止':cleanError(e);scan.warnings.push(scan.message);}).finally(()=>{scan.running=false;controller=null;scheduleSave();});
        return json(res,200,{ok:true});
      }
      case '/api/scan/cancel':controller?.abort(Error('扫描已停止'));return json(res,200,{ok:true});
      case '/api/download':return json(res,200,{count:queue.enqueue(b.ids,b.preserveStructure ?? config.preserveStructure)});
      case '/api/cancel':queue.cancel(b.id);return json(res,200,{ok:true});
      case '/api/retry':queue.retry(b.id);return json(res,200,{ok:true});
      case '/api/tasks/clear':return json(res,200,{count:queue.clearRecords(b.kind)});
      case '/api/tasks/delete':return json(res,200,{count:queue.remove(b.id)});
      case '/api/bank/read':{
        if(bankScan.running)throw Error('已有课程正在读取作业，请稍候或停止读取');if(bankExport.running)throw Error('题库正在导出，请等待导出完成');
        const c=courses.get(b.id);if(!c)throw Error('请先选择课程');
        bankController=new AbortController();const signal=bankController.signal;
        bankScan={running:true,courseId:c.id,message:'准备读取作业与随堂练习…',completed:0,error:''};
        const interim={version:1,courseId:c.id,courseName:c.name,updatedAt:new Date().toISOString(),assignments:[],resources:{},warnings:[]};
        void readHomeworkBank(client,c,signal,message=>{bankScan.message=message;},(assignment,resources)=>{interim.assignments.push(assignment);interim.resources=resources;banks.set(c.id,interim);bankScan.completed=interim.assignments.length;bankRevision++;scheduleSave();}).then(bank=>{banks.set(c.id,bank);bankRevision++;const hw=bank.assignments.filter(a=>a.kind!=='practice').length,pr=bank.assignments.filter(a=>a.kind==='practice').length;bankScan.message=`已读取 ${[hw?`${hw} 份作业`:'',pr?`${pr} 个随堂练习`:''].filter(Boolean).join('、')||'0 项'}，${bank.assignments.reduce((n,a)=>n+a.questions.length,0)} 道题`;scheduleSave();}).catch(e=>{bankScan.error=signal.aborted?'作业读取已停止':cleanError(e);bankScan.message=bankScan.error;}).finally(()=>{bankScan.running=false;bankController=null;scheduleSave();});
        return json(res,200,{ok:true});
      }
      case '/api/bank/cancel':bankController?.abort(Error('作业读取已停止'));return json(res,200,{ok:true});
      case '/api/bank/export':{
        if(bankExport.running||bankScan.running)throw Error('请等待当前题库读取或导出完成');const bank=banks.get(b.id);if(!bank)throw Error('请先读取课程作业');
        if(b.assignmentIds!==undefined&&(!Array.isArray(b.assignmentIds)||b.assignmentIds.length>5000||b.assignmentIds.some(id=>typeof id!=='string')))throw Error('作业或随堂练习选择参数不正确');
        exportController=new AbortController();const signal=exportController.signal;
        bankExport={running:true,courseId:b.id,message:'准备导出题库…',error:'',result:null};
        void exportBank(client,bank,b.assignmentIds,config.downloadDir,assetCache,signal,message=>{bankExport.message=message;}).then(result=>{bankExport.result=result;const kinds=[result.homework?`${result.homework} 份作业`:'',result.practice?`${result.practice} 个随堂练习`:''].filter(Boolean).join('、')||`${result.assignments} 项`;bankExport.message=`导出完成：${kinds}、${result.questions} 道题、${result.images} 张图片`+(result.missingImages?`，${result.missingImages} 张图片缺失，请查看题库内提示`:'');}).catch(e=>{bankExport.error=signal.aborted?'题库导出已停止':cleanError(e);bankExport.message=bankExport.error;}).finally(()=>{bankExport.running=false;exportController=null;});
        return json(res,200,{ok:true});
      }
      case '/api/bank/export/cancel':exportController?.abort(Error('题库导出已停止'));return json(res,200,{ok:true});
      case '/api/bank/export/open':{const result=bankExport.result;if(!result?.path)throw Error('题库尚未导出完成');await fs.access(result.path);await openLocal(result.path,true);return json(res,200,{ok:true});}
      case '/api/settings': {
        const downloadDir=b.downloadDir ?? config.downloadDir,historyLimit=b.historyLimit ?? config.historyLimit,preserveStructure=b.preserveStructure ?? config.preserveStructure;
        if(typeof downloadDir!=='string' || !path.isAbsolute(downloadDir) || downloadDir.startsWith('\\\\'))throw Error('请输入本机绝对路径，例如 D:\\课件');
        if(!Number.isInteger(historyLimit)||historyLimit<1||historyLimit>10000)throw Error('记录上限需要是 1–10000 的整数');
        if(typeof preserveStructure!=='boolean')throw Error('保留文件结构开关格式不正确');
        const dir=path.resolve(downloadDir);await fs.mkdir(dir,{recursive:true});await fs.access(dir,2);
        const next={downloadDir:dir,historyLimit,preserveStructure};await fs.writeFile(path.join(DATA,'config.json.tmp'),JSON.stringify(next));await fs.rename(path.join(DATA,'config.json.tmp'),path.join(DATA,'config.json'));
        config=next;queue.root=dir;queue.preserveStructure=preserveStructure;queue.setHistoryLimit(historyLimit);return json(res,200,config);
      }
      case '/api/open-folder':await fs.mkdir(config.downloadDir,{recursive:true});await openLocal(config.downloadDir);return json(res,200,{ok:true});
      case '/api/reveal': {const t=queue.tasks.find(t=>t.id===b.id && t.status==='done');if(!t?.path)throw Error('文件尚未下载完成');await fs.access(t.path);await openLocal(t.path,true);return json(res,200,{ok:true});}
      case '/api/logout': {
        if(scan.running || queue.running || reading||bankScan.running||bankExport.running)throw Error('请先停止扫描、下载和题库任务，再退出账号');
        profileEpoch++;
        clearInterval(loginWatch);await client.close();await fs.rm(path.join(DATA,'browser'),{recursive:true,force:true});await fs.rm(path.join(DATA,'browser-login'),{recursive:true,force:true});await fs.rm(path.join(DATA,'session.dpapi'),{force:true});courses.clear();items.clear();directories.clear();banks.clear();accountProfile={loggedIn:false,name:'',avatarURL:'',avatarId:''};bankRevision++;scheduleSave();return json(res,200,{ok:true});
      }
      case '/api/shutdown':json(res,200,{ok:true});setTimeout(()=>void shutdown(),200);return;
      default:return json(res,404,{error:'接口不存在'});
    }
  }
  if(req.method!=='GET')return json(res,405,{error:'请求方法不正确'});
  const files={'/':'index.html','/app.js':'app.js','/paths.js':'paths.js','/style.css':'style.css','/favicon.svg':'favicon.svg'};
  const file=files[u.pathname];if(!file){res.writeHead(404);return res.end();}
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type',{'html':'text/html; charset=utf-8','js':'text/javascript; charset=utf-8','css':'text/css; charset=utf-8','svg':'image/svg+xml'}[file.split('.').pop()]);
  res.end(await fs.readFile(path.join(PUBLIC,file)));
}
const server=http.createServer((req,res)=>{void route(req,res).catch(e=>{if(!res.headersSent)json(res,400,{error:cleanError(e)});else res.end();});});
function cleanError(e){return String(e.message || '操作失败').split(/\r?\n/)[0].replace(/https?:\/\/[^\s)]+/g,'[平台地址]').slice(0,450);}
let stopping=false;
async function shutdown(){if(stopping)return;stopping=true;clearInterval(loginWatch);controller?.abort();bankController?.abort();exportController?.abort();queue.cancel();await client.close().catch(()=>{});clearTimeout(saveTimer);await saveChain;await fs.writeFile(path.join(DATA,'history.json'),JSON.stringify(queue.tasks));await fs.writeFile(path.join(DATA,'question-banks.json'),JSON.stringify([...banks.values()]));server.close();process.exit(0);}
async function start(){
  await fs.mkdir(DATA,{recursive:true});
  try{const c=JSON.parse(await fs.readFile(path.join(DATA,'config.json'),'utf8'));if(typeof c.downloadDir==='string' && path.isAbsolute(c.downloadDir))config.downloadDir=c.downloadDir;if(Number.isInteger(c.historyLimit)&&c.historyLimit>=1&&c.historyLimit<=10000)config.historyLimit=c.historyLimit;if(typeof c.preserveStructure==='boolean')config.preserveStructure=c.preserveStructure;}catch{}
  queue.root=config.downloadDir;
  queue.preserveStructure=config.preserveStructure;
  try{const catalog=JSON.parse(await fs.readFile(path.join(DATA,'catalog.json'),'utf8'));if(Array.isArray(catalog.courses))for(const c of catalog.courses)courses.set(c.id,c);if(Array.isArray(catalog.files))for(const f of catalog.files)items.set(f.id,{...f,folderParts:Paths.parts(f)});if(Array.isArray(catalog.directories))for(const f of catalog.directories)directories.set(f.id,{...f,pathParts:Paths.parts(f,'path')});}catch{}
  try{const tasks=JSON.parse(await fs.readFile(path.join(DATA,'history.json'),'utf8'));if(Array.isArray(tasks))queue.tasks=tasks.map(t=>({...t,status:['waiting','downloading'].includes(t.status)?'cancelled':t.status,error:['waiting','downloading'].includes(t.status)?'上次程序已关闭，请重新扫描原课程后重试':t.error}));}catch{}
  try{const saved=JSON.parse(await fs.readFile(path.join(DATA,'question-banks.json'),'utf8'));if(Array.isArray(saved))for(const bank of saved)if(typeof bank.courseId==='string'&&Array.isArray(bank.assignments))banks.set(bank.courseId,bank);}catch{}
  queue.setHistoryLimit(config.historyLimit);
  server.listen(PORT,'127.0.0.1',()=>{console.log(`XuexiDrive http://127.0.0.1:${PORT}`);void fs.access(client.sessionFile).then(()=>refreshProfile()).catch(()=>{});});
  server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'端口已被占用，请打开已有的学习通课件库。':e.message);process.exit(1);});
}
process.on('SIGINT',()=>void shutdown());process.on('SIGTERM',()=>void shutdown());
void start().catch(e=>{console.error(cleanError(e));process.exit(1);});
