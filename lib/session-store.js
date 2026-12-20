'use strict';
const {spawn}=require('node:child_process');
const fs=require('node:fs/promises');
// Windows DPAPI：会话仅能由当前 Windows 用户解密，明文不写入磁盘。
function protect(input,decrypt=false){
  if(process.platform!=='win32')return Promise.reject(Error('当前版本的会话加密仅支持 Windows'));
  return new Promise((resolve,reject)=>{
    const method=decrypt?'Unprotect':'Protect';
    const script=`$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); $r=[Security.Cryptography.ProtectedData]::${method}($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([Convert]::ToBase64String($r))`;
    const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,stdio:['pipe','pipe','ignore']});let output='';
    const timeout=setTimeout(()=>{child.kill();reject(Error('本机登录状态加密超时'));},15000);
    child.on('error',e=>{clearTimeout(timeout);reject(e);});
    child.stdout.on('data',chunk=>{output+=chunk;if(output.length>8000000){child.kill();reject(Error('登录状态过大'));}});
    child.stdin.on('error',()=>{});child.stdin.end(Buffer.from(input).toString('base64'));
    child.on('close',code=>{clearTimeout(timeout);if(code!==0)reject(Error('无法处理本机加密登录状态'));else resolve(Buffer.from(output.trim(),'base64'));});
  });
}
async function save(file,cookies){const encrypted=await protect(JSON.stringify(cookies));await fs.writeFile(file+'.tmp',encrypted);await fs.rename(file+'.tmp',file);}
async function load(file){return JSON.parse((await protect(await fs.readFile(file),true)).toString('utf8'));}
module.exports={save,load};
