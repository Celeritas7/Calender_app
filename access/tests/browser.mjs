import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
const root=fileURLToPath(new URL('../.n5b-stage/',import.meta.url)),out=fileURLToPath(new URL('../../tools/shots/n5b-signed/',import.meta.url));
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
 try{
  const f=path.resolve(root,'.'+new URL(req.url,'http://127.0.0.1').pathname),file=f===path.resolve(root)?path.join(root,'index.html'):f;
  if(!file.startsWith(root))throw Error('outside stage');
  const body=await readFile(file);res.writeHead(200,{'content-type':types[path.extname(file)]||'application/octet-stream'});res.end(body);
 }catch(e){res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port,browser=await chromium.launch();
await mkdir(out,{recursive:true});
const writes=p=>p.evaluate(()=>CalN5BFixture.calls().filter(x=>x.name==='ga_calendar_shared_write'));
const state=p=>p.evaluate(()=>calHub.writer.state());
const count=(p,n)=>p.waitForFunction(n=>calHub.writer?.state().drafts.length===n,n);
const open=p=>p.evaluate(()=>openSukkiri());
const action=(p,name,id)=>p.locator('[data-n5b="'+name+'"]'+(id?'[data-draft="'+id+'"]':''));
const waitOwner=(p,owner)=>p.waitForFunction(o=>calHub.writer?.owner===o&&document.getElementById('login-screen').style.display==='none',owner);
async function pageFor(ctx,width){
 const page=await ctx.newPage();await page.setViewportSize({width,height:844});
 const errors=[],external=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===base)return r.continue();external.push(u.origin);return r.abort();});
 page.on('dialog',d=>d.accept());
 await page.goto(base+'/index.html',{waitUntil:'load'});
 await page.waitForFunction(()=>typeof CalN5BUI==='object'&&typeof CalN5BFixture==='object');
 return {page,errors,external};
}
try{
 const ctx=await browser.newContext({serviceWorkers:'block'}),{page:p,errors,external}=await pageFor(ctx,360);
 const {A,B}=await p.evaluate(()=>({A:CalN5BFixture.A,B:CalN5BFixture.B}));
 await p.evaluate(()=>{
  localStorage.setItem('calapp_sukkiri','{"legacy":"retained"}');localStorage.setItem('akatsuki_seen_cal_v2','old-cache');
  CalN5BFixture.legacy(CalN5BFixture.A,CalN5B.target('show'),{op:'put',value:true});
  CalN5BFixture.remote(CalN5BFixture.A,[{path:'cycles',owner_app:'sukkiri',seq:1,scalar:null,items:[{id:'sk_home',kind:'home',name:'Remote home',every:14,anchor:'2026-11-29',color:'#123456'}]},
   {path:'garbage',owner_app:'sukkiri',seq:2,scalar:null,items:[{id:'g_safe',label:'<b id="n5b-injected">Literal garbage</b>',short:'Literal',icon:'trash',days:[0,1,2,3,4,5,6],weeks:[],color:'#123456'}]}]);
 });
 await p.locator('#n5b-signin-a').click();await waitOwner(p,A);
 await p.waitForFunction(()=>sk.cycles.some(c=>c.id==='sk_home')&&skGarbRemote);
 await p.waitForFunction(()=>document.getElementById('sk-trash-strip')?.textContent.includes('<b id="n5b-injected">Literal garbage</b>'));
 assert.equal(await p.locator('#n5b-injected').count(),0);
 assert.equal(await p.locator('.sk-wm[id="n5b-injected"]').count(),0);
 await open(p);await action(p,'inventory').click();await action(p,'apply-review','show').waitFor();
 await action(p,'apply-review','show').click();await p.waitForFunction(()=>calHub.writer.state().reviews.some(r=>r.target.path==='show'));
 await p.locator('#sk-show').uncheck();await count(p,1);
 let d=(await state(p)).drafts[0];assert.equal(d.target.path,'show');assert.equal(d.change.value,false);assert.ok(d.base.revision);
 assert.equal((await writes(p)).length,0);
 await action(p,'prepare',d.id).click();await p.waitForFunction(()=>!!calHub.writer.state().drafts[0].intent);
 const original=(await state(p)).drafts[0].intent;
 await p.evaluate(()=>CalN5BFixture.loseNextReply());await action(p,'send',d.id).click();
 await p.waitForFunction(()=>document.getElementById('n5b-status').textContent.includes('not confirmed'));
 assert.equal(Object.keys(await p.evaluate(()=>CalN5BFixture.server().receipts)).length,1);
 await p.reload({waitUntil:'load'});await waitOwner(p,A);await open(p);
 d=(await state(p)).drafts[0];assert.deepEqual(d.intent,original);
 await action(p,'send',d.id).click();await action(p,'confirm',d.id).waitFor();
 assert.equal((await writes(p))[0].args.p_request_id,original.requestId);
 await action(p,'confirm',d.id).click();await count(p,0);
 assert.equal((await state(p)).history[0].resolution,'saved');
 // Actual settings handlers: stable digital key, unsent edits separate.
 await p.locator('#sk-radd').click();await count(p,1);
 const created=(await state(p)).drafts[0];assert.equal(created.target.path,'cycles');assert.equal(created.change.value.kind,'digital');
 await p.locator('[data-cn="'+created.change.value.id+'"]').fill('N5B 日本語');
 // Quote-bearing names round-trip through the existing input attribute as text.
 await p.locator('[data-cn="'+created.change.value.id+'"]').fill('Quote " data-n5b-probe="literal');
 await p.waitForFunction(()=>calHub.writer.state().drafts.some(d=>d.change.value?.name==='Quote " data-n5b-probe="literal'));
 await open(p);assert.equal(await p.locator('[data-cn="'+created.change.value.id+'"]').inputValue(),'Quote " data-n5b-probe="literal');
 assert.equal(await p.locator('[data-n5b-probe]').count(),0);
 await p.locator('[data-cn="'+created.change.value.id+'"]').fill('N5B 日本語');
 await p.waitForFunction(()=>calHub.writer.state().drafts.at(-1)?.change.value?.name==='N5B 日本語');
 let list=(await state(p)).drafts;assert.ok(list.every(x=>x.target.path==='cycles'));
 const latest=list.at(-1);
 for(const old of list.filter(x=>x.id!==latest.id)){
  await action(p,'local-only',old.id).click();await p.waitForFunction(id=>!calHub.writer.state().drafts.some(d=>d.id===id),old.id);
 }
 d=(await state(p)).drafts.find(x=>x.id===latest.id);
 await action(p,'review-draft',d.id).click();await action(p,'prepare-reviewed',d.id).waitFor();
 await action(p,'prepare-reviewed',d.id).click();await p.waitForFunction(id=>!!calHub.writer.state().drafts.find(d=>d.id===id)?.intent,d.id);
 const pending=(await state(p)).drafts.find(x=>x.id===d.id).intent;
 // Late A reply across A/B/A must not close or expose A's original draft.
 await p.evaluate(()=>{window.n5bHeld=CalN5BFixture.holdNextWrite();});
 await action(p,'send',d.id).click();await p.evaluate(()=>window.n5bHeld.begun);
 await p.evaluate(()=>CalN5BFixture.signIn(CalN5BFixture.B));await waitOwner(p,B);await open(p);
 assert.equal((await state(p)).drafts.length,0);assert.equal((await p.locator('#n5b-recovery').textContent()).includes('N5B 日本語'),false);
 await p.evaluate(()=>window.n5bHeld.release());
 await p.evaluate(()=>CalN5BFixture.signIn(CalN5BFixture.A));await waitOwner(p,A);await open(p);
 assert.deepEqual((await state(p)).drafts.find(x=>x.id===d.id).intent,pending);
 await action(p,'send',d.id).click();await action(p,'confirm',d.id).waitFor();await action(p,'confirm',d.id).click();
 await p.waitForFunction(id=>!calHub.writer.state().drafts.some(d=>d.id===id),d.id);
 // Actual day editor: an offline away change is a local draft, not a network send.
 await p.evaluate(()=>{closeSukkiri();CalN5BFixture.offline(true);const k=dk(15);openModal(k,calData[k]);});
 await p.locator('#sk-away-chk').check();await p.waitForFunction(()=>calHub.writer.state().drafts.some(d=>d.target.path==='away'));
 assert.equal((await writes(p)).some(x=>x.args.p_target.path==='away'),false);
 await p.evaluate(()=>{closeModal();openSukkiri();CalN5BFixture.offline(false);});
 assert.deepEqual(await p.evaluate(()=>[localStorage.getItem('calapp_sukkiri'),localStorage.getItem('akatsuki_seen_cal_v2')]),['{"legacy":"retained"}','old-cache']);
 // Two real tabs retain independent drafts; no stale replacement of the shared saved view.
 const other=await pageFor(ctx,1280),q=other.page;await q.evaluate(()=>CalN5BFixture.signIn(CalN5BFixture.A));await waitOwner(q,A);await open(q);
 const oldCount=(await state(p)).drafts.length;
 await Promise.all([p.locator('#sk-wm').uncheck(),q.locator('#sk-show').check()]);
 await p.waitForFunction(n=>calHub.writer.state().drafts.length>=n+2,oldCount);
 const both=(await state(p)).drafts;assert.ok(both.some(d=>d.target.path==='wm'));assert.ok(both.some(d=>d.target.path==='show'));
 for(const [pg,w] of [[p,360],[q,1280]]){
  assert.equal(await pg.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
  await pg.screenshot({path:path.join(out,'recovery-'+w+'.png'),fullPage:true});
 }
 assert.deepEqual(errors,[]);assert.deepEqual(other.errors,[]);assert.deepEqual(external,[]);assert.deepEqual(other.external,[]);
 await ctx.close();console.log('PASS N5B actual settings/day controls, lost reply reload, A-B-A, two real tabs, 360/1280 px, zero page errors or external requests');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
