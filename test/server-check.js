'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),net=require('node:net'),{spawn}=require('node:child_process'),assert=require('node:assert/strict');
(async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'xuexi-server-'));let child;
  try{
    const files=path.join(root,'files');await fs.mkdir(files);for(const id of ['a','b','e'])await fs.writeFile(path.join(files,id),'saved-file');
    const tasks=[['a','done',1],['b','done',2],['c','failed',3],['d','cancelled',4],['e','done',5]].map(([id,status,created])=>({id,status,created,path:path.join(files,id),name:id,course:'测试',folder:'资料'}));
    await fs.writeFile(path.join(root,'history.json'),JSON.stringify(tasks));await fs.writeFile(path.join(root,'config.json'),JSON.stringify({downloadDir:files,historyLimit:200}));
    const port=await new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
    child=spawn(process.execPath,[path.join(__dirname,'../server.js')],{env:{...process.env,XUEXI_DATA:root,XUEXI_PORT:String(port)},windowsHide:true,stdio:['ignore','pipe','pipe']});
    await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('测试服务启动超时')),10000);child.on('error',e=>{clearTimeout(t);reject(e);});child.stdout.on('data',chunk=>{if(chunk.toString().includes('XuexiDrive http')){clearTimeout(t);resolve();}});});
    const base=`http://127.0.0.1:${port}/api/`;
    const api=async(endpoint,b)=>{const r=await fetch(base+endpoint,{method:b===undefined?'GET':'POST',headers:{'X-Xuexi-Drive':'1','Content-Type':'application/json'},...(b===undefined?{}:{body:JSON.stringify(b)})});return {status:r.status,data:await r.json()};};
    assert.equal((await api('state')).data.tasks.length,5);assert.equal((await api('tasks/delete',{id:'a'})).data.count,1);assert.equal(await fs.readFile(path.join(files,'a'),'utf8'),'saved-file');
    assert.equal((await api('profile')).data.loggedIn,false);
    assert.equal((await api('state')).data.preserveStructure,false);assert.equal((await api('settings',{preserveStructure:'false'})).status,400);assert.equal((await api('settings',{preserveStructure:true})).status,200);assert.equal((await api('state')).data.preserveStructure,true);
    assert.equal((await api('tasks/clear',{kind:'invalid'})).data.count,2);assert.equal((await api('settings',{historyLimit:0})).status,400);assert.equal((await api('settings',{historyLimit:1})).status,200);
    const state=(await api('state')).data;assert.equal(state.historyLimit,1);assert.deepEqual(state.tasks.map(t=>t.id),['e']);assert.equal(await fs.readFile(path.join(files,'b'),'utf8'),'saved-file');
    assert.equal((await api('tasks/clear',{kind:'completed'})).data.count,1);assert.equal((await api('state')).data.tasks.length,0);assert.equal(await fs.readFile(path.join(files,'e'),'utf8'),'saved-file');
    const config=JSON.parse(await fs.readFile(path.join(root,'config.json'),'utf8'));assert.equal(config.historyLimit,1);assert.equal(config.preserveStructure,true);
    await api('shutdown',{});await new Promise(resolve=>child.once('exit',resolve));child=null;
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(root,'history.json'),'utf8')),[]);console.log('HTTP PASS: clear invalid, clear completed, per-task deletion, cap validation, persistence, downloaded files retained');
  }finally{if(child){child.kill();await new Promise(resolve=>child.once('exit',resolve));}await fs.rm(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
