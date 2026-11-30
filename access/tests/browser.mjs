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
  const F=CalN5BFixture,T=(path,key)=>({doc:'calapp_sukkiri',app:'sukkiri',path,key});
  F.legacy(F.A,T('cycles','sk_home'),{op:'put',value:{id:'sk_home',kind:'home',name:'Remote home',every:14,anchor:'2026-11-29',color:'#123456'}});
  F.legacy(F.A,T('garbage','g_safe'),{op:'put',value:{id:'g_safe',label:'<b id="n5b-injected">Literal garbage</b>',short:'Literal',icon:'trash',days:[0,1,2,3,4,5,6],weeks:[],color:'#123456'}});
 });
 await p.locator('#n5b-signin-a').click();await waitOwner(p,A);
 await p.waitForFunction(()=>sk.cycles.some(c=>c.id==='sk_home')&&skGarbRemote);
 await p.waitForFunction(()=>document.getElementById('sk-trash-strip')?.textContent.includes('<b id="n5b-injected">Literal garbage</b>'));
 assert.equal(await p.locator('#n5b-injected').count(),0);
 assert.equal(await p.locator('.sk-wm[id="n5b-injected"]').count(),0);
 await open(p);await action(p,'inventory').click();await action(p,'apply-review','show').waitFor();
 // The real DOM must contain the evidence the user is asked to review.
 const sharedCard=action(p,'apply-review','show').locator('..');
 assert.ok((await sharedCard.locator('pre').textContent()).includes('"revision"'));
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
 const sharedProof=p.locator('[data-draft-card="'+d.id+'"] pre');
 const shownProof=await sharedProof.allTextContents();
 assert.ok(shownProof.some(v=>v.includes(original.requestId)&&v.includes('"current"')));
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
 // N5R-A: real local garbage editor in two same-owner tabs without a remote
 // garbage overlay. This is the exact path the Review 1 failure lost.
 const localCtx=await browser.newContext({serviceWorkers:'block'});
 try{
  const left=await pageFor(localCtx,1280),right=await pageFor(localCtx,360),x=left.page,y=right.page;
  for(const pg of [x,y]){
   await pg.evaluate(()=>CalN5BFixture.signIn(CalN5BFixture.A));await waitOwner(pg,A);
   await pg.waitForFunction(()=>typeof calHubWatching==='function'&&!skGarbRemote);
   await open(pg);
  }
  const initial=await y.evaluate(()=>JSON.parse(JSON.stringify(sk.garbage)));
  const originalLabel=initial.find(g=>g.id==='g1').label;
  await x.locator('#sk-show').uncheck();await x.waitForFunction(()=>calHub.writer.state().view?.show===false);
  await y.locator('[data-gl="g1"]').fill('Stale local garbage 日本語');
  await y.waitForFunction(()=>calHub.writer.state().localDrafts.length===1);
  const retained=(await state(y)).localDrafts[0];
  await y.waitForFunction(()=>document.getElementById('n5b-status').textContent.includes('fallback draft was retained'));
  assert.deepEqual(retained.before,initial);assert.equal(retained.after.find(g=>g.id==='g1').label,'Stale local garbage 日本語');
  assert.equal((await state(x)).view.show,false);assert.deepEqual((await state(x)).view.garbage,initial);
  assert.equal((await state(y)).drafts.length,1);
  await y.evaluate(()=>CalN5BFixture.signIn(CalN5BFixture.B));await waitOwner(y,B);await open(y);
  assert.deepEqual((await state(y)).localDrafts,[]);assert.equal((await y.locator('#n5b-recovery').textContent()).includes('Stale local garbage 日本語'),false);
  await y.evaluate(()=>CalN5BFixture.signIn(CalN5BFixture.A));await waitOwner(y,A);
  await y.reload({waitUntil:'load'});await waitOwner(y,A);await y.waitForFunction(()=>typeof calHubWatching==='function'&&!skGarbRemote);await open(y);
  assert.deepEqual((await state(y)).localDrafts,[retained]);
  assert.equal(await y.locator('[data-gl="g1"]').inputValue(),originalLabel);
  // A newer fallback is committed while the older proposal remains stored.
  await x.locator('[data-gl="g1"]').fill('Newer saved fallback');
  await x.waitForFunction(()=>calHub.writer.state().view.garbage.find(g=>g.id==='g1').label==='Newer saved fallback');
  const latest=(await state(x));
  // Explicitly refresh the local comparison: a suspended tab need not
  // deliver its storage event before the user returns to the review.
  await y.bringToFront();
  await open(y);
  await action(y,'refresh-fallback').click();
  const displayed=y.locator('[data-local-draft-card="'+retained.id+'"]');
  const comparison=await displayed.locator('pre').allTextContents();
  assert.deepEqual(comparison.map(v=>JSON.parse(v)),[retained.before,latest.view.garbage,retained.after],
    'Original, current and proposed fallback must all be rendered before a decision');
  assert.deepEqual((await state(y)).localDrafts,[retained]);
  await action(y,'apply-fallback',retained.id).click();
  await y.waitForFunction(()=>calHub.writer.state().localDrafts.length===0);
  const resolved=await state(y);assert.equal(resolved.view.show,false);
  assert.deepEqual(resolved.drafts,latest.drafts);assert.deepEqual(resolved.reviews,latest.reviews);
  assert.deepEqual(resolved.view.garbage,retained.after);
  assert.deepEqual(resolved.localHistory[0],{draft:retained,resolution:'applied',previous:latest.view.garbage});
  await y.waitForFunction(()=>document.querySelector('[data-gl="g1"]')?.value==='Stale local garbage 日本語');
  const localHistory=y.locator('#n5b-recovery details').filter({hasText:'Retained fallback history'});
  assert.deepEqual(JSON.parse(await localHistory.locator('pre').textContent()),resolved.localHistory);
  // The left tab still displays its previous fallback. Its explicit change is
  // retained as a new local-only draft; keeping saved data does not discard it.
  await x.locator('[data-gl="g1"]').fill('Another stale proposal');
  await x.waitForFunction(()=>calHub.writer.state().localDrafts.length===1);
  const second=(await state(x)).localDrafts[0];
  await action(x,'keep-fallback',second.id).click();await x.waitForFunction(()=>calHub.writer.state().localDrafts.length===0);
  const kept=await state(x);assert.deepEqual(kept.view.garbage,retained.after);
  assert.equal(kept.localHistory[1].resolution,'kept-current');assert.deepEqual(kept.localHistory[1].draft,second);
  assert.equal((await writes(x)).length+(await writes(y)).length,0);
  for(const page of [x,y])assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
  await y.screenshot({path:path.join(out,'n5r-a-local-fallback.png'),fullPage:true});
  assert.deepEqual(left.errors,[]);assert.deepEqual(right.errors,[]);assert.deepEqual(left.external,[]);assert.deepEqual(right.external,[]);
  console.log('PASS N5R-A real fallback controls: stale local-only edit, account isolation, reload, newer fallback review, keep/apply history, zero server writes');
 }finally{await localCtx.close();}
 // N5R-C: a real copied Calendar uses candidate-28 shaped collections only.
 const remoteCtx=await browser.newContext({serviceWorkers:'block'});
 try{
  const left=await pageFor(remoteCtx,360),x=left.page;
  const keys={cycles:'cal-n5r-c-v1:'+A+':cycles',garbage:'cal-n5r-c-v1:'+A+':garbage'};
  await x.evaluate(()=>{
   const F=CalN5BFixture,T=(path,key)=>({doc:'calapp_sukkiri',app:'sukkiri',path,key});
   localStorage.setItem('calapp_sukkiri','legacy remote bytes');
   F.legacy(F.A,T('cycles','sk_sk_home'),{op:'put',value:{id:'sk_home',kind:'home',name:'Literal " data-n5r-probe="text',every:7,anchor:'2026-11-29',color:'#123456',wk:true}});
   F.legacy(F.A,T('garbage','g_remote'),{op:'put',value:{id:'g_remote',label:'Remote garbage',short:'R',icon:'trash',color:'#abcdef',days:[0,1,2,3,4,5,6],weeks:[]}});
  });
  await x.evaluate(()=>CalN5BFixture.signIn(CalN5BFixture.A));await waitOwner(x,A);
  await x.waitForFunction(()=>sk.cycles.some(c=>c.id==='sk_home')&&skGarbRemote);
  await open(x);
  assert.ok((await x.locator('#sk-ov').textContent()).includes('Remote garbage'));
  assert.equal(await x.locator('[data-n5r-probe]').count(),0);
  const localJournal=await state(x);
  const saved=await x.evaluate(k=>[localStorage.getItem(k.cycles),localStorage.getItem(k.garbage)],keys);
  assert.ok(saved.every(Boolean));
  // Offline cold reopen loads exact same-owner cache before any network reply.
  await x.evaluate(()=>CalN5BFixture.offline(true));await x.reload({waitUntil:'load'});await waitOwner(x,A);
  await x.waitForFunction(()=>sk.cycles.some(c=>c.id==='sk_home')&&skGarbRemote);
  await x.waitForFunction(()=>calHub.cachedSukkiri().details.cycles.note.includes('held'));
  assert.deepEqual(await x.evaluate(k=>[localStorage.getItem(k.cycles),localStorage.getItem(k.garbage)],keys),saved);
  await x.evaluate(()=>CalN5BFixture.signIn(CalN5BFixture.B));await waitOwner(x,B);await open(x);
  assert.equal(await x.evaluate(()=>sk.cycles.some(c=>c.id==='sk_home')),false);assert.equal(await x.evaluate(()=>skGarbRemote),false);
  await x.evaluate(()=>CalN5BFixture.signIn(CalN5BFixture.A));await waitOwner(x,A);
  await x.waitForFunction(()=>sk.cycles.some(c=>c.id==='sk_home')&&skGarbRemote);
  await x.evaluate(()=>{CalN5BFixture.offline(false);
   const F=CalN5BFixture;F.legacy(F.A,{doc:'calapp_sukkiri',app:'sukkiri',path:'cycles',key:'sk_sk_home'},{op:'remove'});
   F.overrideCollection(F.A,'garbage',{data:null,error:{code:'NETWORK'}});
  });
  await open(x);await action(x,'refresh-sukkiri').click();
  await x.waitForFunction(()=>calHub.cachedSukkiri().details.cycles.status==='deleted'&&!sk.cycles.some(c=>c.kind==='home')&&skGarbRemote);
  await x.waitForFunction(()=>calHub.cachedSukkiri().details.garbage.note.includes('held'));
  assert.ok((await x.locator('#n5r-c-remote-status').textContent()).includes('Home cycles: deleted'));
  assert.deepEqual((await state(x)),localJournal);
  // Complete the first explicit pair before arming the next held transport.
  await x.evaluate(()=>CalN5BUI.pull());
  // Keep the delayed cycles path in flight, then apply a new independent
  // garbage schedule. The UI must update before releasing the held read.
  await x.evaluate(()=>{
   const F=CalN5BFixture,t={doc:'calapp_sukkiri',app:'sukkiri',path:'garbage',key:'g_remote'},old=F.collection(F.A,'garbage').records[0].record.value;
   F.overrideCollection(F.A,'garbage',null);
   F.legacy(F.A,t,{op:'put',value:{...old,label:'Updated remote garbage',days:[2,5]}});
   window.n5rHeld=F.holdNextRemote('cycles');window.n5rPull=CalN5BUI.pull();
  });
  await x.evaluate(()=>window.n5rHeld.begun);
  await x.waitForFunction(()=>sk.garbage.some(g=>g.label==='Updated remote garbage'));
  assert.equal(await x.evaluate(()=>sk.cycles.some(c=>c.kind==='home')),false);
  // Switch A-B-A with an old response still pending. Its account epoch
  // cannot write either owner's new cache.
  await x.evaluate(()=>CalN5BFixture.signIn(CalN5BFixture.B));await waitOwner(x,B);
  assert.equal(await x.evaluate(()=>sk.garbage.some(g=>g.id==='g_remote')),false);
  await x.evaluate(()=>CalN5BFixture.signIn(CalN5BFixture.A));await waitOwner(x,A);
  await x.evaluate(()=>window.n5rHeld.release());await x.evaluate(()=>window.n5rPull);
  await x.waitForFunction(()=>!sk.cycles.some(c=>c.kind==='home')&&sk.garbage.some(g=>g.label==='Updated remote garbage'));
  // Physical absence, mixed legacy scalar + items, and malformed value
  // cannot masquerade as explicit deletion.
  await x.evaluate(()=>{
   const F=CalN5BFixture,T=(path,key)=>({doc:'calapp_sukkiri',app:'sukkiri',path,key});
   F.purge(F.A,T('cycles','sk_sk_home'));
   F.legacy(F.A,T('garbage',''),{op:'put',value:[]});
  });
  await open(x);await action(x,'refresh-sukkiri').click();
  await x.waitForFunction(()=>calHub.cachedSukkiri().details.cycles.note.includes('absent: retained')&&calHub.cachedSukkiri().details.garbage.note.includes('held'));
  assert.equal(await x.evaluate(()=>sk.cycles.some(c=>c.kind==='home')),false);
  assert.equal(await x.evaluate(()=>sk.garbage.some(g=>g.label==='Updated remote garbage')),true);
  // Explicit garbage tombstones allow the original local fallback to return;
  // no Sukkiri rule is copied into Calendar's saved editable local journal.
  await x.evaluate(()=>{
   const F=CalN5BFixture,T=(path,key)=>({doc:'calapp_sukkiri',app:'sukkiri',path,key});
   F.legacy(F.A,T('garbage',''),{op:'remove'});F.legacy(F.A,T('garbage','g_remote'),{op:'remove'});
  });
  await open(x);await action(x,'refresh-sukkiri').click();
  await x.waitForFunction(()=>calHub.cachedSukkiri().details.garbage.status==='deleted'&&!skGarbRemote);
  await x.locator('[data-gl="g1"]').waitFor();
  assert.equal(await x.locator('[data-gl="g1"]').inputValue(),'Burnable');
  await x.evaluate(()=>CalN5BFixture.offline(true));await x.reload({waitUntil:'load'});await waitOwner(x,A);
  await x.waitForFunction(()=>!sk.cycles.some(c=>c.kind==='home')&&!skGarbRemote);
  assert.equal(await x.evaluate(()=>localStorage.getItem('calapp_sukkiri')),'legacy remote bytes');
  assert.deepEqual(await state(x),localJournal);
  const other=await pageFor(remoteCtx,1280),y=other.page;
  await y.evaluate(()=>{CalN5BFixture.offline(true);CalN5BFixture.signIn(CalN5BFixture.A);});await waitOwner(y,A);
  await y.waitForFunction(()=>!sk.cycles.some(c=>c.kind==='home')&&!skGarbRemote);
  for(const page of [x,y]){
   await open(page);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
   assert.equal((await writes(page)).length,0);
   assert.equal(await page.evaluate(()=>CalN5BFixture.calls().some(c=>c.name==='legacy-grouped-read')),false);
  }
  await x.screenshot({path:path.join(out,'n5r-c-tombstone-mobile.png'),fullPage:true});
  await y.screenshot({path:path.join(out,'n5r-c-tombstone-desktop.png'),fullPage:true});
  assert.deepEqual(left.errors,[]);assert.deepEqual(other.errors,[]);assert.deepEqual(left.external,[]);assert.deepEqual(other.external,[]);
  console.log('PASS N5R-C explicit deletion, offline same-owner cache, independent path refresh, delayed account response, mixed/absence hold, garbage fallback, no writes');
 }finally{await remoteCtx.close();}
 // N5R-F1: reproduce a bounded invalid interval through the actual settings
 // input; a transport error is never enough to close the original intent.
 const rejectCtx=await browser.newContext({serviceWorkers:'block'});
 try{
  const left=await pageFor(rejectCtx,360),x=left.page;
  const initial=await x.evaluate(()=>{
   const F=CalN5BFixture,C=CalN5B,cycles=skDefaults().cycles.filter(c=>c.kind==='digital');
   localStorage.setItem('calapp_sukkiri','retained original legacy bytes');
   for(const c of cycles)F.legacy(F.A,C.target('cycles','sk_'+c.id),{op:'put',value:c});
   return cycles.map(c=>c.id);
  });
  const [firstId,secondId]=initial;
  await x.evaluate(()=>CalN5BFixture.signIn(CalN5BFixture.A));await waitOwner(x,A);
  await x.waitForFunction(()=>typeof calHubWatching==='function');await open(x);
  await action(x,'inventory').click();await action(x,'apply-review','sk_'+firstId).waitFor();
  await action(x,'apply-review','sk_'+firstId).click();
  await x.waitForFunction(id=>calHub.writer.state().reviews.some(r=>r.target.key==='sk_'+id),firstId);
  const interval=id=>x.locator('[data-ce="'+id+'"]');
  const changeInterval=async(id,v)=>{await interval(id).fill(String(v));await interval(id).press('Tab');await x.waitForFunction(({id,v})=>calHub.writer.state().drafts.some(d=>d.change.value?.id===id&&d.change.value?.every===v),{id,v});};
  await changeInterval(firstId,1.5);
  let original=(await state(x)).drafts.find(d=>d.change.value?.id===firstId);
  assert.ok(original.base);await action(x,'prepare',original.id).click();
  await x.waitForFunction(id=>!!calHub.writer.state().drafts.find(d=>d.id===id)?.intent,original.id);
  original=(await state(x)).drafts.find(d=>d.id===original.id);
  const before=await x.evaluate(()=>CalN5BFixture.server());
  await x.evaluate(()=>CalN5BFixture.failNextWrite('22023'));
  await action(x,'send',original.id).click();
  await x.waitForFunction(()=>document.getElementById('n5b-status').textContent.includes('not confirmed'));
  assert.equal(await action(x,'keep-rejected',original.id).count(),0);
  assert.deepEqual((await state(x)).drafts.find(d=>d.id===original.id),original);
  assert.deepEqual(await x.evaluate(()=>CalN5BFixture.server()),before);
  // The real rejection is recorded, but the reply is lost.
  await x.evaluate(()=>CalN5BFixture.loseNextReply());await action(x,'send',original.id).click();
  await x.waitForFunction(()=>Object.keys(CalN5BFixture.server().rejections).length===1);
  await x.waitForFunction(()=>document.getElementById('n5b-status').textContent.includes('not confirmed'));
  assert.equal(await action(x,'keep-rejected',original.id).count(),0);
  const recorded=await x.evaluate(()=>CalN5BFixture.server());
  assert.equal(recorded.seq,before.seq);assert.deepEqual(recorded.rows,before.rows);assert.deepEqual(recorded.receipts,before.receipts);
  await x.reload({waitUntil:'load'});await waitOwner(x,A);await open(x);
  assert.deepEqual((await state(x)).drafts.find(d=>d.id===original.id),original);
  await action(x,'send',original.id).click();await action(x,'keep-rejected',original.id).waitFor();
  let shown=(await x.locator('[data-draft-card="'+original.id+'"] pre').allTextContents()).map(JSON.parse).find(v=>v.status==='rejected');
  assert.equal(shown.request_id,original.intent.requestId);assert.equal(shown.replayed,true);
  assert.equal(shown.rejection_code,'invalid_value');assert.deepEqual(shown.change,original.change);
  // Account changes discard in-memory proof but not its owner's pending work.
  await x.evaluate(()=>CalN5BFixture.signIn(CalN5BFixture.B));await waitOwner(x,B);await open(x);
  assert.equal((await state(x)).drafts.length,0);assert.equal(await action(x,'keep-rejected',original.id).count(),0);
  await x.evaluate(()=>CalN5BFixture.signIn(CalN5BFixture.A));await waitOwner(x,A);await open(x);
  assert.equal(await action(x,'keep-rejected',original.id).count(),0);
  assert.deepEqual((await state(x)).drafts.find(d=>d.id===original.id),original);
  await action(x,'send',original.id).click();await action(x,'keep-rejected',original.id).waitFor();
  // Correct the actual Calendar interval, not the immutable pending request.
  await changeInterval(firstId,9);
  const corrected=(await state(x)).drafts.find(d=>d.change.value?.id===firstId&&d.change.value.every===9);
  assert.equal(corrected.intent,null);
  const correctionButton=()=>action(x,'correct-rejected',original.id).filter({hasText:'Archive rejection and retain this corrected draft'});
  await correctionButton().click();
  await x.waitForFunction(()=>document.getElementById('n5b-status').textContent.includes('Original displayed'));
  assert.ok((await state(x)).drafts.some(d=>d.id===original.id));
  // A changed server row must be shown as current data, never applied as
  // a successful receipt for the rejected original.
  await x.evaluate(id=>{
   const F=CalN5BFixture,C=CalN5B,t=C.target('cycles','sk_'+id);
   const v=Object.values(F.server().rows[F.A]).find(r=>r.item_key===t.key).value;
   F.legacy(F.A,t,{op:'put',value:{...v,name:'Newer server cycle'}});
  },firstId);
  await action(x,'send',original.id).click();
  await x.waitForFunction(id=>Array.from(document.querySelectorAll('[data-draft-card="'+id+'"] pre')).some(n=>n.textContent.includes('Newer server cycle')),original.id);
  const journal=await state(x),sentCount=(await writes(x)).length;
  shown=(await x.locator('[data-draft-card="'+original.id+'"] pre').allTextContents()).map(JSON.parse).find(v=>v.status==='rejected');
  assert.equal(shown.replayed,true);assert.equal(shown.current.record.value.name,'Newer server cycle');
  assert.equal(shown.rejected_revision,original.intent.expectedRevision);
  await x.screenshot({path:path.join(out,'n5r-f1-rejection-mobile.png'),fullPage:true});
  await correctionButton().click();
  await x.waitForFunction(id=>!calHub.writer.state().drafts.some(d=>d.id===id),original.id);
  const archived=await state(x);assert.deepEqual(archived.view,journal.view);assert.deepEqual(archived.reviews,journal.reviews);
  assert.deepEqual(archived.drafts,[corrected]);assert.deepEqual(archived.history.at(-1),{draft:original,resolution:'rejected-corrected',rejection:shown,correctedDraftId:corrected.id});
  assert.equal((await writes(x)).length,sentCount);assert.equal(await action(x,'prepare',corrected.id).count(),0);
  await action(x,'review-draft',corrected.id).click();await action(x,'prepare-reviewed',corrected.id).waitFor();
  await action(x,'prepare-reviewed',corrected.id).click();await x.waitForFunction(id=>!!calHub.writer.state().drafts.find(d=>d.id===id)?.intent,corrected.id);
  const next=(await state(x)).drafts[0];
  assert.notEqual(next.intent.requestId,original.intent.requestId);assert.equal(next.intent.expectedRevision,shown.current.revision);
  assert.equal((await writes(x)).length,sentCount);
  await action(x,'send',corrected.id).click();await action(x,'confirm',corrected.id).waitFor();
  await action(x,'confirm',corrected.id).click();await count(x,0);
  assert.equal(await x.evaluate(id=>Object.values(CalN5BFixture.server().rows[CalN5BFixture.A]).find(r=>r.item_key==='sk_'+id).value.every,firstId),9);
  // Independent second rejection may be explicitly retained locally.
  await changeInterval(secondId,2.5);
  const local=(await state(x)).drafts.find(d=>d.change.value?.id===secondId);
  await action(x,'review-draft',local.id).click();await action(x,'prepare-reviewed',local.id).waitFor();
  await action(x,'prepare-reviewed',local.id).click();await x.waitForFunction(id=>!!calHub.writer.state().drafts.find(d=>d.id===id)?.intent,local.id);
  await x.evaluate(()=>CalN5BFixture.malformNextReply());await action(x,'send',local.id).click();
  await x.waitForFunction(()=>document.getElementById('n5b-status').textContent.includes('identity was not confirmed'));
  assert.equal(await action(x,'keep-rejected',local.id).count(),0);
  await action(x,'send',local.id).click();await action(x,'keep-rejected',local.id).waitFor();
  const retainedView=(await state(x)).view;
  await action(x,'keep-rejected',local.id).click();await count(x,0);
  const final=await state(x);assert.deepEqual(final.view,retainedView);assert.equal(final.history.at(-1).resolution,'rejected-local-only');
  assert.equal(final.history.at(-1).rejection.status,'rejected');
  assert.deepEqual(final.history[0],archived.history[0]);
  assert.equal(Object.keys(await x.evaluate(()=>CalN5BFixture.server().rejections)).length,2);
  assert.equal(Object.keys(await x.evaluate(()=>CalN5BFixture.server().receipts)).length,1);
  assert.equal(await x.evaluate(()=>localStorage.getItem('calapp_sukkiri')),'retained original legacy bytes');
  const other=await pageFor(rejectCtx,1280),y=other.page;
  await y.evaluate(()=>CalN5BFixture.signIn(CalN5BFixture.A));await waitOwner(y,A);await open(y);
  assert.deepEqual(await state(y),final);
  const history=y.locator('#n5b-recovery details').filter({hasText:'Retained draft history'});
  await history.locator('summary').click();
  assert.deepEqual(JSON.parse(await history.locator('pre').textContent()),final.history);
  for(const page of [x,y])assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
  await y.screenshot({path:path.join(out,'n5r-f1-rejection-history-desktop.png'),fullPage:true});
  assert.deepEqual(left.errors,[]);assert.deepEqual(other.errors,[]);assert.deepEqual(left.external,[]);assert.deepEqual(other.external,[]);
  console.log('PASS N5R-F1 actual interval correction, uncertain errors, exact rejected replay, account/reload, stale proof, explicit corrected draft and local-only archival');
 }finally{await rejectCtx.close();}




 // R1R-CAP-C: actual Calendar editor/recovery controls plus genuine
 // localStorage quota. Synthetic RPC only; no live backend or eviction.
 const capacityCtx=await browser.newContext({serviceWorkers:'block'});
 try{
  const left=await pageFor(capacityCtx,360),x=left.page;
  const keys=await x.evaluate(()=>{
   const F=CalN5BFixture,T=(path,key)=>({doc:'calapp_sukkiri',app:'sukkiri',path,key});
   localStorage.setItem('calapp_sukkiri','retained legacy unscoped bytes');
   localStorage.setItem('akatsuki_seen_cal_v2','retained legacy hash');
   F.legacy(F.A,CalN5B.target('show'),{op:'put',value:true});
   F.legacy(F.A,T('cycles','sk_cap_home'),{op:'put',value:{id:'sk_cap_home',name:'Capacity home',kind:'home',every:7,anchor:'2026-12-01'}});
   F.legacy(F.A,T('garbage','cap_g'),{op:'put',value:{id:'cap_g',label:'Capacity garbage',short:'G',icon:'trash',days:[1],weeks:[]}});
   F.legacy(F.B,T('cycles','sk_cap_other'),{op:'put',value:{id:'sk_cap_other',name:'Other owner only',kind:'home',every:7,anchor:'2026-12-01'}});
   return {cycles:'cal-n5r-c-v1:'+F.A+':cycles',garbage:'cal-n5r-c-v1:'+F.A+':garbage',other:'cal-n5r-c-v1:'+F.B+':cycles',journal:'cal-n5b-v1:'+F.A};
  });
  await x.evaluate(()=>CalN5BFixture.signIn(CalN5BFixture.A));await waitOwner(x,A);await open(x);
  await x.evaluate(()=>CalN5BUI.pull());
  await x.waitForFunction(()=>sk.cycles.some(c=>c.id==='sk_cap_home')&&skGarbRemote);
  await action(x,'inventory').click();await action(x,'apply-review','show').waitFor();
  await action(x,'apply-review','show').click();await x.waitForFunction(()=>calHub.writer.state().reviews.some(r=>r.target.path==='show'));
  await x.locator('#sk-show').uncheck();await count(x,1);
  const d=(await state(x)).drafts[0];assert.equal(d.target.path,'show');
  await action(x,'prepare',d.id).click();await x.waitForFunction(id=>!!calHub.writer.state().drafts.find(v=>v.id===id)?.intent,d.id);
  const pending=(await state(x)).drafts[0],before=await x.evaluate(()=>CalN5BFixture.server());
  await x.evaluate(()=>{CalN5BFixture.rejectNextWrite('collection_capacity');CalN5BFixture.loseNextReply();});
  await action(x,'send',d.id).click();await x.waitForFunction(()=>document.getElementById('n5b-status').textContent.includes('not confirmed'));
  assert.equal(await action(x,'keep-rejected',d.id).count(),0);
  const rejected=await x.evaluate(()=>CalN5BFixture.server());
  assert.equal(rejected.seq,before.seq);assert.deepEqual(rejected.rows,before.rows);assert.deepEqual(rejected.receipts,before.receipts);
  assert.equal(Object.keys(rejected.rejections).length,1);
  const original=await state(x);
  await x.evaluate(()=>CalN5BFixture.offline(true));await x.reload({waitUntil:'load'});await waitOwner(x,A);await open(x);
  assert.deepEqual(await state(x),original);
  await action(x,'send',d.id).click();await x.waitForFunction(()=>document.getElementById('n5b-status').textContent.includes('not confirmed'));
  assert.equal(await action(x,'keep-rejected',d.id).count(),0);
  await x.evaluate(()=>{CalN5BFixture.offline(false);CalN5BFixture.malformNextReply();});
  await action(x,'send',d.id).click();await x.waitForFunction(()=>document.getElementById('n5b-status').textContent.includes('identity was not confirmed'));
  assert.equal(await action(x,'keep-rejected',d.id).count(),0);
  await action(x,'send',d.id).click();await action(x,'keep-rejected',d.id).waitFor();
  const card=x.locator('[data-draft-card="'+d.id+'"]');
  const shown=(await card.locator('pre').allTextContents()).map(JSON.parse).find(v=>v.status==='rejected');
  assert.equal(shown.rejection_code,'collection_capacity');assert.equal(shown.replayed,true);assert.equal(shown.request_id,pending.intent.requestId);
  assert.deepEqual(shown.change,pending.change);assert.match(await card.textContent(),/Collection capacity hold.*tombstones/);
  assert.equal(await action(x,'confirm',d.id).count(),0);assert.equal(await action(x,'reapply',d.id).count(),0);
  await x.screenshot({path:path.join(out,'r1r-cap-c-capacity-rejection.png'),fullPage:true});
  await action(x,'keep-rejected',d.id).click();await count(x,0);
  const closed=await state(x);assert.deepEqual(closed.view,original.view);assert.deepEqual(closed.reviews,original.reviews);
  assert.deepEqual(closed.history.at(-1),{draft:pending,resolution:'rejected-local-only',rejection:shown});
  assert.deepEqual(await x.evaluate(()=>CalN5BFixture.server()),rejected);
  await x.reload({waitUntil:'load'});await waitOwner(x,A);await open(x);
  assert.deepEqual(await state(x),closed);assert.match(await x.locator('#n5b-recovery').textContent(),/Retained capacity rejection history: 1/);
  // Store an independent prepared practical-data edit and B's confirmed
  // cache. A subsequent read failure must not touch either.
  const wm=x.locator('#sk-wm');await wm.setChecked(!(await wm.isChecked()));await count(x,1);
  const n=(await state(x)).drafts[0];assert.equal(n.target.path,'wm');
  await action(x,'review-draft',n.id).click();await action(x,'prepare-reviewed',n.id).waitFor();await action(x,'prepare-reviewed',n.id).click();
  await x.waitForFunction(id=>!!calHub.writer.state().drafts.find(v=>v.id===id)?.intent,n.id);
  const pendingState=await state(x);
  await x.evaluate(()=>CalN5BFixture.signIn(CalN5BFixture.B));await waitOwner(x,B);await x.evaluate(()=>CalN5BUI.pull());
  await x.waitForFunction(()=>sk.cycles.some(c=>c.id==='sk_cap_other'));
  assert.equal((await state(x)).drafts.length,0);assert.equal(await x.evaluate(()=>sk.cycles.some(c=>c.id==='sk_cap_home')),false);
  await x.evaluate(()=>CalN5BFixture.signIn(CalN5BFixture.A));await waitOwner(x,A);await x.evaluate(()=>CalN5BUI.pull());await open(x);
  assert.deepEqual(await state(x),pendingState);
  const quota=await x.evaluate(keys=>{
   const F=CalN5BFixture,t={doc:'calapp_sukkiri',app:'sukkiri',path:'cycles',key:'sk_cap_historical'};
   // A newly discovered retained tombstone grows the full snapshot, not
   // the displayed live list. Seed only synthetic server history.
   F.legacy(F.A,t,{op:'put',value:{id:t.key,kind:'home',name:'日本語'+'x'.repeat(20000),every:7,anchor:'2026-12-01'}});
   F.legacy(F.A,t,{op:'remove'});
   const filler='cal-r1r-cap-c-disposable-quota-filler';
   const tracked=[...Object.values(keys),'calapp_sukkiri','akatsuki_seen_cal_v2','n5b-synthetic-server-v1'];
   const previous=Object.fromEntries(tracked.map(k=>[k,localStorage.getItem(k)]));
   if(localStorage.getItem(filler)!==null)throw Error('Unexpected disposable quota filler');
   let lo=0,hi=6*1024*1024,hit=false;
   while(lo<hi){
    const mid=Math.ceil((lo+hi)/2);
    try{localStorage.setItem(filler,'x'.repeat(mid));lo=mid;}
    catch(e){if(e.name!=='QuotaExceededError')throw e;hit=true;hi=mid-1;}
   }
   if(!hit||lo===0)throw Error('Actual Chromium storage quota not established within test bound');
   localStorage.setItem(filler,'x'.repeat(lo));
   return {filler,tracked,previous,collection:F.collection(F.A,'cycles'),units:lo};
  },keys);
  assert.ok(quota.units>0);assert.ok(Object.values(quota.previous).every(v=>v!==null));
  const tracked=()=>x.evaluate(ks=>Object.fromEntries(ks.map(k=>[k,localStorage.getItem(k)])),quota.tracked);
  const liveBefore=await x.evaluate(()=>calHub.cachedSukkiri().cycles);
  await x.evaluate(()=>CalN5BUI.pull());await x.waitForFunction(()=>calHub.cachedSukkiri().details.cycles.note.includes('storage quota reached'));
  assert.match(await x.locator('#n5r-c-remote-status').textContent(),/held:.*storage quota reached/);
  assert.deepEqual(await tracked(),quota.previous);assert.deepEqual(await state(x),pendingState);
  assert.deepEqual(await x.evaluate(()=>calHub.cachedSukkiri().cycles),liveBefore);assert.equal((await writes(x)).length,0);
  await x.evaluate(()=>CalN5BFixture.offline(true));await x.reload({waitUntil:'load'});await waitOwner(x,A);await open(x);
  assert.deepEqual(await tracked(),quota.previous);assert.deepEqual(await state(x),pendingState);
  assert.deepEqual(await x.evaluate(()=>calHub.cachedSukkiri().cycles),liveBefore);
  await x.evaluate(filler=>{localStorage.removeItem(filler);CalN5BFixture.offline(false);},quota.filler);
  await x.evaluate(()=>CalN5BUI.pull());await x.waitForFunction(()=>calHub.cachedSukkiri().details.cycles.note==='confirmed');
  const after=await tracked();assert.deepEqual(JSON.parse(after[keys.cycles]).collection,quota.collection);
  assert.deepEqual({...after,[keys.cycles]:quota.previous[keys.cycles]},quota.previous);
  assert.deepEqual(await state(x),pendingState);assert.equal((await writes(x)).length,0);
  assert.deepEqual(await x.evaluate(()=>calHub.cachedSukkiri().cycles),liveBefore);
  await x.evaluate(()=>CalN5BFixture.signIn(CalN5BFixture.B));await waitOwner(x,B);
  await x.waitForFunction(()=>sk.cycles.some(c=>c.id==='sk_cap_other'));
  assert.equal((await state(x)).drafts.length,0);
  await x.evaluate(()=>CalN5BFixture.signIn(CalN5BFixture.A));await waitOwner(x,A);await open(x);
  assert.deepEqual(await state(x),pendingState);assert.deepEqual(await x.evaluate(()=>calHub.cachedSukkiri().cycles),liveBefore);
  assert.deepEqual(left.errors,[]);assert.deepEqual(left.external,[]);
  console.log('PASS R1R-CAP-C actual Calendar controls, exact capacity rejection, cold offline retry, genuine Chromium quota exhaustion, full tombstone cache and pending journal recovery, owner isolation');
 }finally{await capacityCtx.close();}

}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
