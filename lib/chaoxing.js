'use strict';
const {chromium} = require('playwright-core');
const fs = require('node:fs/promises');
const path = require('node:path');
const P = require('./parse');
const sessionStore=require('./session-store');
const MOOC = 'https://mooc2-ans.chaoxing.com';
const delay = ms => new Promise(r=>setTimeout(r,ms));
const url = (base, params) => `${base}?${new URLSearchParams(params)}`;
class Chaoxing {
  constructor(profile, notify) { this.profile=profile; this.notify=notify; this.context=null; this.loginContext=null; this.launching=null; this.loginLaunching=null; this.lastRequest=0; this.sessionFile=path.join(path.dirname(profile),'session.dpapi');this.saving=null; }
  async saveLogin(){
    if(this.saving)return this.saving;const context=this.loginContext||this.context;if(!context)return;
    this.saving=(async()=>{const cookies=await context.cookies();if(cookies.some(c=>c.name==='_uid'))await sessionStore.save(this.sessionFile,cookies);})();
    try{await this.saving;}finally{this.saving=null;}
  }
  async browser() {
    if (this.context) return this.context;
    if (this.launching) return this.launching;
    this.launching=(async()=>{
      await fs.mkdir(this.profile,{recursive:true});
      let last;
      for (const channel of ['msedge','chrome']) {
        try {
          const context=await chromium.launchPersistentContext(this.profile,{channel,headless:true,acceptDownloads:true,args:['--disable-blink-features=AutomationControlled']});
          this.context=context;
          try{const cookies=await sessionStore.load(this.sessionFile);if(Array.isArray(cookies))await context.addCookies(cookies);}catch{}
          const timer=setInterval(()=>{void this.saveLogin().catch(()=>{});},30000);
          context.on('close',()=>{clearInterval(timer);if(this.context===context)this.context=null;});
          return context;
        } catch (e) { last=e; }
      }
      throw Error('无法打开登录浏览器。请安装 Edge 或 Chrome，并关闭之前打开的学习通专用窗口后重试。'+(last?.message.includes('Singleton')?'（登录窗口已被占用）':''));
    })();
    try { return await this.launching; } finally { this.launching=null; }
  }
  async login(automatic=false,target='https://i.chaoxing.com/') {
    const parsed=new URL(target);if(parsed.protocol!=='https:'||!/(^|\.)chaoxing\.com$/.test(parsed.hostname))target='https://i.chaoxing.com/';
    if(this.loginLaunching)return this.loginLaunching;
    const existingWindow=!!this.loginContext;
    this.loginLaunching=(async()=>{
      let c=this.loginContext;
      if(!c){
        let last;
        for(const channel of ['msedge','chrome']){
          try{c=await chromium.launchPersistentContext(this.profile+'-login',{channel,headless:false,viewport:null,args:['--start-maximized','--disable-blink-features=AutomationControlled'],ignoreDefaultArgs:['--enable-automation']});break;}catch(e){last=e;}
        }
        if(!c)throw Error('无法打开学习通登录窗口，请确认已安装 Edge 或 Chrome。'+(last?.message.includes('Singleton')?'（登录窗口被占用）':''));
        this.loginContext=c;
        try{const cookies=this.context?await this.context.cookies():await sessionStore.load(this.sessionFile);if(Array.isArray(cookies))await c.addCookies(cookies);}catch{}
        const timer=setInterval(()=>{void this.saveLogin().catch(()=>{});},30000);
        c.on('close',()=>{clearInterval(timer);if(this.loginContext===c)this.loginContext=null;});
      }else if(automatic){const existing=c.pages()[0];if(existing)await existing.bringToFront();return;}
      const page=c.pages()[0]||await c.newPage();
      await page.goto(target,{waitUntil:'domcontentloaded',timeout:45000});await page.bringToFront();
    })();
    try{await this.loginLaunching;}finally{this.loginLaunching=null;}
    if(!automatic||!existingWindow)this.onLoginRequired?.();
    return {message:'在学习通窗口扫码或输入账号密码，登录完成后会自动识别课程；也可回到这里点“读取课程”。'};
  }
  async syncLogin(){
    if(!this.loginContext)return;
    const cookies=await this.loginContext.cookies(),context=await this.browser();await context.addCookies(cookies);await this.saveLogin();
  }
  async finishLogin(){
    if(!this.loginContext)return;await this.syncLogin();const context=this.loginContext;this.loginContext=null;await context.close();
  }
  async text(target, referer='https://i.chaoxing.com/') {
    const c=await this.browser();
    await delay(Math.max(0,220-(Date.now()-this.lastRequest))); this.lastRequest=Date.now();
    const r=await c.request.get(target,{headers:{Referer:referer},timeout:35000});
    try {
      const text=await r.text();
      if (P.loginPage(text,r.url())) {
        await this.login(true,r.url()).catch(()=>{});
        throw Error('登录已失效或需要验证码，已尝试打开学习通登录窗口；完成验证后重试。');
      }
      if (!r.ok()) throw Error(`学习通接口返回 HTTP ${r.status()}`);
      return text;
    } finally { await r.dispose(); }
  }
  async courses() {
    const all=new Map(), visited=new Set(), pending=['0'];
    while (pending.length) {
      const folder=pending.shift(); if(visited.has(folder)) continue; visited.add(folder);
      if(visited.size>200) throw Error('课程文件夹数量超出保护上限，请使用导入课程链接。');
      const html=await this.text(url(MOOC+'/mooc2-ans/visit/courselistdata',{courseType:1,courseFolderId:folder,courseFolderSize:0}));
      for(const c of P.courses(html,MOOC)) all.set(c.id,c);
      const d=P.doc(html);
      for(const el of d.querySelectorAll('[onclick],[data-folderid],[data-folder-id]')) {
        const call=el.getAttribute('onclick') || '';
        const match=call.match(/(?:open|enter|load|show|change|into)[\w]*folder[\w]*\s*\(\s*['"]?(\d+)/i);
        const id=el.getAttribute('data-folderid') || el.getAttribute('data-folder-id') || match?.[1];
        if(id && /^\d+$/.test(id) && !visited.has(id)) pending.push(id);
      }
    }
    if(!all.size) {
      const html=await this.text(MOOC+'/visit/interaction');
      for(const c of P.courses(html,MOOC)) all.set(c.id,c);
    }
    if(!all.size) {
      const c=await this.browser(), cookies=await c.cookies('https://i.chaoxing.com/');
      if(!cookies.some(x=>['_uid','UID','uf'].includes(x.name))) throw Error('尚未识别到登录，请先在弹出的学习通窗口完成登录，再读取课程。');
    }
    await this.saveLogin();return [...all.values()];
  }
  async readProfile(){return P.accountProfile(await this.text('https://i.chaoxing.com/base','https://i.chaoxing.com/'));}
  async scan(course, onItem, signal, onFolder=()=>{}) {
    const warnings=[], seen=new Set(), check=()=>signal.throwIfAborted();
    const add=(item)=>{ const key=item.objectid || `data-${item.dataId}`; if(seen.has(key))return; seen.add(key); onItem({...item,courseId:course.id,id:course.id+':'+(item.dataId?'data-'+item.dataId:key)}); };
    const ref=course.url;
    const q={courseid:course.courseid,clazzid:course.clazzid,cpi:course.cpi,ut:'s'};
    const teacherSeen=new Set();
    const teacherWalk=async(parent='0',prefixParts=['资料','教师课件'],depth=0)=>{
      const prefix=prefixParts.join('/');
      check();if(depth>16||teacherSeen.has(parent))return;teacherSeen.add(parent);
      for(let page=1;page<=500;page++){
        check();
        const data=JSON.parse(await this.text(url('https://mobilelearn.chaoxing.com/v2/apis/activePlan/getStudentCourseWareList',{DB_STRATEGY:'COURSEID',STRATEGY_PARA:'courseId',classId:course.clazzid,courseId:course.courseid,page,pageSize:100,parentFolderId:parent,keyWord:'',search:0,createUid:-1,orderByCreateTime:-1}),ref));
        if(Number(data.result)!==1||!Array.isArray(data.data?.list))throw Error('教师课件目录读取失败');
        const list=data.data.list;
        for(const [index,entry] of list.entries()){
          check();const name=String(entry.title || '未命名');
          if(Number(entry.type)===4){const pathParts=[...prefixParts,name];onFolder({id:course.id+':teacher-folder-'+entry.aid,courseId:course.id,path:pathParts.join('/'),pathParts,name,source:'资料',order:(page-1)*100+index});await teacherWalk(String(entry.aid),pathParts,depth+1);}
          else{
            const objectid=entry.pptObjectId,suffix=String(entry.suffix || '').replace(/^\./,'');
            if(/^(mp4|mp3|flv|m3u8|avi|wav|m4a)$/i.test(suffix))continue;
            if(!/^[a-f0-9]{32}$/i.test(objectid || '')){warnings.push('教师课件 '+name+'：平台未提供可识别的文件标识');continue;}
            add({objectid,name:name.includes('.')||!suffix?name:name+'.'+suffix,type:suffix||'document',size:entry.size||'',source:'资料',folder:prefix,folderParts:[...prefixParts]});
          }
        }
        if(!list.length||page*100>=Number(data.data.allCount ?? list.length))return;
      }
      throw Error('教师课件数量超出保护上限');
    };
    const visited=new Set();
    const materialBases=[...new Set([`https://${course.host}/mooc2-ans/coursedata/stu-datalist`,MOOC+'/mooc2-ans/coursedata/stu-datalist'])];
    const walk=async(id='',enc='',prefixParts=['资料'],depth=0)=>{
      const prefix=prefixParts.join('/');
      check(); if(visited.has(id))return; if(depth>16)throw Error('资料文件夹层级过深'); visited.add(id);
      let items, last,hasTeacher=false;
      for(const base of materialBases) {
        try {
          const html=await this.text(url(base,{...q,...(id?{dataId:id,enc}:{})}),ref);
          items=P.materials(html);
          if(!id && P.doc(html).querySelector('#stu-tch-courseware'))hasTeacher=true;
          if(items.length || /dataBody|暂无|暂无资料|没有资料|toOpen/.test(html))break;
          items=undefined;
        } catch(e) {last=e;}
      }
      if(!items)throw last || Error('资料页结构暂不识别');
      if(hasTeacher){
        onFolder({id:course.id+':teacher-root',courseId:course.id,path:'资料/教师课件',pathParts:['资料','教师课件'],name:'教师课件',source:'资料',order:-1});
        try{await teacherWalk();}catch(e){if(signal.aborted)throw e;warnings.push('教师课件：'+e.message);}
      }
      for(const [order,item] of items.entries())if(item.folder){const pathParts=[...prefixParts,item.name];onFolder({id:course.id+':folder-'+item.dataId,courseId:course.id,path:pathParts.join('/'),pathParts,name:item.name,source:'资料',order});}
      for(const item of items) {
        check();
        if(item.folder) {try{await walk(item.dataId,item.enc,[...prefixParts,item.name],depth+1);}catch(e){if(signal.aborted)throw e; warnings.push(`${prefix}/${item.name}：${e.message}`);}}
        else add({...item,source:'资料',folder:prefix,folderParts:[...prefixParts]});
      }
    };
    try {this.notify('正在扫描课程资料…'); await walk();} catch(e){if(signal.aborted)throw e;warnings.push('资料区：'+e.message);}
    try {
      check();
      const studentBases=[...new Set([`https://${course.host}/mooc2-ans/mycourse/studentcourse`,MOOC+'/mooc2-ans/mycourse/studentcourse'])];
      let chapters=[],chapterError;
      for(const base of studentBases){
        try{const html=await this.text(url(base,q),ref);chapters=P.chapters(html);if(chapters.length)break;}
        catch(e){chapterError=e;}
      }
      if(!chapters.length && chapterError)throw chapterError;
      if(!chapters.length) warnings.push('未识别到章节目录；若课程存在章节，请打开学习通确认是否需要验证码。');
      for(let i=0;i<chapters.length;i++) {
        check();const chapter=chapters[i];this.notify(`扫描章节 ${i+1}/${chapters.length} · ${chapter.name}`);
        onFolder({id:course.id+':chapter-'+chapter.id,courseId:course.id,path:'章节/'+chapter.name,pathParts:['章节',chapter.name],name:chapter.name,source:'章节',order:i});
        try {
          const study=url('https://mooc1.chaoxing.com/mycourse/studentstudy',{chapterId:chapter.id,courseId:course.courseid,clazzid:course.clazzid,cpi:course.cpi});
          // 卡片数由页面数据决定；请求卡片不会提交学习进度。
          let total=1;
          for(let n=0;n<total;n++) {
            check();
            const html=await this.text(url('https://mooc1.chaoxing.com/mooc-ans/knowledge/cards',{...q,knowledgeid:chapter.id,num:n,isMicroCourse:0}),study);
            const d=P.doc(html);
            for(const el of d.querySelectorAll('[onclick*="changeDisplayContent"], [onclick*="changeCard"]')){
              const m=el.getAttribute('onclick').match(/(?:changeDisplayContent|changeCard)\s*\(\s*(\d+)/);if(m)total=Math.max(total,Number(m[1])+1);
            }
            const cardCount=html.match(/["']?cardCount["']?\s*[:=]\s*["']?(\d+)/);if(cardCount)total=Math.max(total,Number(cardCount[1]));
            if(total>100)throw Error('单章节卡片数量异常');
            for(const a of P.attachments(html)) {
              let name=a.name || a.filename,type=a.type;
              if(!name){try{const metadata=JSON.parse(await this.text(url('https://mooc1.chaoxing.com/ananas/status/'+a.objectid,{flag:'normal'}),study));name=metadata.filename || metadata.name;type=metadata.type || type;}catch{}}
              if(/video|audio/i.test(type || '') || /\.(mp4|mp3|flv|m3u8|avi|wav|m4a)$/i.test(name || ''))continue;
              add({objectid:a.objectid,name:name || '课件 '+a.objectid.slice(0,8),type:type || 'document',size:a.size || '',source:'章节',folder:'章节/'+chapter.name,folderParts:['章节',chapter.name]});
            }
          }
        } catch(e){if(signal.aborted)throw e;warnings.push(`章节 ${chapter.name}：${e.message}`);}
      }
    }catch(e){if(signal.aborted)throw e;warnings.push('章节区：'+e.message);}
    return warnings;
  }
  async downloadCandidates(course,item) {
    if(item.objectid) {
      let last;
      for(const host of ['https://mooc1.chaoxing.com',MOOC]) {
        try {
          const data=JSON.parse(await this.text(url(host+'/ananas/status/'+item.objectid,{flag:'normal',_dc:Date.now()}),'https://mooc1.chaoxing.com/ananas/modules/pdf/index.html'));
          const choices=[];
          if(data.download)choices.push({url:data.download,name:data.filename || item.name,type:item.type});
          if(data.pdf)choices.push({url:data.pdf,name:(data.filename || item.name).replace(/\.[^.]+$/,'')+'.pdf',type:'pdf'});
          if(choices.length)return choices;
          last=Error('此附件未提供可下载的文件地址');
        }catch(e){last=e;}
      }
      throw last || Error('附件地址解析失败');
    }
    const params={dataId:item.dataId,classId:course.clazzid,courseId:course.courseid,cpi:course.cpi,ut:'s'};
    return [...new Set([`https://${course.host}/coursedata/downloadData`,'https://mooc1.chaoxing.com/coursedata/downloadData'])].map(base=>({url:url(base,params),name:item.name,type:item.type}));
  }
  async close() {await this.saveLogin().catch(()=>{});const contexts=[this.loginContext,this.context].filter(Boolean);this.loginContext=null;this.context=null;await Promise.all(contexts.map(c=>c.close()));}
}
module.exports={Chaoxing,delay};
