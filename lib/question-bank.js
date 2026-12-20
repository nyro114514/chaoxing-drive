'use strict';
const {createHash}=require('node:crypto');
const P=require('./parse');
const digest=value=>createHash('sha256').update(String(value)).digest('hex').slice(0,24);
const buildURL=(base,params)=>base+'?'+new URLSearchParams(params);
function platformURL(raw,base){
  let text=String(raw || '').replace(/&amp;/g,'&');try{if(!/^https?:|^\//i.test(text))text=decodeURIComponent(text);}catch{}
  const u=new URL(text,base);if(!['https:','http:'].includes(u.protocol)||!/(^|\.)chaoxing\.com$/.test(u.hostname)||u.username||u.password)throw Error('作业页面地址不受支持');u.protocol='https:';return u.href;
}
function homeworkRows(html,base){
  const d=P.doc(html),found=new Map();
  for(const node of d.querySelectorAll('li[data][onclick*="goTask"], [data-url*="/work/task"]')){
    try{
      const url=platformURL(node.getAttribute('data')||node.getAttribute('data-url'),base),u=new URL(url),id=u.searchParams.get('workId')||u.searchParams.get('workid')||digest(url);
      const title=P.clean(node.querySelector('.overHidden2,.workName,.title')?.textContent||node.getAttribute('title'))||'未命名作业';
      found.set(id,{id,title,status:P.clean(node.querySelector('.status,.workStatus')?.textContent)||'已发布',url});
    }catch{}
  }
  const pages=new Set();
  for(const a of d.querySelectorAll('a[href*="/work/list"]')){try{const u=new URL(platformURL(a.getAttribute('href'),base));if(u.searchParams.has('pageNum')||u.searchParams.has('page'))pages.add(u.href);}catch{}}
  const bodyText=d.body.textContent||d.documentElement?.textContent||'';
  return {items:[...found.values()],pages:[...pages],empty:/暂无作业|没有作业/.test(bodyText),expected:(()=>{const m=bodyText.match(/(\d+)\s*\/\s*(\d+)/);return m?Number(m[2]):null;})()};
}
function hidden(node){
  for(let n=node;n&&n.nodeType===1;n=n.parentElement)if(n.hasAttribute('hidden')||/(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(n.getAttribute('style')||'')||/(^|\s)(hidden|hide|display-none)(\s|$)/i.test(n.className||''))return true;
  return false;
}
function richText(element,base,resources){
  if(!element||hidden(element))return '';
  const copy=element.cloneNode(true);
  copy.querySelectorAll('script,style,button,input,textarea,select,.aiBtn,.AIButton,.questionLi').forEach(n=>n.remove());
  const walk=node=>{
    if(node.nodeType===3)return node.textContent.replace(/\u00a0/g,' ');
    if(node.nodeType!==1||hidden(node))return '';
    const tag=node.tagName.toLowerCase();
    if(tag==='img'){
      const rawData=node.getAttribute('data')||'';
      let formula='';try{formula=JSON.parse(rawData).formula||'';}catch{}
      if(!formula&&/(?:^|\s)ans-latex-moudle(?:\s|$)/.test(node.className||'')&&rawData){
        try{let decoded=decodeURIComponent(rawData);const first=decoded.trim()[0];if(first==='"'||first==='{'){try{const parsed=JSON.parse(decoded);decoded=typeof parsed==='string'?parsed:(parsed.formula||'');}catch{decoded=decoded.replace(/^["']|["']$/g,'').replace(/\\\\/g,'\\');}}formula=String(decoded||'');}catch{}
      }
      if(formula)return '$'+String(formula)+'$';
      const source=node.getAttribute('data-original')||node.getAttribute('data-src')||node.getAttribute('src');if(!source)return '[图片缺失：页面未提供图片地址]';
      try{
        const url=source.startsWith('data:image/')?source:new URL(source,base).href,id=digest(url),alt=P.clean(node.getAttribute('alt'))||'题目图片';
        resources[id]={id,url,alt};return `[[图片:${id}]]`;
      }catch{return '[图片缺失：地址无法识别]';}
    }
    if(tag==='math'&&node.getAttribute('alttext'))return '$'+node.getAttribute('alttext')+'$';
    if(tag==='br')return '\n';
    const text=[...node.childNodes].map(walk).join('');
    if(tag==='sup')return '^{'+text+'}';if(tag==='sub')return '_{'+text+'}';
    if(tag==='td'||tag==='th')return text+' | ';
    return /^(p|div|li|tr|h[1-6]|pre|blockquote)$/.test(tag)?text+'\n':text;
  };
  return walk(copy).replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}
function questionsFromHTML(html,base,resources={}){
  const d=P.doc(html),containers=[...d.querySelectorAll('.questionLi')],out=[];
  for(const [index,node] of containers.entries()){
    if([...node.querySelectorAll('.questionLi')].length)continue;
    const title=node.querySelector('.mark_name,.Zy_TItle,.question-title');if(!title)continue;
    let stem=richText(title,base,resources);if(!stem)continue;
    const typeMatch=stem.match(/^\s*\d+[.、．]?\s*[（(]([^）)]+)[）)]/),type=P.clean(node.getAttribute('typeName')||typeMatch?.[1]?.split(/[,，]/)[0])||'未分类';
    stem=stem.replace(/^\s*\d+[.、．]\s*/,'').replace(/^[（(][^）)]+[）)]\s*/,'').trim();
    const options=[];
    for(const [i,option] of [...node.querySelectorAll('ul.mark_letter > li, .qtDetail > li, .stem_answer > .answerBg')].entries()){
      const raw=richText(option,base,resources),match=raw.match(/^([A-Z])[.、．:：]?\s*/);
      if(raw)options.push({label:match?.[1]||String.fromCharCode(65+i),text:match?raw.slice(match[0].length):raw});
    }
    const collect=selector=>[...node.querySelectorAll(selector)].filter(n=>!hidden(n)).map(n=>richText(n,base,resources)).filter(Boolean).join('\n');
    const correctAnswer=collect('.rightAnswerContent'),studentAnswer=collect('.stuAnswerContent,.myAnswerContent'),analysis=collect('.qtAnalysis,.analysisContent,.answerAnalysis');
    let context='';for(let parent=node.parentElement;parent;parent=parent.parentElement){if(parent.classList?.contains('questionLi')){context=richText(parent.querySelector('.mark_name'),base,resources);break;}}
    const rawId=node.id||node.getAttribute('data')||'',id=/^(?:question)?\d+$/.test(rawId)?rawId:digest(stem+'|'+options.map(o=>o.text).join('|'));
    const warnings=/选/.test(type)&&!options.length?['未提取到选择题选项，请对照原作业检查']:[];
    out.push({id:String(id),number:index+1,type,stem,context,options,correctAnswer,studentAnswer,analysis,warnings});
  }
  const visible=d.body.cloneNode(true);visible.querySelectorAll('script,style,input').forEach(n=>n.remove());
  const countMatch=visible.textContent.match(/题量\s*[:：]\s*(\d+)/);
  return {questions:out,expectedQuestionCount:countMatch?Number(countMatch[1]):null};
}
function richTextFromHTML(html,base,resources){
  if(!html)return '';
  const d=P.doc('<div id="xuexi-rich-root">'+String(html)+'</div>');
  return richText(d.querySelector('#xuexi-rich-root')||d.body,base,resources);
}
function messageOf(e){return String(e.message||'操作失败').split(/\r?\n/)[0].replace(/https?:\/\/\S+/g,'[平台地址]').slice(0,250);}
const QUIZ_TYPES={0:'单选题',1:'多选题',2:'填空题',4:'简答题',16:'判断题'};
function quizStatus(quiz){const status=Number(quiz?.status);return status===1?'进行中':status===2?'已结束':'已发布';}
function answerRich(value,base,resources){
  if(value===null||value===undefined)return '';
  if(Array.isArray(value))return value.map(item=>answerRich(item,base,resources)).filter(Boolean).join('；');
  if(typeof value==='object')return richTextFromHTML(value.content??value.answer??value.text??'',base,resources);
  return richTextFromHTML(String(value),base,resources);
}
function practiceOptions(question,base,resources){
  let list=question.options;
  if(typeof list==='string'){try{list=JSON.parse(list);}catch{list=[];}}
  if(!Array.isArray(list))list=[];
  const options=[];
  for(const [index,item] of (Array.isArray(list)?list:[]).entries()){
    if(!item||typeof item!=='object')continue;
    const label=P.clean(item.name)||String.fromCharCode(65+index),text=richTextFromHTML(item.content??item.text??'',base,resources);
    if(text)options.push({label,text});
  }
  return options;
}
function quizTypeLabel(type,options){
  if(QUIZ_TYPES[type])return QUIZ_TYPES[type];
  if(options.length===2&&options.every(option=>/^(对|错|正确|错误|√|×)$/.test(option.text)))return '判断题';
  return `未分类（类型 ${type}）`;
}
function practiceQuestions(detail,resources={},base='https://mobilelearn.chaoxing.com/'){
  const data=detail?.data||{},list=Array.isArray(data.questionlist)?data.questionlist:[],questions=[];
  for(const [index,item] of list.entries()){
    const options=practiceOptions(item,base,resources),stem=richTextFromHTML(item.content,base,resources),type=quizTypeLabel(Number(item.type),options);
    const id=item.id!==undefined&&item.id!==null?String(item.id):digest(stem+'|'+options.map(option=>option.text).join('|'));
    const warnings=[];
    if(!stem)warnings.push('题干为空，可能包含暂不支持的附件或题型');
    if(/^(单选题|多选题)$/.test(type)&&!options.length)warnings.push('未提取到选择题选项，请对照原随堂练习检查');
    questions.push({id,number:index+1,type,stem,context:'',options,correctAnswer:answerRich(item.rightAnswer,base,resources),studentAnswer:answerRich(item.studentAnswer??item.personAnswer,base,resources),analysis:answerRich(item.answerAnalysis,base,resources),warnings});
  }
  const expected=Number.isInteger(Number(data.questioncount))?Number(data.questioncount):null;
  return {questions,expectedQuestionCount:expected};
}
async function readPracticeAssignments(client,course,signal,notify,onAssignment,resources){
  const check=()=>signal.throwIfAborted();
  check();notify('正在读取课程随堂练习…');
  const target=buildURL('https://mobilelearn.chaoxing.com/v2/apis/active/student/activelist',{fid:0,courseId:course.courseid,classId:course.clazzid,showNotStartedActive:0,_:Date.now()});
  const data=JSON.parse(await client.text(target,'https://mobilelearn.chaoxing.com/'));
  if(Number(data.result)!==1)throw Error('随堂练习列表读取失败'+(P.clean(data.msg)?`：${P.clean(data.msg)}`:''));
  const list=Array.isArray(data.data?.activeList)?data.data.activeList:[],quizzes=list.filter(item=>Number(item.activeType)===42);
  if(quizzes.length>300)throw Error('随堂练习数量超出保护上限');
  const assignments=[];
  for(const [index,quiz] of quizzes.entries()){
    check();const title=P.clean(quiz.nameOne)||'未命名随堂练习';notify(`读取随堂练习 ${index+1}/${quizzes.length} · ${title}`);
    const assignment={id:'practice-'+quiz.id,title,kind:'practice',status:quizStatus(quiz),questions:[],state:'failed',expectedQuestionCount:null};
    try{
      const detail=JSON.parse(await client.text(buildURL('https://mobilelearn.chaoxing.com/v2/apis/quiz/quizDetail',{activeId:quiz.id}),'https://mobilelearn.chaoxing.com/'));check();
      if(Number(detail.result)!==1||!detail.data)throw Error('题目详情读取失败'+(P.clean(detail.msg)?`：${P.clean(detail.msg)}`:''));
      const parsed=practiceQuestions(detail,resources);
      assignment.questions=parsed.questions;assignment.expectedQuestionCount=parsed.expectedQuestionCount;
      assignment.state=parsed.questions.length?'ready':'unavailable';
      if(!parsed.questions.length)assignment.error='当前只读详情未提供题目，可能已结束、已删除或当前账号无权查看。';
      else if(parsed.expectedQuestionCount!==null&&parsed.questions.length<parsed.expectedQuestionCount){assignment.state='partial';assignment.error=`页面题量 ${parsed.expectedQuestionCount}，提取到 ${parsed.questions.length} 道，可能有暂不支持的题型。`;}
      if(parsed.questions.some(question=>question.warnings.length)){assignment.state='partial';assignment.error=[assignment.error,'部分题目内容提取不完整，请查看题目内提示'].filter(Boolean).join('；');}
    }catch(e){if(signal.aborted)throw e;assignment.error=messageOf(e);}
    assignments.push(assignment);onAssignment?.(assignment,resources);
  }
  return assignments;
}
async function readHomeworkBank(client,course,signal,notify,onAssignment){
  const check=()=>signal.throwIfAborted(),resources={},assignments=[],warnings=[];let expected=null;
  try{
    check();notify('正在读取课程作业入口…');
    const portal=await client.text(buildURL('https://mooc1.chaoxing.com/visit/stucoursemiddle',{courseid:course.courseid,clazzid:course.clazzid,cpi:course.cpi,ismooc2:1,v:2})),d=P.doc(portal),value=id=>d.querySelector('#'+id)?.getAttribute('value')||'';
    if(value('workEnc')){
      const first=buildURL('https://mooc1.chaoxing.com/mooc2/work/list',{courseId:course.courseid,classId:course.clazzid,cpi:course.cpi,ut:'s',openc:value('openc'),enc:value('workEnc'),stuenc:value('enc'),isdisplaytable:2,t:Date.now()}),pending=[first],seenPages=new Set(),rows=new Map();
      while(pending.length){
        check();const target=pending.shift();if(seenPages.has(target))continue;if(seenPages.size>=200)throw Error('作业分页数量超出保护上限');seenPages.add(target);
        const html=await client.text(target,course.url);if(/没有此页面访问权限|无权限访问/.test(html))throw Error('作业入口权限校验失败，请重新读取课程或登录。');
        const parsed=homeworkRows(html,target);if(!parsed.items.length&&!parsed.empty)throw Error('未识别到作业列表，页面可能发生变化；没有将其当作空题库。');
        if(parsed.expected!==null)expected=Math.max(expected||0,parsed.expected);
        for(const row of parsed.items)rows.set(row.id,row);for(const next of parsed.pages)if(!seenPages.has(next))pending.push(next);
      }
      if(expected!==null&&expected>rows.size)warnings.push(`页面显示 ${expected} 份作业，目前识别到 ${rows.size} 份；请检查是否存在分页或未开放作业。`);
      let complete=0;
      for(const item of rows.values()){
        check();notify(`读取作业 ${++complete}/${rows.size} · ${item.title}`);
        const assignment={id:item.id,title:item.title,kind:'homework',status:item.status,questions:[],state:'failed',expectedQuestionCount:null};
        try{
          const html=await client.text(item.url,course.url);check();let parsed=questionsFromHTML(html,item.url,resources);
          if(!parsed.questions.length){
            // 只尝试官方查看页，不执行“开始作答”、保存、提交或题目作答接口。
            const u=new URL(item.url);u.pathname=u.pathname.replace(/\/task$/,'/view');
            if(u.href!==item.url){const view=await client.text(u.href,item.url);parsed=questionsFromHTML(view,u.href,resources);}
          }
          assignment.questions=parsed.questions;assignment.expectedQuestionCount=parsed.expectedQuestionCount;
          assignment.state=parsed.questions.length?'ready':'unavailable';
          if(!parsed.questions.length)assignment.error='当前账号的只读页面未提供题目，可能尚未开放查看或需要在官方页面确认。';
          else if(parsed.expectedQuestionCount!==null&&parsed.questions.length<parsed.expectedQuestionCount){assignment.state='partial';assignment.error=`页面题量 ${parsed.expectedQuestionCount}，提取到 ${parsed.questions.length} 道，可能有暂不支持的题型。`;}
          if(assignment.questions.some(q=>q.warnings.length)){assignment.state='partial';assignment.error=[assignment.error,'部分题目内容提取不完整，请查看题目内提示'].filter(Boolean).join('；');}
        }catch(e){if(signal.aborted)throw e;assignment.error=messageOf(e);}
        assignments.push(assignment);onAssignment?.(assignment,resources);
      }
    }
  }catch(e){if(signal.aborted)throw e;warnings.push('作业：'+messageOf(e));}
  try{assignments.push(...await readPracticeAssignments(client,course,signal,notify,onAssignment,resources));}
  catch(e){if(signal.aborted)throw e;warnings.push('随堂练习：'+messageOf(e));}
  check();
  if(!assignments.length)throw Error(warnings.length?warnings.join('；'):'未读取到作业或随堂练习，可能尚未发布或当前账号无权查看。');
  return {version:1,courseId:course.id,courseName:course.name,updatedAt:new Date().toISOString(),expectedAssignments:expected,assignments,resources,warnings};
}
function publicBank(bank){
  if(!bank)return null;
  return {...bank,resources:Object.fromEntries(Object.entries(bank.resources||{}).map(([id,r])=>[id,{id,alt:r.alt}])),questionCount:bank.assignments.reduce((n,a)=>n+a.questions.length,0)};
}
module.exports={homeworkRows,richText,questionsFromHTML,practiceQuestions,readHomeworkBank,publicBank,digest};
