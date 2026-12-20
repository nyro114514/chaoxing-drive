'use strict';
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {Readable,Transform} = require('node:stream');
const {pipeline} = require('node:stream/promises');
const https = require('node:https');
const {safeName,fileName} = require('./parse');
const Paths=require('../public/paths');
function checkURL(raw) {
  const u=new URL(raw);
  if(!['https:','http:'].includes(u.protocol) || u.username || u.password || !/(^|\.)(chaoxing\.com|cldisk\.com|edu\.cn|myqcloud\.com|chaoxingv\.com)$/.test(u.hostname))throw Error('下载地址不是受支持的学习通资源域名');
  // 官方旧接口仍返回 HTTP CDN 地址；同域升级至 HTTPS，保留原文件。
  u.protocol='https:';
  return u.href;
}
function networkFetch(target,options){
  return new Promise((resolve,reject)=>{
    const request=https.get(target,{headers:options.headers,signal:options.signal},response=>{
      const headers=new Headers();for(const [key,value] of Object.entries(response.headers))if(value!==undefined)headers.set(key,Array.isArray(value)?value.join(', '):value);
      resolve(new Response(Readable.toWeb(response),{status:response.statusCode,headers}));
    });
    request.on('error',reject);
  });
}
async function fetchFile(target, context, signal, fetcher=networkFetch,extraHeaders={}) {
  let current=checkURL(target);
  for(let n=0;n<12;n++) {
    const cookies=await context.cookies(current);
    const r=await fetcher(current,{redirect:'manual',signal,headers:{Cookie:cookies.map(c=>`${c.name}=${c.value}`).join('; '),Referer:'https://pan-yz.chaoxing.com/','Accept-Encoding':'identity','User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36',...extraHeaders}});
    if(r.status>=300 && r.status<400) {
      const loc=r.headers.get('location'); await r.body?.cancel();
      if(!loc)throw Error('下载跳转缺少地址');current=checkURL(new URL(loc,current).href);continue;
    }
    if(!r.ok){await r.body?.cancel();throw Error(`下载返回 HTTP ${r.status}，请重新登录或确认下载权限`);}
    if(/application\/json/i.test(r.headers.get('content-type') || '')){
      const reader=r.body.getReader();let text='',size=0;
      try{for(;;){const chunk=await reader.read();if(chunk.done)break;size+=chunk.value.length;if(size>65536)throw Error('平台返回异常的下载响应');text+=Buffer.from(chunk.value).toString('utf8');}}finally{await reader.cancel();}
      let data;try{data=JSON.parse(text);}catch{throw Error('平台下载响应格式异常');}
      const next=data.url || data.download || data.data?.url;
      if(typeof next==='string'){current=checkURL(new URL(next,current).href);continue;}
      const message=[data.msg,data.message,data.errorMsg,data.error].find(v=>typeof v==='string');
      throw Error(message?'平台提示：'+message.replace(/https?:\/\/\S+/g,'[资源地址]').slice(0,150):'平台没有提供下载地址，请确认下载权限');
    }
    r.resolvedURL=current;return r;
  }
  throw Error('下载跳转次数过多');
}
async function transfer(choice,context,root,course,item,task,signal,onProgress,fetcher=networkFetch){
  let response=await fetchFile(choice.url,context,signal,fetcher);
  const total=Number(response.headers.get('content-length')) || 0;
  if(total<8*1024*1024 || response.headers.get('content-encoding'))return saveResponse(response,root,course,item,choice,task,signal,onProgress);
  const finalURL=response.resolvedURL,headers=new Headers(response.headers);
  await response.body.cancel();
  const segmentDir=path.join(root,'.xuexi-parts-'+randomUUID());await fsp.mkdir(segmentDir,{recursive:true});
  const ranges=4,length=Math.ceil(total/ranges),counts=Array(ranges).fill(0),paths=[];
  const local=new AbortController(),combined=AbortSignal.any([signal,local.signal]);
  task.total=total;task.received=0;task.connections=ranges;
  try{
    const jobs=Array.from({length:ranges},(_,i)=>(async()=>{
      const begin=i*length,end=Math.min(total-1,begin+length-1),file=path.join(segmentDir,String(i));paths[i]=file;
      try{
        for(let attempt=0;attempt<2;attempt++){
          combined.throwIfAborted();counts[i]=0;
          const r=await fetchFile(finalURL,context,combined,fetcher,{Range:`bytes=${begin}-${end}`});
          if(r.status!==206 || r.headers.get('content-range')!==`bytes ${begin}-${end}/${total}`){await r.body.cancel();throw Error('资源服务器未正确响应分段请求');}
          try{
            const meter=new Transform({transform(chunk,_e,cb){counts[i]+=chunk.length;task.received=counts.reduce((a,b)=>a+b,0);onProgress();cb(null,chunk);}});
            await pipeline(Readable.fromWeb(r.body),meter,fs.createWriteStream(file),{signal:combined});
            if(counts[i]!==end-begin+1)throw Error('分段传输不完整');return;
          }catch(e){if(combined.aborted||attempt===1)throw e;}
        }
      }catch(e){local.abort(e);throw e;}
    })());
    const results=await Promise.allSettled(jobs);const failure=results.find(r=>r.status==='rejected');
    if(failure)throw failure.reason;
    async function* chunks(){for(const file of paths)for await(const chunk of fs.createReadStream(file))yield chunk;}
    response=new Response(Readable.toWeb(Readable.from(chunks())),{headers});
    task.connections=0;
    return await saveResponse(response,root,course,item,choice,task,signal,onProgress);
  }catch(e){
    signal.throwIfAborted();task.connections=1;task.received=0;
    // 不支持正确 Range 的服务器自动退回普通下载。
    response=await fetchFile(choice.url,context,signal,fetcher);return await saveResponse(response,root,course,item,choice,task,signal,onProgress);
  }finally{await fsp.rm(segmentDir,{recursive:true,force:true});}
}
async function saveResponse(response,root,course,item,choice,task,signal,onProgress) {
  const dir=task.preserveStructure===false?root:path.join(root,safeName(course.name),...Paths.parts(item).map(s=>safeName(s)));
  await fsp.mkdir(dir,{recursive:true});
  const filename=fileName(choice.name,response.headers.get('content-disposition') || '',choice.type);
  const tmp=path.join(dir,'.'+randomUUID()+'.part');
  const type=response.headers.get('content-type') || '';
  if(/text\/html|application\/json/i.test(type)){await response.body?.cancel();throw Error('平台返回了登录页或错误信息，未保存为课件，请重新登录后重试');}
  task.received=0;task.total=Number(response.headers.get('content-length')) || 0;
  let preview=Buffer.alloc(0),last=0;
  const monitor=new Transform({transform(chunk,_enc,cb){
    if(preview.length<512)preview=Buffer.concat([preview,chunk.subarray(0,512-preview.length)]);
    task.received+=chunk.length;
    if(Date.now()-last>200){onProgress();last=Date.now();}
    cb(null,chunk);
  }});
  try {
    await pipeline(Readable.fromWeb(response.body),monitor,fs.createWriteStream(tmp,{flags:'wx'}),{signal});
    if(!task.received)throw Error('平台返回空文件');
    if(/^\s*(?:<!doctype\s+html|<html|<script|\{"(?:error|status|result)"|无效的参数|无权限|请先登录|下载失败|error\b)/i.test(preview.toString('utf8')))throw Error('平台返回错误信息，未保存为课件，请确认登录和下载权限');
    if(task.total && !response.headers.get('content-encoding') && task.received!==task.total)throw Error('文件传输不完整，请重试');
    let dest=path.join(dir,filename),n=2;
    const ext=path.extname(filename),stem=filename.slice(0,filename.length-ext.length);
    // 使用硬链接进行原子占位，绝不覆盖已有文件。
    for(;;){try{await fsp.link(tmp,dest);break;}catch(e){if(e.code!=='EEXIST')throw e;dest=path.join(dir,`${stem} (${n++})${ext}`);}}
    task.path=dest;task.name=path.basename(dest);return dest;
  } finally {await fsp.rm(tmp,{force:true});}
}
class DownloadQueue {
  constructor(client,getCourse,getItem,root,onChange) {Object.assign(this,{client,getCourse,getItem,root,onChange});this.tasks=[];this.running=false;this.workers=0;this.controllers=new Map();this.historyLimit=200;this.preserveStructure=false;}
  trimHistory(){
    const excess=this.tasks.length-this.historyLimit;if(excess<=0)return 0;
    const removable=this.tasks.filter(t=>!['waiting','downloading'].includes(t.status)).sort((a,b)=>(Number(a.created)||0)-(Number(b.created)||0)).slice(0,excess),ids=new Set(removable.map(t=>t.id));
    this.tasks=this.tasks.filter(t=>!ids.has(t.id));return ids.size;
  }
  setHistoryLimit(limit){if(!Number.isInteger(limit)||limit<1||limit>10000)throw Error('记录上限需要是 1–10000 的整数');this.historyLimit=limit;const count=this.trimHistory();this.onChange();return count;}
  clearRecords(kind){
    const statuses=kind==='invalid'?['failed','cancelled']:kind==='completed'?['done']:null;
    if(!statuses)throw Error('清理类型不正确');
    const before=this.tasks.length;this.tasks=this.tasks.filter(t=>!statuses.includes(t.status));this.onChange();return before-this.tasks.length;
  }
  remove(id){
    const task=this.tasks.find(t=>t.id===id);if(!task)return 0;
    this.controllers.get(id)?.abort(Error('已取消'));
    this.tasks=this.tasks.filter(t=>t.id!==id);this.onChange();return 1;
  }
  enqueue(ids,preserveStructure=this.preserveStructure) {
    if(!Array.isArray(ids)||ids.length>5000)throw Error('请选择 1–5000 个文件');
    if(typeof preserveStructure!=='boolean')throw Error('保留文件结构开关格式不正确');
    let count=0;
    for(const id of new Set(ids)) {
      const item=this.getItem(id);if(!item)throw Error('文件列表已变化，请重新扫描课程');
      if(this.tasks.some(t=>t.itemId===id&&['waiting','downloading'].includes(t.status)))continue;
      this.tasks.push({id:randomUUID(),itemId:id,name:item.name,folder:item.folder,folderParts:Paths.parts(item),course:this.getCourse(item.courseId).name,status:'waiting',received:0,total:0,created:Date.now(),root:this.root,preserveStructure});count++;
    }
    this.trimHistory();this.onChange();void this.run().catch(()=>{this.running=false;});return count;
  }
  async run() {
    while(this.workers<3 && this.tasks.some(t=>t.status==='waiting')){
      this.workers++;this.running=true;
      void this.worker().catch(()=>{}).finally(()=>{this.workers--;this.running=this.workers>0;if(this.tasks.some(t=>t.status==='waiting'))void this.run();});
    }
  }
  async worker(){
      for(;;) {
        const task=this.tasks.find(t=>t.status==='waiting');if(!task)break;
        const controller=new AbortController();this.controllers.set(task.id,controller);task.status='downloading';this.onChange();
        let idleTimer=setTimeout(()=>controller.abort(Error('网络超过 60 秒没有进展，请重试')),60000);
        let sampleTime=Date.now(),sampleBytes=0;
        task.speed=0;task.connections=1;
        const touch=()=>{clearTimeout(idleTimer);idleTimer=setTimeout(()=>controller.abort(Error('网络超过 60 秒没有进展，请重试')),60000);const now=Date.now();if(now-sampleTime>=700){task.speed=Math.max(0,(task.received-sampleBytes)*1000/(now-sampleTime));sampleTime=now;sampleBytes=task.received;this.onChange();}};
        try {
          const item=this.getItem(task.itemId),course=this.getCourse(item.courseId),context=await this.client.browser();
          const choices=await this.client.downloadCandidates(course,item);let last,done=false;
          for(const choice of choices) {
            controller.signal.throwIfAborted();
            try {await transfer(choice,context,task.root,course,item,task,controller.signal,touch);done=true;break;}
            catch(e){last=e;if(controller.signal.aborted)throw e;}
          }
          if(!done)throw last || Error('没有可用下载地址');task.status='done';task.error='';
        }catch(e){task.status=controller.signal.aborted&&controller.signal.reason?.message==='已取消'?'cancelled':'failed';task.error=controller.signal.reason?.message || e.message;}
        finally {task.speed=0;task.connections=0;clearTimeout(idleTimer);this.controllers.delete(task.id);this.trimHistory();this.onChange();}
      }
  }
  cancel(id) {const list=id?this.tasks.filter(t=>t.id===id):this.tasks;for(const t of list){if(t.status==='waiting'){t.status='cancelled';t.error='已取消';}this.controllers.get(t.id)?.abort(Error('已取消'));}this.trimHistory();this.onChange();}
  retry(id) {const t=this.tasks.find(t=>t.id===id);if(!t||!['failed','cancelled'].includes(t.status))return;if(!this.getItem(t.itemId))throw Error('重启后请先进入原课程重新扫描，再重试');t.status='waiting';t.error='';this.onChange();void this.run().catch(()=>{this.running=false;});}
}
module.exports={DownloadQueue,fetchFile,saveResponse,checkURL,transfer};
