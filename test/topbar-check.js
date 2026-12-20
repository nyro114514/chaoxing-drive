'use strict';
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({channel:'msedge',headless:true});try{
  for(const viewport of [{width:1440,height:900},{width:480,height:850}]){
    const page=await browser.newPage({viewport});await page.goto('http://127.0.0.1:18763/');await page.waitForSelector('.course-card');
    const measure=()=>page.evaluate(()=>Object.fromEntries(['header','.brand','.search','#settings','#account'].map(s=>{const r=document.querySelector(s).getBoundingClientRect();return[s,{top:r.top,bottom:r.bottom}];})));
    const before=await measure();await page.evaluate(()=>window.scrollTo(0,1100));assert.ok(await page.evaluate(()=>window.scrollY)>100);
    const after=await measure();for(const key of Object.keys(before)){assert.ok(Math.abs(before[key].top-after[key].top)<1,'topbar moved: '+key);assert.ok(after[key].top>=0);}
    assert.equal(after.header.top,0);await page.locator('#settings').click();assert.equal(await page.locator('#settings-dialog').evaluate(x=>x.open),true);await page.locator('#settings-dialog [data-close]').click();await page.close();
  }
  console.log('TOPBAR PASS: desktop/mobile scrolling keeps brand, search, settings and account fixed; controls remain clickable');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
