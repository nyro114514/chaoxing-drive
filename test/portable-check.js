'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),net=require('node:net'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{spawn,spawnSync}=require('node:child_process');
const {chromium}=require('playwright-core');
(async()=>{
  const report=JSON.parse(await fs.readFile(path.join(__dirname,'../test-output/clean-package.json'),'utf8'));
  const destination=await fs.mkdtemp(path.join(__dirname,'../test-output/portable-'));
  const extracted=spawnSync('python',['-m','zipfile','-e',report.archive,destination],{encoding:'utf8',windowsHide:true});
  assert.equal(extracted.status,0,extracted.stderr);
  const root=path.join(destination,'学习通课件库-便携纯净版'),data=path.join(root,'data');
  assert.equal(await fs.stat(data).then(()=>true,()=>false),false);
  const manifest=await fs.readFile(path.join(root,'MANIFEST.sha256'),'utf8');
  for(const line of manifest.trim().split(/\r?\n/)){
    const [,hash,relative]=line.match(/^([a-f0-9]{64})  (.+)$/);
    assert.equal(crypto.createHash('sha256').update(await fs.readFile(path.join(root,relative))).digest('hex'),hash,relative);
  }
  const decoy=path.join(destination,'decoy');await fs.mkdir(decoy);
  await fs.writeFile(path.join(decoy,'catalog.json'),JSON.stringify({courses:[{id:'must-not-load',name:'DECOY'}],files:[],directories:[]}));
  const port=await new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const n=s.address().port;s.close(()=>resolve(n));});});
  const env={...process.env,XUEXI_DATA:decoy,XUEXI_PORT:String(port),PATH:process.env.SystemRoot+'\\System32'};
  let child,browser;
  try{
    child=spawn(path.join(root,'runtime/node.exe'),['server.js'],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
    await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('Portable startup timed out')),15000);child.once('error',reject);child.stdout.on('data',b=>{if(b.toString().includes('XuexiDrive http')){clearTimeout(t);resolve();}});child.stderr.on('data',b=>process.stderr.write(b));});
    const address=`http://127.0.0.1:${port}`;
    const state=await fetch(address+'/api/state',{headers:{'X-Xuexi-Drive':'1'}}).then(r=>r.json());
    assert.equal(state.app,'XuexiDrive');for(const key of ['courses','files','tasks','banks'])assert.deepEqual(state[key],[],key);
    assert.equal(state.profile.loggedIn,false);assert.equal(state.profile.name,'');assert.equal(state.profile.avatar,'');
    assert.equal(state.browserOpen,false);assert.equal(state.loginOpen,false);assert.equal(state.historyLimit,200);assert.equal(state.preserveStructure,false);
    assert.equal((await fs.stat(data)).isDirectory(),true);
    assert.equal(await fs.stat(path.join(data,'session.dpapi')).then(()=>true,()=>false),false);
    browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage();await page.goto(address);await page.waitForSelector('#login');
    assert.match(await page.locator('#login').innerText(),/登录学习通/);
    assert.equal(await page.locator('.course-card').count(),0);
    await browser.close();browser=null;
    const exited=new Promise(resolve=>child.once('exit',resolve));
    await fetch(address+'/api/shutdown',{method:'POST',headers:{'X-Xuexi-Drive':'1','Content-Type':'application/json'},body:'{}'});await exited;child=null;
    assert.equal(JSON.parse(await fs.readFile(path.join(decoy,'catalog.json'),'utf8')).courses[0].id,'must-not-load');
    console.log('PORTABLE PASS: ZIP hashes verified; bundled runtime starts without system Node/npm; fresh login and empty records; portable data ignores external state; clean UI loads');
  }finally{await browser?.close();if(child)child.kill();}
})().catch(e=>{console.error(e);process.exitCode=1;});
