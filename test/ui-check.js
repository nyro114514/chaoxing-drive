'use strict';
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
(async()=>{
  await fs.mkdir(path.join(__dirname,'../test-output'),{recursive:true});
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto('http://127.0.0.1:18763/');await page.waitForSelector('.course-card');
    assert.ok(await page.locator('.course-card').count()>=1);
    await page.screenshot({path:path.join(__dirname,'../test-output/courses.png'),fullPage:true});
    const live=await(await page.request.get('http://127.0.0.1:18763/api/state',{headers:{'X-Xuexi-Drive':'1'}})).json();
    const nested=live.files.find(f=>f.source==='资料'&&f.folder.startsWith('资料/')&&live.courses.some(c=>c.id===f.courseId));
    if(nested){const c=live.courses.find(c=>c.id===nested.courseId);await page.getByTitle(c.name,{exact:true}).first().click();await page.waitForSelector('.folder-row');assert.equal(await page.locator('[data-folder="资料"]').count(),0);await page.screenshot({path:path.join(__dirname,'../test-output/folders.png'),fullPage:true});await page.locator('#nav-courses').click();}
    await page.locator('#search').fill('Java');await page.waitForTimeout(100);assert.ok(await page.locator('.course-card').count()>=1);
    await page.locator('#search').fill('');await page.locator('#settings').click();assert.equal(await page.locator('#settings-dialog').evaluate(e=>e.open),true);await page.locator('#settings-dialog [data-close]').click();
    // 交互检查用独立浏览器里的模拟状态，不向真实课程添加任务。
    const data={app:'XuexiDrive',courses:[{id:'fixture',name:'界面验证课程',teacher:'示例老师'}],files:[{id:'f1',courseId:'fixture',name:'第一章.pdf',folder:'章节/第一章',source:'章节',type:'pdf'},{id:'f2',courseId:'fixture',name:'<img onerror=alert(1)>.pptx',folder:'资料/课堂PPT/上篇',source:'资料',type:'pptx'},{id:'f3',courseId:'fixture',name:'示意图.JPEG',folder:'资料/图片',source:'资料',type:'jpg'}],scan:{running:false,message:'扫描完成',courseId:'fixture',warnings:[]},reading:false,tasks:[],downloadDir:'D:\\课件',browserOpen:true};
    data.directories=[{id:'empty',courseId:'fixture',path:'资料/教师课件',name:'教师课件',source:'资料',order:-1},{id:'ppt',courseId:'fixture',path:'资料/课堂PPT',name:'课堂PPT',source:'资料',order:0},{id:'images',courseId:'fixture',path:'资料/图片',name:'图片',source:'资料',order:1}];
    data.preserveStructure=false;data.bankRevision=1;data.bankScan={running:false,courseId:'',message:''};data.bankExport={running:false,courseId:'',message:'',result:null};
    const assetId='a'.repeat(24),bankFixture={courseId:'fixture',courseName:'界面验证课程',assignments:[{id:'work1',title:'电路作业',status:'已完成',state:'ready',questions:[{id:'q1',number:1,type:'单选题',stem:`看图回答[[图片:${assetId}]]`,context:'',options:[{label:'A',text:'选项一'},{label:'B',text:'选项二'}],correctAnswer:'A',studentAnswer:'B',analysis:'示例解析'}]}],resources:{[assetId]:{id:assetId,alt:'电路图'}},warnings:[]};
    let posted,settingsPosted;const requests=[];
    await page.route('**/api/**',async route=>{
      const endpoint=new URL(route.request().url()).pathname,request=route.request().method()==='POST'?route.request().postDataJSON():null;if(request)requests.push({endpoint,request});
      if(endpoint==='/api/download'){posted=request;await route.fulfill({json:{count:posted.ids.length}});}
      else if(endpoint==='/api/tasks/clear'){const before=data.tasks.length;data.tasks=data.tasks.filter(t=>request.kind==='completed'?t.status!=='done':!['failed','cancelled'].includes(t.status));await route.fulfill({json:{count:before-data.tasks.length}});}
      else if(endpoint==='/api/tasks/delete'){data.tasks=data.tasks.filter(t=>t.id!==request.id);await route.fulfill({json:{count:1}});}
      else if(endpoint==='/api/reveal'){await route.fulfill({json:{ok:true}});}
      else if(endpoint==='/api/settings'){settingsPosted=request;if(request.historyLimit!==undefined)data.historyLimit=request.historyLimit;if(request.preserveStructure!==undefined)data.preserveStructure=request.preserveStructure;await route.fulfill({json:request});}
      else if(endpoint==='/api/bank')await route.fulfill({json:{bank:bankFixture}});
      else if(endpoint==='/api/bank/image')await route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')});
      else if(endpoint==='/api/profile/avatar')await route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')});
      else if(endpoint==='/api/bank/export'){data.bankExport={running:false,courseId:'fixture',message:'导出完成：1 份作业、1 道题、1 张图片',result:{path:'D:\\课件\\题库\\测试.zip'}};await route.fulfill({json:{ok:true}});}
      else await route.fulfill({json:data});
    });
    await page.reload();await page.waitForSelector('.course-card');await page.locator('.course-card').click();
    assert.equal(await page.locator('[data-file-mode="tree"]').getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('.folder-row').count(),3);assert.equal(await page.locator('[data-file-id]').count(),0);assert.equal(await page.locator('[data-folder="资料"]').count(),0);
    assert.equal(await page.locator('.folder-open').first().textContent(),'教师课件');assert.equal(await page.getByRole('checkbox',{name:'选择文件夹 教师课件',exact:true}).isDisabled(),true);
    await page.locator('[data-folder="资料/教师课件"]').click();assert.equal(await page.locator('#file-empty').isVisible(),true);assert.equal(await page.locator('#file-list tr').count(),0);await page.locator('.folder-up').click();
    await page.locator('[data-source="章节"]').click();assert.equal(await page.locator('.folder-row').count(),1);await page.getByRole('checkbox',{name:'选择文件夹 第一章',exact:true}).check();assert.match(await page.locator('#selected-count').textContent(),/1/);
    const originalChapter=data.files[0].folder;data.files[0].folder='章节/实验六 I/O';data.files[0].folderParts=['章节','实验六 I/O'];
    await page.locator('[data-source="资料"]').click();await page.locator('[data-source="章节"]').click();await page.waitForFunction(()=>document.querySelector('.folder-open')?.textContent==='实验六 I/O');assert.equal(await page.locator('.folder-open').count(),1);await page.locator('.folder-open').click();assert.equal(await page.locator('[data-file-id="f1"]').count(),1);assert.equal(await page.locator('.folder-row').count(),0);assert.equal(await page.locator('#folder-nav button').count(),3);await page.locator('.folder-up').click();assert.equal(await page.locator('.folder-open').textContent(),'实验六 I/O');data.files[0].folder=originalChapter;delete data.files[0].folderParts;
    await page.locator('[data-source="资料"]').click();assert.equal(await page.locator('.folder-row').count(),3);
    await page.locator('[data-folder="资料/课堂PPT"]').click();assert.equal(await page.locator('.folder-row').count(),1);assert.equal(await page.locator('[data-file-id]').count(),0);
    await page.locator('[data-folder="资料/课堂PPT/上篇"]').click();assert.equal(await page.locator('[data-file-id]').count(),1);assert.equal(await page.locator('#file-list img').count(),0);
    await page.locator('[data-file-id="f2"] input').check();assert.match(await page.locator('#selected-count').textContent(),/2/);
    await page.locator('[data-file-mode="flat"]').click();assert.equal(await page.locator('[data-file-id]').count(),3);assert.match(await page.locator('#selected-count').textContent(),/2/);assert.equal(await page.locator('[data-file-id="f1"] input').isChecked(),true);
    await page.locator('[data-file-mode="tree"]').click();assert.equal(await page.locator('[data-file-id]').count(),1);assert.equal(await page.locator('[data-file-id="f2"] input').isChecked(),true);
    await page.locator('.folder-up').click();assert.equal(await page.locator('.folder-row').count(),1);
    await page.locator('[data-folder-root]').click();
    await page.locator('#select-all').click();assert.match(await page.locator('#selected-count').textContent(),/3/);await page.locator('#select-all').click();assert.match(await page.locator('#selected-count').textContent(),/1/);
    await page.locator('#clear-selection').click();await page.locator('[data-file-mode="flat"]').click();
    await page.reload();await page.waitForSelector('.course-card');await page.locator('.course-card').click();assert.equal(await page.locator('[data-file-mode="flat"]').getAttribute('aria-pressed'),'true');
    await page.waitForSelector('#file-list tr');assert.equal(await page.locator('#file-list tr').count(),3);assert.equal(await page.locator('#file-list img').count(),0);
    await page.locator('#select-all').click();assert.equal(await page.locator('#download').isEnabled(),true);assert.match(await page.locator('#selected-count').textContent(),/3/);
    assert.equal(await page.locator('#select-all').textContent(),'全不选');assert.equal(await page.locator('#check-all').isChecked(),true);
    await page.locator('#select-all').click();assert.equal(await page.locator('#download').isDisabled(),true);assert.equal(await page.locator('#select-all').textContent(),'全选');assert.equal(await page.locator('#check-all').isChecked(),false);
    await page.locator('#select-all').click();assert.match(await page.locator('#selected-count').textContent(),/3/);
    await page.locator('#preserve-structure').check();await page.waitForFunction(()=>!document.getElementById('preserve-structure').disabled&&document.getElementById('preserve-structure').checked);assert.equal(data.preserveStructure,true);
    await page.locator('#preserve-structure').uncheck();await page.waitForFunction(()=>!document.getElementById('preserve-structure').disabled&&!document.getElementById('preserve-structure').checked);assert.equal(data.preserveStructure,false);
    await page.locator('#type-filter').selectOption('pdf');assert.equal(await page.locator('#file-list tr').count(),1);
    await page.locator('#clear-selection').click();
    await page.locator('[data-select-type="pdf"]').click();assert.match(await page.locator('#selected-count').textContent(),/1/);assert.equal(await page.locator('[data-select-type="pdf"]').getAttribute('aria-pressed'),'true');
    await page.locator('[data-select-type="ppt"]').click();assert.equal(await page.locator('#file-list tr').count(),1);assert.equal(await page.locator('#type-filter').inputValue(),'pdf');assert.match(await page.locator('#selected-count').textContent(),/2/);
    await page.locator('[data-select-type="pdf"]').click();assert.match(await page.locator('#selected-count').textContent(),/1/);assert.equal(await page.locator('[data-select-type="pdf"]').getAttribute('aria-pressed'),'false');assert.equal(await page.locator('[data-select-type="ppt"]').getAttribute('aria-pressed'),'true');
    await page.locator('[data-select-type="ppt"]').click();assert.equal(await page.locator('#download').isDisabled(),true);
    await page.locator('[data-select-type="image"]').click();assert.match(await page.locator('#selected-count').textContent(),/1/);await page.locator('[data-select-type="image"]').click();assert.equal(await page.locator('#download').isDisabled(),true);
    await page.locator('#invert-selection').click();assert.match(await page.locator('#selected-count').textContent(),/1/);await page.locator('#invert-selection').click();assert.equal(await page.locator('#download').isDisabled(),true);
    await page.locator('#check-all').check();await page.locator('#download').click();await page.waitForFunction(()=>document.getElementById('toast').textContent.includes('已加入'));assert.deepEqual(posted,{ids:['f1'],preserveStructure:false});await page.waitForTimeout(400);assert.equal(await page.locator('#file-view').isVisible(),true);assert.equal(await page.locator('#download-view').isVisible(),false);
    data.historyLimit=200;data.tasks=[{id:'done',name:'完成.pdf',status:'done',course:'测试',folder:'资料',received:10,total:10},{id:'failed',name:'失败.pdf',status:'failed',course:'测试',folder:'资料',error:'网络错误'},{id:'cancelled',name:'取消.pdf',status:'cancelled',course:'测试',folder:'资料'},{id:'active',name:'下载中.pdf',status:'downloading',course:'测试',folder:'资料',received:1,total:10},{id:'waiting',name:'等待.pdf',status:'waiting',course:'测试',folder:'资料'}];
    await page.locator('#nav-downloads').click();await page.waitForSelector('[data-task-id="done"]');assert.equal(await page.locator('.delete-task').count(),5);
    await page.locator('[data-task-id="done"] .task-actions button').first().click();await page.waitForFunction(()=>document.getElementById('toast').textContent.includes('资源管理器'));assert.ok(requests.some(x=>x.endpoint==='/api/reveal'&&x.request.id==='done'));
    await page.locator('#clear-invalid').click();await page.waitForSelector('[data-task-id="failed"]',{state:'detached'});assert.equal(await page.locator('[data-task-id="cancelled"]').count(),0);assert.equal(await page.locator('[data-task-id="active"]').count(),1);
    await page.locator('#clear-completed').click();await page.waitForSelector('[data-task-id="done"]',{state:'detached'});assert.equal(await page.locator('#clear-completed').isDisabled(),true);
    page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'删除任务 下载中.pdf',exact:true}).click();await page.waitForSelector('[data-task-id="active"]',{state:'detached'});assert.ok(requests.some(x=>x.endpoint==='/api/tasks/delete'&&x.request.id==='active'));
    page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'删除任务 等待.pdf',exact:true}).click();await page.waitForSelector('#download-empty',{state:'visible'});
    await page.locator('#settings').click();await page.locator('#history-limit').fill('50');await page.locator('#settings-form button[type="submit"]').click();await page.waitForFunction(()=>!document.getElementById('settings-dialog').open&&document.getElementById('download-summary').textContent.includes('50'));assert.equal(settingsPosted.historyLimit,50);
    await page.locator('#nav-courses').click();await page.locator('.course-card').click();await page.locator('#open-bank').click();await page.waitForSelector('.bank-question');assert.equal(await page.locator('.bank-assignment').count(),1);assert.equal(await page.locator('#export-bank').isEnabled(),true);await page.waitForFunction(()=>document.querySelector('.question-image')?.naturalWidth===1);
    await page.locator('.bank-answers summary').click();assert.match(await page.locator('.bank-answers').textContent(),/我的作答（不代表正确答案）/);await page.locator('#export-bank').click();await page.waitForSelector('#open-bank-export',{state:'visible'});assert.ok(requests.some(x=>x.endpoint==='/api/bank/export'&&x.request.assignmentIds[0]==='work1'));
    data.profile={loggedIn:true,name:'测试昵称',avatar:'/api/profile/avatar?v=fixture'};await page.waitForSelector('#login .profile-button-name');assert.equal(await page.locator('#login .profile-button-name').textContent(),'测试昵称');await page.waitForFunction(()=>document.querySelector('#login img')?.naturalWidth===1);await page.locator('#login').click();assert.equal(await page.locator('#account-dialog').evaluate(e=>e.open),true);assert.equal(await page.locator('#profile-menu-name').textContent(),'测试昵称');await page.getByRole('button',{name:'关闭',exact:true}).click();data.profile={loggedIn:false,name:'',avatar:''};await page.waitForFunction(()=>!document.getElementById('login').classList.contains('logged-in')&&document.getElementById('login').textContent.includes('登录学习通'));assert.equal(await page.locator('#login img').count(),0);
    assert.deepEqual(errors,[]);console.log('UI PASS: folder modes, I/O name, structure switch, records, image question bank, export, verified profile/avatar menu and signed-out state');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
