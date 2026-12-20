'use strict';
const {parseHTML} = require('linkedom');
const path = require('node:path');
const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
const doc = html => parseHTML(String(html)).document;
function decode(s) { try { return decodeURIComponent(s); } catch { return s; } }
function courseRef(raw, base = 'https://mooc1.chaoxing.com') {
  const u = new URL(raw.replace(/&amp;/g, '&'), base);
  if (u.protocol !== 'https:' || !/(^|\.)(chaoxing\.com|edu\.cn)$/.test(u.hostname)) throw Error('请粘贴学习通或学校教学门户的 HTTPS 课程链接');
  const q = Object.fromEntries([...u.searchParams].map(([k,v])=>[k.toLowerCase(),v]));
  const courseid = q.courseid, clazzid = q.clazzid || q.classid, cpi = q.cpi || '';
  if (!/^\d+$/.test(courseid || '') || !/^\d+$/.test(clazzid || '')) throw Error('链接需要包含 courseid 和 clazzid，请复制进入课程后的完整地址');
  return {courseid, clazzid, cpi, host: u.hostname, url: u.href, id: `${courseid}-${clazzid}`, name: `课程 ${courseid}`};
}
function courses(html, base) {
  const d = doc(html), found = new Map();
  for (const a of d.querySelectorAll('a[href*="courseid"], a[href*="courseId"]')) {
    try {
      const c = courseRef(a.getAttribute('href'), base);
      const container = a.closest('li, .course, .course-item') || a.parentElement;
      const title = a.querySelector('.course-name,[title]') || container?.querySelector('.course-name');
      c.name = clean(title?.getAttribute('title') || title?.textContent || a.getAttribute('title') || a.textContent) || c.name;
      let teacherNode;
      for(let parent=a.parentElement;parent;parent=parent.parentElement){
        if(parent.querySelectorAll('.course-name').length>1)break;
        teacherNode=parent.querySelector('.color3,.teacher');if(teacherNode)break;
      }
      c.teacher = clean(teacherNode?.getAttribute('title') || teacherNode?.textContent);
      found.set(c.id,c);
    } catch { /* 非学生课程链接 */ }
  }
  // 旧版模板将地址放在 onclick，不执行网页中的代码。
  for (const m of html.replace(/&amp;/g,'&').matchAll(/(?:https:\/\/[^\s"'<>]+)?\/?visit\/stucoursemiddle\?[^\s"'<>]+/g)) {
    try { const c = courseRef(m[0],base); if (!found.has(c.id)) found.set(c.id,c); } catch {}
  }
  return [...found.values()];
}
function materials(html) {
  const d = doc(html), result = new Map();
  for (const el of d.querySelectorAll('[onclick*="toOpen"]')) {
    const call = el.getAttribute('onclick');
    const args = [...call.slice(call.indexOf('(')+1).matchAll(/'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"|([^,()]+)/g)].map(m => (m[1] ?? m[2] ?? m[3]).trim());
    if (args.length < 3 || !/^\d+$/.test(args[2])) continue;
    const item = {name: decode(args[0]).replace(/\\'/g,"'"), type: args[1], dataId: args[2], enc: args[9] || '', folder: args[1] === 'afolder'};
    for(let parent=el;parent && parent.tagName!=='BODY';parent=parent.parentElement){
      const objectid=parent.getAttribute('objectId') || parent.getAttribute('objectid');
      if(objectid){if(/^[a-f0-9]{32}$/i.test(objectid))item.objectid=objectid;break;}
      if(parent.classList.contains('dataBody'))break;
    }
    result.set(item.dataId,item);
  }
  if (!result.size) for (const el of d.querySelectorAll('[objectid]')) {
    const objectid = el.getAttribute('objectid');
    if (/^[a-f0-9]{32}$/i.test(objectid)) result.set(objectid,{objectid, name: el.getAttribute('dataname') || objectid, type:'object',folder:false});
  }
  return [...result.values()];
}
function chapters(html) {
  const d = doc(html), found = new Map();
  for (const el of d.querySelectorAll('[id^="cur"]')) {
    const id = el.id.slice(3); if (!/^\d+$/.test(id)) continue;
    found.set(id,{id, name: clean(el.getAttribute('title') || el.querySelector('.clicktitle')?.textContent || el.textContent) || `章节 ${id}`});
  }
  if (!found.size) for (const m of html.matchAll(/(?:knowledgeid=|knowledgeId[=:]"?|chapterId[=:]"?)(\d+)/gi)) found.set(m[1],{id:m[1],name:`章节 ${m[1]}`});
  return [...found.values()];
}
function attachments(html) {
  const d = doc(html), found = new Map();
  for (const frame of d.querySelectorAll('iframe[data]')) {
    try { const data = JSON.parse(frame.getAttribute('data')); if (data.objectid) found.set(data.objectid,data); } catch {}
  }
  for (const m of html.matchAll(/["']objectid["']\s*:\s*["']([a-f0-9]{32})["']|objectid=([a-f0-9]{32})/gi)) {
    const id = m[1] || m[2]; if (!found.has(id)) found.set(id,{objectid:id});
  }
  return [...found.values()].filter(a => /^[a-f0-9]{32}$/i.test(a.objectid));
}
function safeName(value, fallback='未命名') {
  let s = String(value || '').normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g,'_').replace(/[. ]+$/g,'').trim();
  if (!s || /^\.+$/.test(s)) s = fallback;
  if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(s)) s = '_' + s;
  const ext = path.extname(s).slice(0,15); return s.length > 100 ? s.slice(0,100-ext.length)+ext : s;
}
function fileName(preferred, disposition='', type='') {
  const m = disposition.match(/filename\*=UTF-8''([^;]+)/i) || disposition.match(/filename="?([^";]+)/i);
  const server = m ? decode(m[1]) : '';
  let name = preferred || server || '课件';
  if (!path.extname(name)) {
    const ext = path.extname(server) || (/^(pdf|pptx?|docx?|xlsx?|zip|rar|txt|mp[34])$/i.test(type) ? '.'+type : '');
    name += ext;
  }
  return safeName(name);
}
function loginPage(html, url='') {
  return /passport2.*login|antispider|showverify/i.test(url) || /<title[^>]*>[^<]*(登录|验证码)/i.test(html) || /id=["'](?:loginForm|phoneLogin)/i.test(html);
}
function accountProfile(html){
  const d=doc(html),account=[...d.querySelectorAll('[aria-label]')].find(n=>/^账号\s*[:：]/.test(n.getAttribute('aria-label')||''));
  const name=clean(account?.getAttribute('aria-label').replace(/^账号\s*[:：]\s*/,''));if(!name)throw Error('未能读取当前账号昵称，请重新登录或刷新课程');
  const image=d.querySelector('img.icon-head,img.head-img,img[alt*="头像"]');let avatarURL='';
  try{const u=new URL(image?.getAttribute('src')||'', 'https://i.chaoxing.com/');if(['http:','https:'].includes(u.protocol)&&/(^|\.)chaoxing\.com$/.test(u.hostname)&&image?.getAttribute('src')){u.protocol='https:';avatarURL=u.href;}}catch{}
  return {loggedIn:true,name:name.slice(0,80),avatarURL};
}
module.exports = {clean,doc,courseRef,courses,materials,chapters,attachments,safeName,fileName,loginPage,accountProfile};
