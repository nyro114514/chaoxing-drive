'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {homeworkRows,questionsFromHTML,practiceQuestions,readHomeworkBank,publicBank}=require('../lib/question-bank');
const {renderExport,exportBank,imageIds,getAsset}=require('../lib/bank-export');
const IMAGE='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
test('作业列表覆盖未交和已完成，拒绝非学习通链接',()=>{
 const html=`<div>1/2</div><li onclick="goTask(this);" data="http://mooc1.chaoxing.com/mooc-ans/mooc2/work/task?workId=1&amp;enc=private"><p class="overHidden2 fl">第一份</p><p class="status fl">未交</p></li><li onclick="goTask(this);" data="https://mooc1.chaoxing.com/mooc-ans/mooc2/work/task?workId=2"><p class="overHidden2">第二份</p><p class="status">已完成</p></li><li onclick="goTask(this);" data="https://evil.test/work/task?workId=3"></li>`;
 const result=homeworkRows(html,'https://mooc1.chaoxing.com/');assert.equal(result.items.length,2);assert.equal(result.expected,2);assert.equal(result.items[0].status,'未交');assert.equal(new URL(result.items[0].url).protocol,'https:');
});
test('题干、选项、答案和解析中的图片与公式；正确答案和作答分开',()=>{
 const html=`<div class="questionLi" id="question1"><h3 class="mark_name">1. (单选题, 10分)看电路图<br><img src="https://p.ananas.chaoxing.com/stem.png"><img data='{"formula":"x^2+y^2"}' src="formula.png"></h3><ul class="mark_letter qtDetail"><li class="workTextWrap">A. 串联</li><li class="workTextWrap">B. 并联<img src="option.png"></li></ul><div class="mark_answer"><span class="stuAnswerContent">A</span><span class="rightAnswerContent workTextWrap">B</span></div><div class="qtAnalysis">计算<img src="analysis.png"></div><input type="hidden" value="hidden-secret"></div>`;
 const resources={},result=questionsFromHTML(html,'https://mooc1.chaoxing.com/work/view',resources),q=result.questions[0];
 assert.equal(result.questions.length,1);assert.equal(q.type,'单选题');assert.equal(q.options.length,2);assert.equal(q.options[0].text,'串联');assert.equal(q.correctAnswer,'B');assert.equal(q.studentAnswer,'A');assert.match(q.stem,/\$x\^2\+y\^2\$/);assert.equal(Object.keys(resources).length,3);assert.equal(JSON.stringify(q).includes('hidden-secret'),false);assert.match(q.analysis,/\[\[图片:/);
 const hidden=questionsFromHTML('<div class="questionLi"><h3 class="mark_name">判断题</h3><span class="rightAnswerContent" style="display:none">秘密答案</span><span class="stuAnswerContent">我的答案</span></div>','https://mooc1.chaoxing.com/').questions[0];assert.equal(hidden.correctAnswer,'');assert.equal(hidden.studentAnswer,'我的答案');
});
test('材料题对子题保留上下文且不重复整道材料',()=>{
 const html='<div class="questionLi"><h3 class="mark_name">材料：测试电路</h3><div class="questionLi" id="question2"><h3 class="mark_name">1. (简答题)求电流</h3></div><div class="questionLi" id="question3"><h3 class="mark_name">2. (简答题)求电压</h3></div></div>';
 const questions=questionsFromHTML(html,'https://mooc1.chaoxing.com/').questions;assert.equal(questions.length,2);assert.match(questions[0].context,/测试电路/);assert.equal(questions[1].stem,'求电压');
});
test('未交作业的 div 选项保留完整，缺失选项不能静默当作完整题目',()=>{
 const html='<div class="questionLi"><h3 class="mark_name">1. (单选题)求电压</h3><div class="stem_answer qtDetail"><div class="answerBg workTextWrap"><span class="num_option">A</span><div class="answer_p"><p>3/11V</p></div></div><div class="answerBg workTextWrap"><span class="num_option">B</span><div class="answer_p"><p>6V</p></div></div></div></div>';
 const q=questionsFromHTML(html,'https://mooc1.chaoxing.com/').questions[0];assert.deepEqual(q.options,[{label:'A',text:'3/11V'},{label:'B',text:'6V'}]);assert.deepEqual(q.warnings,[]);const missing=questionsFromHTML('<div class="questionLi"><h3 class="mark_name">1. (单选题)缺失选项</h3></div>','https://mooc1.chaoxing.com/').questions[0];assert.equal(missing.warnings.length,1);
});
test('读取仅使用课程入口、作业列表和只读题目页面',async()=>{
 const called=[],client={text:async target=>{called.push(target);const u=new URL(target);if(u.pathname.includes('stucoursemiddle'))return '<input id="workEnc" value="fake"><input id="openc" value="open"><input id="enc" value="stu">';if(u.pathname.endsWith('/list'))return '<li onclick="goTask(this);" data="https://mooc1.chaoxing.com/mooc-ans/mooc2/work/task?workId=1"><p class="overHidden2">作业一</p><p class="status">未交</p></li>';if(u.pathname.endsWith('/task'))return '<div class="questionLi"><h3 class="mark_name">1. (判断题)问题</h3></div>';if(u.pathname.includes('/active/student/activelist'))return JSON.stringify({result:1,data:{activeList:[]}});throw Error('意外请求');}};
 const bank=await readHomeworkBank(client,{id:'c',name:'课',courseid:'1',clazzid:'2',cpi:'3',url:'https://mooc1.chaoxing.com/'},new AbortController().signal,()=>{});assert.equal(bank.assignments.length,1);assert.equal(bank.assignments[0].questions.length,1);assert.equal(called.some(u=>/submit|saveWork|dowork|startWork/.test(u)),false);assert.equal(called.some(u=>/active\/student\/activelist/.test(u)),true);
});
test('导出只包含本地图片引用，不带签名链接或会话数据',()=>{
 const id='a'.repeat(24),q={id:'1',number:1,type:'单选题',stem:`看图[[图片:${id}]]`,context:'',options:[{label:'A',text:'选项'}],correctAnswer:'',studentAnswer:'A',analysis:''};
 const bank={courseId:'c',courseName:'课',assignments:[{id:'w',title:'作业',status:'未交',state:'ready',questions:[q]}],resources:{[id]:{id,alt:'电路图',url:'https://p.ananas.chaoxing.com/image?token=secret-value'}},warnings:[]};
 assert.equal(JSON.stringify(publicBank(bank)).includes('secret-value'),false);assert.deepEqual(imageIds(bank.assignments),[id]);
 const result=renderExport(bank,bank.assignments,{[id]:{path:'images/a.png',alt:'电路图'}});assert.match(result.markdown,/!\[电路图\]\(images\/a.png\)/);assert.match(result.markdown,/页面未公开/);assert.match(result.markdown,/我的作答（不代表正确答案）/);assert.equal(JSON.stringify(result.data).includes('secret-value'),false);
 const missing=renderExport(bank,bank.assignments,{[id]:{path:null,error:'无权限'}});assert.match(missing.markdown,/图片缺失：无权限/);
});
test('完整题库导出为 Markdown、JSON、原图与 ZIP',{skip:process.platform!=='win32'},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'xuexi-bank-')),id='b'.repeat(24),q={id:'1',number:1,type:'简答题',stem:`看图[[图片:${id}]]`,context:'',options:[],correctAnswer:'',studentAnswer:'',analysis:''};
 const bank={courseName:'导出测试',assignments:[{id:'w',title:'作业',status:'未交',questions:[q]}],resources:{[id]:{id,url:IMAGE,alt:'示意图'}},warnings:[]};
 try{const result=await exportBank({},bank,['w'],root,path.join(root,'cache'),new AbortController().signal,()=>{});assert.equal(result.questions,1);assert.equal(result.images,1);assert.equal(result.missingImages,0);assert.match(await fs.readFile(path.join(result.folder,'题库.md'),'utf8'),/images\//);const json=JSON.parse(await fs.readFile(path.join(result.folder,'题库.json'),'utf8'));assert.equal(json.assignments[0].questions[0].stem.includes('data:image'),false);assert.ok((await fs.readFile(result.path)).subarray(0,2).equals(Buffer.from('PK')));assert.equal((await fs.readdir(path.join(result.folder,'images'))).length,1);}finally{await fs.rm(root,{recursive:true,force:true});}
});
 test('图片服务返回 image/jpg 时按 JPEG 签名识别并复用缓存',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'xuexi-image-'));let calls=0,disposed=0;
 const client={browser:async()=>({request:{get:async()=>{calls++;return{ok:()=>true,headers:()=>({'content-type':'image/jpg'}),body:async()=>Buffer.from([255,216,255,224,0,16,74,70,73,70]),dispose:async()=>{disposed++;}};}}})};
 try{const asset={id:'c'.repeat(24),url:'https://p.ananas.chaoxing.com/test.jpg'},first=await getAsset(client,asset,root),second=await getAsset(client,asset,root);assert.equal(first.mime,'image/jpeg');assert.equal(first.ext,'.jpg');assert.equal(first.file,second.file);assert.equal(calls,1);assert.equal(disposed,1);}finally{await fs.rm(root,{recursive:true,force:true});}
});
const quizOptions=items=>JSON.stringify(items);
const quizDetail={result:1,msg:'success',data:{questioncount:4,questionlist:[
 {id:101,type:0,content:'<p>单选题干 <img class="ans-latex-moudle" data="%22430%5C%5C%2C%5C%5Cmathrm%7Bnm%7D%22" src="https://p.ananas.chaoxing.com/f.png"></p>',options:quizOptions([{name:'A',content:'<p>甲</p>'},{name:'B',content:'<p>乙<img src="https://p.ananas.chaoxing.com/o.png"></p>'}]),answer:[{name:'A',content:'<p>甲</p>'},{name:'B',content:'<p>乙</p>'}],rightAnswer:null,studentAnswer:null,answerAnalysis:null},
 {id:102,type:1,content:'<p>多选题干</p>',options:quizOptions([{name:'A',content:'<p>甲</p>'},{name:'B',content:'<p>乙</p>'}])},
 {id:103,type:2,content:'<p>填空题干____</p>',options:quizOptions([{name:'',content:''}])},
 {id:104,type:16,content:'<p>判断题干</p>',options:quizOptions([{name:'A',content:'对'},{name:'B',content:'错'}])},
]}};
test('随堂练习按题型解析题干、选项与公式，不把选项字段当成答案',()=>{
 const resources={},result=practiceQuestions(quizDetail,resources),q=result.questions;
 assert.equal(result.expectedQuestionCount,4);assert.equal(q.length,4);
 assert.equal(q[0].type,'单选题');assert.match(q[0].stem,/单选题干/);assert.ok(q[0].stem.includes('$430\\,\\mathrm{nm}$'));
 assert.deepEqual(q[0].options.map(o=>o.label),['A','B']);assert.match(q[0].options[1].text,/\[\[图片:/);
 assert.equal(q[0].correctAnswer,'');assert.equal(q[0].studentAnswer,'');
 assert.equal(q[1].type,'多选题');assert.equal(q[2].type,'填空题');assert.deepEqual(q[2].options,[]);
 assert.equal(q[3].type,'判断题');assert.deepEqual(q[3].options.map(o=>o.text),['对','错']);
 assert.ok(Object.keys(resources).length>=1);assert.equal(q[0].correctAnswer,'');
});
test('课程只有随堂练习时也能读取，且只访问活动列表与题目详情',async()=>{
 const called=[],client={text:async target=>{called.push(target);const u=new URL(target);
  if(u.pathname.includes('stucoursemiddle'))return '<input id="openc" value="open"><input id="enc" value="stu">';
  if(u.pathname.includes('/active/student/activelist'))return JSON.stringify({result:1,data:{activeList:[{id:9001,activeType:42,status:2,nameOne:'随堂一'},{id:9002,activeType:2,status:1,nameOne:'签到'}]}});
  if(u.pathname.includes('/quiz/quizDetail'))return JSON.stringify(quizDetail);
  throw Error('意外请求 '+target);
 }};
 const bank=await readHomeworkBank(client,{id:'c',name:'课',courseid:'1',clazzid:'2',cpi:'3',url:'https://mooc1.chaoxing.com/'},new AbortController().signal,()=>{});
 assert.equal(bank.assignments.length,1);assert.equal(bank.assignments[0].kind,'practice');assert.equal(bank.assignments[0].title,'随堂一');assert.equal(bank.assignments[0].status,'已结束');assert.equal(bank.assignments[0].questions.length,4);
 assert.equal(called.some(u=>/active\/student\/activelist/.test(u)),true);assert.equal(called.some(u=>/quiz\/quizDetail/.test(u)),true);
 assert.equal(called.some(u=>/submit|saveWork|dowork|startWork|doQuestionAnswering/.test(u)),false);
});
test('作业与随堂练习合并读取，作业解析保持原有行为',async()=>{
 const client={text:async target=>{const u=new URL(target);
  if(u.pathname.includes('stucoursemiddle'))return '<input id="workEnc" value="w"><input id="openc" value="o"><input id="enc" value="s">';
  if(u.pathname.endsWith('/list'))return '<li onclick="goTask(this);" data="https://mooc1.chaoxing.com/mooc-ans/mooc2/work/task?workId=1"><p class="overHidden2">作业一</p><p class="status">未交</p></li>';
  if(u.pathname.endsWith('/task')&&u.hostname==='mooc1.chaoxing.com')return '<div class="questionLi"><h3 class="mark_name">1. (判断题)题目</h3></div>';
  if(u.pathname.includes('/active/student/activelist'))return JSON.stringify({result:1,data:{activeList:[{id:9001,activeType:42,status:2,nameOne:'随堂一'}]}});
  if(u.pathname.includes('/quiz/quizDetail'))return JSON.stringify(quizDetail);
  throw Error('意外请求 '+target);
 }};
 const bank=await readHomeworkBank(client,{id:'c',name:'课',courseid:'1',clazzid:'2',cpi:'3',url:'https://mooc1.chaoxing.com/'},new AbortController().signal,()=>{});
 assert.deepEqual(bank.assignments.map(a=>a.kind),['homework','practice']);assert.equal(bank.assignments[0].questions.length,1);assert.equal(bank.assignments[1].questions.length,4);
});
test('导出 Markdown 同时标注作业与随堂练习',()=>{
 const q={id:'1',number:1,type:'单选题',stem:'题目',context:'',options:[{label:'A',text:'甲'}],correctAnswer:'',studentAnswer:'',analysis:''};
 const bank={courseName:'课',assignments:[{id:'p1',title:'随堂一',kind:'practice',status:'已结束',state:'ready',questions:[q]}],resources:{},warnings:[]};
 const result=renderExport(bank,bank.assignments,{});
 assert.match(result.markdown,/作业与随堂练习题库/);assert.match(result.markdown,/1 个随堂练习/);assert.match(result.markdown,/类型：随堂练习/);
});
