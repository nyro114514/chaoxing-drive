'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {spawn}=require('node:child_process');
const {safeName}=require('./parse');
const {checkURL}=require('./download');
const EXT={'image/png':'.png','image/jpeg':'.jpg','image/gif':'.gif','image/webp':'.webp','image/svg+xml':'.svg','image/bmp':'.bmp','image/avif':'.avif','image/tiff':'.tiff'};
function imageMime(bytes,mime){
  if(EXT[mime])return mime;
  if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'image/png';
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
  if(/^GIF8[79]a$/.test(bytes.subarray(0,6).toString('ascii')))return 'image/gif';
  if(bytes.subarray(0,4).toString('ascii')==='RIFF'&&bytes.subarray(8,12).toString('ascii')==='WEBP')return 'image/webp';
  if(bytes.subarray(0,2).toString('ascii')==='BM')return 'image/bmp';
  if(/^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg(?:\s|>)/i.test(bytes.subarray(0,2048).toString('utf8')))return 'image/svg+xml';
  return mime;
}
async function getAsset(client,asset,cacheDir,signal){
  signal?.throwIfAborted();await fs.mkdir(cacheDir,{recursive:true});
  const metadata=path.join(cacheDir,asset.id+'.json');
  try{const info=JSON.parse(await fs.readFile(metadata,'utf8'));if(EXT[info.mime]===info.ext){const file=path.join(cacheDir,asset.id+info.ext);await fs.access(file);return {...info,file};}}catch{}
  let buffer,mime;
  if(asset.url.startsWith('data:image/')){
    const match=asset.url.match(/^data:(image\/[^;,]+);base64,([a-z0-9+/=\s]+)$/i);if(!match)throw Error('不支持的内嵌图片格式');mime=match[1].toLowerCase();buffer=Buffer.from(match[2],'base64');
  }else{
    const target=checkURL(asset.url),context=await client.browser();
    for(let attempt=0;attempt<2;attempt++){
      signal?.throwIfAborted();let r;
      try{
        r=await context.request.get(target,{timeout:35000,headers:{Referer:'https://mooc1.chaoxing.com/'}});
        if(!r.ok())throw Error('图片读取失败，HTTP '+r.status());mime=(r.headers()['content-type']||'').split(';')[0].trim().toLowerCase();
        if(Number(r.headers()['content-length'])>20*1024*1024)throw Error('单张图片超过 20 MB');
        buffer=await r.body();mime=imageMime(buffer,mime);if(!EXT[mime])throw Error('平台返回了非图片内容');break;
      }catch(e){if(attempt===1||signal?.aborted)throw e;await new Promise(resolve=>setTimeout(resolve,350));}
      finally{if(r)await r.dispose();}
    }
  }
  if(!EXT[mime]||!buffer?.length||buffer.length>20*1024*1024)throw Error('图片格式、大小或内容异常');signal?.throwIfAborted();
  const ext=EXT[mime],file=path.join(cacheDir,asset.id+ext),tmp=file+'.'+randomUUID()+'.tmp';await fs.writeFile(tmp,buffer);await fs.rename(tmp,file);
  const info={mime,ext,size:buffer.length};await fs.writeFile(metadata,JSON.stringify(info));return {...info,file};
}
function allText(question){return [question.context,question.stem,...question.options.map(o=>o.text),question.correctAnswer,question.studentAnswer,question.analysis].filter(Boolean).join('\n');}
function imageIds(assignments){const result=new Set();for(const a of assignments)for(const q of a.questions)for(const m of allText(q).matchAll(/\[\[图片:([a-f0-9]{24})\]\]/g))result.add(m[1]);return [...result];}
function renderExport(bank,assignments,assets){
  const replace=text=>String(text||'').replace(/\[\[图片:([a-f0-9]{24})\]\]/g,(_m,id)=>assets[id]?.path?`![${String(assets[id].alt||'题目图片').replace(/[\[\]\r\n]/g,' ')}](${assets[id].path})`:`[图片缺失：${assets[id]?.error||'页面未提供可读取的图片'}]`);
  const data={version:1,course:bank.courseName,exportedAt:new Date().toISOString(),source:'当前账号可访问的学习通已发布作业与随堂练习页面',warnings:[...(bank.warnings||[])],images:assets,assignments:assignments.map(a=>({...a,questions:a.questions.map(q=>({...q,context:replace(q.context),stem:replace(q.stem),options:q.options.map(o=>({...o,text:replace(o.text)})),correctAnswer:replace(q.correctAnswer),studentAnswer:replace(q.studentAnswer),analysis:replace(q.analysis)}))}))};
  const count=data.assignments.reduce((n,a)=>n+a.questions.length,0),homework=data.assignments.filter(a=>a.kind!=='practice').length,practice=data.assignments.filter(a=>a.kind==='practice').length,summary=[homework?`${homework} 份作业`:'',practice?`${practice} 个随堂练习`:''].filter(Boolean).join('、')||`${data.assignments.length} 项`,lines=[`# ${bank.courseName} · 作业与随堂练习题库`,'',`共 ${summary}，提取 ${count} 道题。`,'','图片保存在 images/ 中，请与本文件一起读取。我的作答仅是历史记录，不代表正确答案；未公开的答案不补填，随堂练习不提供答案时同样留空。',''];
  for(const warning of data.warnings)lines.push('> 读取提示：'+warning,'');
  let index=0;
  for(const a of data.assignments){
    lines.push(`## ${a.title}`,'',`类型：${a.kind==='practice'?'随堂练习':'作业'}；状态：${a.status}；已提取 ${a.questions.length} 道题。`,'');if(a.error)lines.push('> 读取提示：'+a.error,'');
    for(const q of a.questions){
      for(const warning of q.warnings||[])lines.push('> 题目提示：'+warning,'');
      lines.push(`### ${++index}. ${q.type}`,'');if(q.context)lines.push('**材料 / 上下文**',q.context,'');lines.push(q.stem,'');for(const o of q.options)lines.push(`${o.label}. ${o.text}`);if(q.options.length)lines.push('');
      lines.push('**正确答案**：'+(q.correctAnswer||'页面未公开'), '');if(q.studentAnswer)lines.push('**我的作答（不代表正确答案）**',q.studentAnswer,'');if(q.analysis)lines.push('**解析**',q.analysis,'');
    }
  }
  return {data,markdown:lines.join('\n')+'\n',questionCount:count};
}
function zipFolder(folder,destination,signal){
  return new Promise((resolve,reject)=>{
    const script="$ErrorActionPreference='Stop'; Compress-Archive -LiteralPath $env:XUEXI_EXPORT_SOURCE -DestinationPath $env:XUEXI_EXPORT_ZIP -CompressionLevel Optimal";
    const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,signal,env:{...process.env,XUEXI_EXPORT_SOURCE:folder,XUEXI_EXPORT_ZIP:destination},stdio:['ignore','ignore','pipe']});let error='';
    const timer=setTimeout(()=>{child.kill();reject(Error('题库压缩超时，已生成的 Markdown 和 JSON 仍保留在导出目录'));},180000);
    child.stderr.on('data',b=>{if(error.length<1500)error+=b.toString();});child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('close',code=>{clearTimeout(timer);if(code===0)resolve();else reject(Error('题库压缩失败，已生成的文件仍保留在导出目录。'+error.slice(0,150)));});
  });
}
async function exportBank(client,bank,ids,root,cacheDir,signal,notify){
  const selected=ids===undefined?bank.assignments:bank.assignments.filter(a=>ids.includes(a.id));if(!selected.length)throw Error('请先选择作业或随堂练习');
  if(!selected.some(a=>a.questions.length))throw Error('所选项目没有可导出的题目，请先读取题目并查看读取提示');
  const stamp=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date()).replace(/[ :]/g,'-');
  const name=safeName(bank.courseName).slice(0,50)+'-作业与随堂练习题库-'+stamp+'-'+randomUUID().slice(0,6),folder=path.join(root,'题库',name),imageDir=path.join(folder,'images');await fs.mkdir(imageDir,{recursive:true});
  const idsToFetch=imageIds(selected),assets={};let completed=0,totalBytes=0,next=0;
  await Promise.all(Array.from({length:3},async()=>{
    for(;;){
      const id=idsToFetch[next++];if(!id)return;signal.throwIfAborted();const asset=bank.resources[id];
      try{
        if(!asset)throw Error('图片元数据缺失');const saved=await getAsset(client,asset,cacheDir,signal);totalBytes+=saved.size;if(totalBytes>300*1024*1024)throw Error('本次图片总量超过 300 MB');
        const relative='images/'+id+saved.ext;await fs.copyFile(saved.file,path.join(folder,relative));assets[id]={path:relative,alt:asset.alt||'题目图片',mime:saved.mime};
      }catch(e){if(signal.aborted)throw e;assets[id]={path:null,alt:asset?.alt||'题目图片',error:String(e.message).split(/\r?\n/)[0].replace(/https?:\/\/\S+/g,'[图片地址]').slice(0,150)};}
      notify(`保存题目图片 ${++completed}/${idsToFetch.length}`);
    }
  }));
  signal.throwIfAborted();notify('正在写入 Markdown 和 JSON 题库…');const output=renderExport(bank,selected,assets);
  await fs.writeFile(path.join(folder,'题库.md'),output.markdown,'utf8');await fs.writeFile(path.join(folder,'题库.json'),JSON.stringify(output.data,null,2),'utf8');
  signal.throwIfAborted();notify('正在打包题库与图片…');const archive=folder+'.zip';await zipFolder(folder,archive,signal);
  return {folder,path:archive,assignments:selected.length,homework:selected.filter(a=>a.kind!=='practice').length,practice:selected.filter(a=>a.kind==='practice').length,questions:output.questionCount,images:idsToFetch.length,missingImages:Object.values(assets).filter(x=>!x.path).length};
}
module.exports={getAsset,imageIds,renderExport,exportBank,zipFolder};
