const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const C=require('../staging/calendar-writer.js');
const A='10000000-0000-4000-8000-000000000002',B='10000000-0000-4000-8000-000000000003';
const T=C.target('away'),DIG=C.target('cycles','sk_d1');
const cycle={id:'d1',kind:'digital',name:'Keep 日本語',every:7,anchor:'2026-11-29',color:'#123456',extra:{preserve:true}};
const defaults=()=>({away:[],done:{},overrides:{},block:{urg:true,any:false,away:true,hol:false},show:true,wm:true,cycles:[cycle],garbage:[{id:'g1',days:[1]}]});
const put=value=>({op:'put',value}),remove={op:'remove'};
function storage(){
 const data=new Map();return {data,fail:false,getItem(k){return data.get(k)??null;},setItem(k,v){if(this.fail)throw Error('quota exceeded');data.set(k,String(v));}};
}
function locks(){
 const queues=new Map();return {request(k,{signal},work){const prev=queues.get(k)||Promise.resolve();const p=prev.catch(()=>{}).then(()=>{if(signal.aborted)throw Error('Account aborted');return work();});queues.set(k,p);return p;}};
}
function backend(){
 const rows=new Map(),receipts=new Map(),rejections=new Map(),calls=[];let seq=0,lose=false,malformed=false,held=null,writeError=null,alterReply=null,rejectNext=null;
 const key=(owner,t)=>owner+':'+C.canonical(t);
 const snapshot=(owner,t)=>{const r=rows.get(key(owner,t));return {protocol:C.protocol,owner,target:C.clone(t),revision:r?String(r.seq).padStart(32,'0'):null,record:r?C.clone(r):null};};
 function mutate(owner,t,c){
  const old=rows.get(key(owner,t));rows.set(key(owner,t),{user_id:owner,doc:t.doc,path:t.path,item_key:t.key,owner_app:t.app,updated_by:t.app,
   seq:++seq,value:c.op==='put'?C.clone(c.value):C.clone(old.value),deleted_at:c.op==='remove'?'2026-11-29T00:00Z':null,updated_at:'2026-11-29T00:00Z'});
  return snapshot(owner,t);
 }
 async function rpc(owner,name,args){
  calls.push({owner,name,args:C.clone(args)});
  if(name==='ga_calendar_shared_read')return {data:snapshot(owner,args.p_target),error:null};
  if(name==='ga_calendar_shared_list')return {data:{protocol:C.protocol,owner,app:'cal',path:'cycles',records:[...rows.values()].filter(r=>r.user_id===owner&&r.path==='cycles').map(r=>snapshot(owner,C.target('cycles',r.item_key)))},error:null};
  if(writeError){const code=writeError;writeError=null;return {data:null,error:{code}};}
  const t=args.p_target,c=args.p_change,rev=args.p_expected_revision,id=args.p_request_id,receiptKey=owner+':'+id,current=snapshot(owner,t);
  const envelope={protocol:C.protocol,owner,target:t,request_id:id,expected_revision:rev,change:c};
  const prior=receipts.get(receiptKey),rejected=rejections.get(receiptKey);let result;
  if(prior){if(!C.same(prior.envelope,envelope))return {error:{code:'22023'}};result={...envelope,status:'saved',replayed:true,applied_revision:prior.revision,applied_items:[],current};}
  else if(rejected){if(!C.same(rejected.envelope,envelope))return {error:{code:'22023'}};result={...envelope,status:'rejected',replayed:true,rejection_code:rejected.reason,rejected_revision:rev,current};}
  else if(rev!==current.revision)result={...envelope,status:'conflict',replayed:false,current};
  else{
   let reason=rejectNext;rejectNext=null;
   if(!reason&&c.op==='remove'&&(!current.record||current.record.deleted_at!==null))reason='not_live_item';
   if(!reason&&c.op==='put'&&t.path==='cycles'&&(!Number.isSafeInteger(c.value?.every)||c.value.every<1))reason='invalid_value';
   if(reason){rejections.set(receiptKey,{envelope:C.clone(envelope),reason});result={...envelope,status:'rejected',replayed:false,rejection_code:reason,rejected_revision:rev,current};}
   else{const after=mutate(owner,t,c);receipts.set(receiptKey,{envelope:C.clone(envelope),revision:after.revision});result={...envelope,status:'saved',replayed:false,applied_revision:after.revision,applied_items:[],current:after};}
  }
  if(held){const h=held;held=null;h.started();await h.wait;}
  if(lose){lose=false;return {error:{code:'NETWORK'}};}
  if(malformed){malformed=false;return {data:{...result,request_id:'wrong'}};}
  if(alterReply){const fn=alterReply;alterReply=null;result=fn(C.clone(result));}
  return {data:C.clone(result),error:null};
 }
 return {rows,receipts,rejections,calls,snapshot,mutate,clock:()=>seq,failNext(code){writeError=code;},rejectNext(code){rejectNext=code;},alterNext(fn){alterReply=fn;},lose(){lose=true;},malform(){malformed=true;},hold(){let release,started;const wait=new Promise(r=>release=r),begun=new Promise(r=>started=r);held={wait,started};return {begun,release};},rpc};
}
function fixture(){
 let owner=A;const s=storage(),l=locks(),server=backend(),accounts=C.createAccounts({getOwner:()=>owner});
 const bind=o=>{owner=o;return accounts.bind(o);};
 const writer=(scope=accounts.scope(),lock=l)=>C.createWriter({scope,storage:s,locks:lock,newId:randomUUID,client:{rpc:(n,a)=>server.rpc(scope.owner,n,a)}});
 bind(A);return {s,l,server,accounts,bind,writer};
}
async function draft(w,before,after,reviews=[]){const result=await w.capture(before,after,reviews);assert.equal(result.drafts,1);return w.state().drafts.at(-1);}
async function prepare(w,d){const review=await w.read(d.target);return w.prepare(d.id,review);}
test('N5B explicit changes only; no defaults, home cycles, garbage or unscoped data upload',async()=>{
 const f=fixture(),w=f.writer(),v=defaults();f.s.setItem('calapp_sukkiri','legacy raw');f.s.setItem('akatsuki_seen_cal_v2','legacy cache');
 assert.deepEqual(await w.capture(v,v,[]),{viewSaved:true,drafts:0,localDrafts:0});
 const local={...v,cycles:[...v.cycles,{id:'home',kind:'home'}],garbage:[]};assert.equal((await w.capture(v,local,[])).drafts,0);
 const next={...local,show:false,cycles:[{...cycle,name:'Edited'}]};assert.equal((await w.capture(local,next,[])).drafts,2);
 const drafts=w.state().drafts;assert.deepEqual(drafts.map(d=>d.target.path),['show','cycles']);assert.deepEqual(drafts[1].change.value.extra,{preserve:true});
 assert.deepEqual(C.changes(next,{...next,cycles:[]}),[{target:DIG,change:remove}]);
 assert.equal(f.server.calls.length,0);assert.equal(f.s.getItem('calapp_sukkiri'),'legacy raw');assert.equal(f.s.getItem('akatsuki_seen_cal_v2'),'legacy cache');
});
test('N5B unreviewed draft requires explicit review; lost response reload retries same UUID and closes after exact displayed result',async()=>{
 const f=fixture(),w=f.writer(),d=await draft(w,defaults(),{...defaults(),away:['2026-11-29']});
 await assert.rejects(()=>w.prepare(d.id),/Review the server/);
 const review=await w.read(T);
 await assert.rejects(()=>w.prepare(d.id,C.clone(review)),/Review the exact/);
 const p=await w.prepare(d.id,review);assert.equal(p.intent.expectedRevision,null);assert.equal(f.server.receipts.size,0);
 f.server.lose();await assert.rejects(()=>w.run(d.id),/not confirmed/);assert.equal(f.server.receipts.size,1);
 const reloaded=f.writer(),pending=reloaded.state().drafts[0];assert.deepEqual(pending.intent,p.intent);
 const result=await reloaded.run(d.id);assert.equal(result.replayed,true);assert.equal(result.current.record.value[0],'2026-11-29');
 await assert.rejects(()=>reloaded.resolve(d.id,C.clone(result),'confirm'),/Original displayed/);
 await reloaded.resolve(d.id,result,'confirm');
 assert.equal(reloaded.state().drafts.length,0);assert.equal(reloaded.state().history[0].resolution,'saved');
 assert.equal(f.server.receipts.size,1);assert.equal(reloaded.state().reviews[0].revision,result.current.revision);
 assert.deepEqual(f.server.calls.filter(x=>x.name==='ga_calendar_shared_write').map(x=>x.args.p_request_id),[p.intent.requestId,p.intent.requestId]);
});
test('N5B reviewed edit retains original revision after legacy change; conflict reapply creates new request, keep retains history',async()=>{
 const f=fixture(),w=f.writer(),before=defaults();
 f.server.mutate(A,T,put(['2026-11-28']));const reviewed=await w.read(T),applied={...before,away:['2026-11-28']};
 const bases=await w.applyReview(reviewed,before,applied,[]);
 const d=await draft(w,applied,{...applied,away:['2026-11-29']},bases);
 f.server.mutate(A,T,put(['2026-12-01']));
 const first=await w.prepare(d.id);assert.equal(first.intent.expectedRevision,reviewed.revision);
 const conflict=await w.run(d.id);assert.equal(conflict.status,'conflict');assert.deepEqual(conflict.current.record.value,['2026-12-01']);
 const n=await w.resolve(d.id,conflict,'reapply'),second=n.drafts[0];
 assert.notEqual(second.intent.requestId,first.intent.requestId);assert.equal(second.intent.expectedRevision,conflict.current.revision);
 assert.deepEqual(n.history[0].draft.intent,first.intent);
 f.server.mutate(A,T,put(['2026-12-02']));const again=await w.run(second.id);assert.equal(again.status,'conflict');
 await w.resolve(second.id,again,'keep');assert.deepEqual(f.server.snapshot(A,T).record.value,['2026-12-02']);
 assert.equal(w.state().history.length,2);assert.equal(f.server.receipts.size,0);
});
test('N5B digital removal is explicit; reviewed absence never deletes a foreign or unseen cycle; later tombstone replay retains newer row',async()=>{
 const f=fixture(),w=f.writer(),v=defaults(),d=await draft(w,v,{...v,cycles:[]});
 const absent=await w.read(DIG);await assert.rejects(()=>w.prepare(d.id,absent),/existing live cycle/);
 f.server.mutate(A,DIG,put(cycle));const live=await w.read(DIG);const p=await w.prepare(d.id,live);
 f.server.lose();await assert.rejects(()=>w.run(d.id),/not confirmed/);assert.ok(f.server.snapshot(A,DIG).record.deleted_at);
 f.server.mutate(A,DIG,put({...cycle,name:'Newer'}));const result=await w.run(d.id);
 assert.equal(result.replayed,true);assert.equal(result.current.record.value.name,'Newer');assert.equal(result.current.record.deleted_at,null);
 await w.resolve(d.id,result,'confirm');assert.equal(w.state().history[0].draft.intent.requestId,p.intent.requestId);
 await assert.rejects(()=>w.read({...DIG,app:'sukkiri'}),/Unreviewed Calendar target/);
 await assert.rejects(()=>w.read(C.target('garbage','g1')),/Unreviewed Calendar target/);
});
test('N5B quota failure, missing Web Locks, malformed reply and changed local bytes do not clear or send uncertain work',async()=>{
 const f=fixture(),w=f.writer(),v=defaults(),after={...v,show:false};
 f.s.fail=true;await assert.rejects(()=>w.capture(v,after,[]),/quota/);assert.equal(f.server.calls.length,0);
 f.s.fail=false;const noLock=f.writer(f.accounts.scope(),{});await assert.rejects(()=>noLock.capture(v,after,[]),/Web Locks/);
 const d=await draft(w,v,after);await prepare(w,d);f.server.malform();
 await assert.rejects(()=>w.run(d.id),/identity was not confirmed/);assert.equal(w.state().drafts.length,1);
 await assert.rejects(()=>w.localOnly(d.id),/Pending Calendar request/);
 const result=await w.run(d.id);assert.equal(result.replayed,true);
 const other=f.writer();await other.capture(after,{...after,wm:false},[]);
 await assert.rejects(()=>w.resolve(d.id,result,'confirm'),/Original displayed/);
 const retried=await w.run(d.id);await w.resolve(d.id,retried,'confirm');assert.equal(w.state().drafts.length,1);
});
test('N5B two tabs preserve separate drafts and never bless a stale view with a new revision',async()=>{
 const f=fixture(),x=f.writer(),y=f.writer(),before=defaults();
 await x.capture(before,before,[]);
 f.server.mutate(A,T,put(['2026-11-28']));const r=await x.read(T),base={...before,away:['2026-11-28']};
 const reviews=await x.applyReview(r,before,base,[]);
 const result=await Promise.all([x.capture(base,{...base,away:['2026-11-29']},reviews),y.capture(base,{...base,away:['2026-11-30']},reviews)]);
 assert.deepEqual(result.map(r=>r.viewSaved).sort(),[false,true]);const ds=x.state().drafts;assert.equal(ds.length,2);assert.ok(ds.every(d=>d.base.revision===r.revision));
 await x.prepare(ds[0].id);await assert.rejects(()=>y.prepare(ds[1].id),/Resolve the original/);
 const saved=await x.run(ds[0].id);await x.resolve(ds[0].id,saved,'confirm');
 await y.prepare(ds[1].id);const conflict=await y.run(ds[1].id);assert.equal(conflict.status,'conflict');
});
test('N5B account switch aborts A result; B cannot see A drafts; returning A retries original request',async()=>{
 const f=fixture(),a=f.writer(),d=await draft(a,defaults(),{...defaults(),show:false});const p=await prepare(a,d);
 const h=f.server.hold(),run=a.run(d.id);await h.begun;f.bind(B);const b=f.writer();assert.deepEqual(b.state().drafts,[]);
 h.release();await assert.rejects(run,/account changed/);
 f.bind(A);const returned=f.writer(),r=await returned.run(d.id);assert.equal(r.replayed,true);assert.equal(r.request_id,p.intent.requestId);
 await returned.resolve(d.id,r,'confirm');assert.equal(f.server.receipts.size,1);
});
test('N5B SDK captures original verified token, not the account selected by a later lazy dispatch',async()=>{
 let owner=A,sessionOwner=A,release,started,headers,signal;const accounts=C.createAccounts({getOwner:()=>owner}),scope=accounts.bind(A);
 const begun=new Promise(r=>started=r),wait=new Promise(r=>release=r);
 const builder={setHeader(k,v){headers=[k,v];return this;},abortSignal(s){signal=s;return this;},then(yes,no){started();return wait.then(()=>yes({data:'old',error:null}),no);}};
 const sb={auth:{getSession:async()=>({data:{session:{user:{id:sessionOwner,is_anonymous:false},access_token:'token-'+sessionOwner}},error:null})},rpc:()=>builder};
 const c=C.accountClient(sb,scope),pending=c.rpc('ga_calendar_shared_read',{p_target:T});await begun;
 assert.deepEqual(headers,['Authorization','Bearer token-'+A]);owner=B;sessionOwner=B;accounts.bind(B);assert.equal(signal.aborted,true);
 owner=A;sessionOwner=A;accounts.bind(A);release();await assert.rejects(pending,/account changed/);
});
test('N5B exact JSONB byte and depth limits; no history pruning on storage refusal',async()=>{
 assert.equal(C.pgBytes(put('x'.repeat(32742))),32768);assert.equal(C.pgBytes(put('x'.repeat(32743))),32769);
 assert.equal(C.pgBytes(put('日'.repeat(10914))),32768);
 assert.throws(()=>C.pgBytes(put('\0')),/NUL/);
 let deep='x';for(let i=0;i<22;i++)deep={next:deep};assert.throws(()=>C.pgBytes(put(deep)),/deeply/);
 const f=fixture(),w=f.writer(),v=defaults(),d=await draft(w,v,{...v,cycles:[{...cycle,name:'日'.repeat(11000)}]});
 const review=await w.read(DIG);await assert.rejects(()=>w.prepare(d.id,review),/input limit/);assert.equal(w.state().drafts.length,1);assert.equal(f.server.receipts.size,0);
});

test('N5B a reviewed revision cannot bless a mismatched local value or unrelated edit',async()=>{
 const f=fixture(),w=f.writer(),v=defaults();
 f.server.mutate(A,T,put(['2026-11-28']));const reviewed=await w.read(T),before=f.s.getItem(w.storageKey);
 await assert.rejects(()=>w.applyReview(reviewed,v,{...v,away:['2026-11-29']},[]),/does not match/);
 await assert.rejects(()=>w.applyReview(reviewed,v,{...v,away:['2026-11-28'],show:false},[]),/does not match/);
 assert.equal(f.s.getItem(w.storageKey),before);
 const exact={...v,away:['2026-11-28']};const reviews=await w.applyReview(reviewed,v,exact,[]);
 assert.equal(reviews[0].revision,reviewed.revision);assert.deepEqual(w.state().view,exact);
 const absent=await w.read(DIG);
 await assert.rejects(()=>w.applyReview(absent,exact,exact,reviews),/does not match/);
 const noCycle={...exact,cycles:[]};await w.applyReview(absent,exact,noCycle,reviews);
 assert.deepEqual(w.state().view,noCycle);assert.equal(f.server.receipts.size,0);
});

test('N5R-A stale local-only garbage edit survives reload without changing newer shared view or legacy bytes',async()=>{
 const f=fixture(),a=f.writer(),b=f.writer(),v=defaults();
 // An original v1 owner slot without the new optional journal fields.
 const raw=C.canonical({version:1,owner:A,view:v,reviews:[],drafts:[],history:[]});
 f.s.setItem(a.storageKey,raw);f.s.setItem('calapp_sukkiri','legacy original');
 assert.deepEqual(b.state().localDrafts,[]);assert.equal(f.s.getItem(a.storageKey),raw);
 const newer={...v,show:false};
 await a.capture(v,newer,[]);
 const proposal=[{id:'g1',days:[3,6],label:'日本語'}, {id:'new',days:[]}];
 const res=await b.capture(v,{...v,garbage:proposal},[]);
 assert.deepEqual(res,{viewSaved:false,drafts:0,localDrafts:1});
 const reload=f.writer(),saved=reload.state(),local=saved.localDrafts[0];
 assert.deepEqual(saved.view,newer);assert.equal(saved.drafts.length,1);assert.equal(local.owner,A);
 assert.deepEqual(local.before,v.garbage);assert.deepEqual(local.after,proposal);
 assert.equal(f.s.getItem('calapp_sukkiri'),'legacy original');
 const review=reload.reviewLocal(local.id);assert.deepEqual(review.current,v.garbage);
 const out=await reload.resolveLocal(review,'apply');
 assert.deepEqual(out.view,{...newer,garbage:proposal});assert.deepEqual(out.reviews,saved.reviews);
 assert.deepEqual(out.drafts,saved.drafts);assert.deepEqual(out.history,saved.history);
 assert.deepEqual(out.localDrafts,[]);assert.deepEqual(out.localHistory,[{draft:local,resolution:'applied',previous:v.garbage}]);
 assert.deepEqual(f.writer().state(),out);assert.equal(f.server.calls.length,0);
});
test('N5R-A mixed stale edits retain both the captured server revision and the exact local fallback proposal',async()=>{
 const f=fixture(),a=f.writer(),b=f.writer(),v=defaults();
 f.server.mutate(A,T,put(['2026-11-28']));
 const review=await a.read(T),base={...v,away:['2026-11-28']};
 const bases=await a.applyReview(review,v,base,[]);
 const first=await a.capture(base,{...base,show:false},bases);assert.equal(first.viewSaved,true);
 const proposed={...base,away:['2026-12-01'],garbage:[]};
 assert.deepEqual(await b.capture(base,proposed,bases),{viewSaved:false,drafts:1,localDrafts:1});
 const s=b.state(),shared=s.drafts.find(d=>d.target.path==='away'),local=s.localDrafts[0];
 assert.deepEqual(shared.base,review);assert.deepEqual(shared.change,put(proposed.away));
 assert.deepEqual(local.after,[]);assert.deepEqual(local.before,base.garbage);
 const p=await b.prepare(shared.id);const before=b.state(),r=b.reviewLocal(local.id);
 const out=await b.resolveLocal(r,'keep');
 assert.deepEqual(out.view,before.view);assert.deepEqual(out.reviews,before.reviews);
 assert.deepEqual(out.drafts,before.drafts);assert.deepEqual(out.drafts.find(d=>d.id===shared.id).intent,p.intent);
 assert.deepEqual(out.localHistory[0],{draft:local,resolution:'kept-current',previous:base.garbage});
 assert.equal(f.server.calls.filter(x=>x.name==='ga_calendar_shared_write').length,0);
});
test('N5R-A review cannot overwrite a newer fallback, use a copied proof, or lose a second queued proposal',async()=>{
 const f=fixture(),a=f.writer(),b=f.writer(),v=defaults(),newer={...v,show:false};
 await a.capture(v,newer,[]);
 const p1={...v,garbage:[{id:'g1',days:[2]}]},p2={...p1,garbage:[{id:'g1',days:[2,4]}]};
 await b.capture(v,p1,[]);await b.capture(p1,p2,[]);
 let s=b.state();assert.equal(s.localDrafts.length,2);
 const [one,two]=s.localDrafts;assert.deepEqual(two.before,p1.garbage);assert.deepEqual(two.after,p2.garbage);
 const stale=b.reviewLocal(one.id),winner={...newer,garbage:[{id:'g1',days:[5]}]};
 await a.capture(newer,winner,[]);
 const bytes=f.s.getItem(a.storageKey);
 await assert.rejects(()=>b.resolveLocal(stale,'apply'),/Review the latest/);
 const fresh=b.reviewLocal(one.id);assert.deepEqual(fresh.current,winner.garbage);
 await assert.rejects(()=>b.resolveLocal(C.clone(fresh),'keep'),/Review the latest/);
 const tampered=b.reviewLocal(one.id);tampered.current=[];await assert.rejects(()=>b.resolveLocal(tampered,'apply'),/Review the latest/);
 assert.equal(f.s.getItem(a.storageKey),bytes);
 s=await b.resolveLocal(fresh,'apply');assert.deepEqual(s.view,{...winner,garbage:p1.garbage});
 assert.deepEqual(s.localHistory[0].previous,winner.garbage);assert.deepEqual(s.localDrafts,[two]);
 const next=b.reviewLocal(two.id);assert.deepEqual(next.current,p1.garbage);
 s=await b.resolveLocal(next,'keep');assert.deepEqual(s.view.garbage,p1.garbage);
 assert.equal(s.localHistory.length,2);assert.deepEqual(s.localHistory[1].draft,two);
 assert.equal(f.server.calls.length,0);
});
test('N5R-A storage, unknown local changes and malformed journals fail closed; no partial shared capture',async()=>{
 const f=fixture(),a=f.writer(),b=f.writer(),v=defaults(),newer={...v,show:false};
 await a.capture(v,newer,[]);const raw=f.s.getItem(a.storageKey),proposal={...v,wm:false,garbage:[]};
 f.s.fail=true;await assert.rejects(()=>b.capture(v,proposal,[]),/quota/);f.s.fail=false;
 assert.equal(f.s.getItem(a.storageKey),raw);
 const noLocks=f.writer(f.accounts.scope(),{});await assert.rejects(()=>noLocks.capture(v,proposal,[]),/Web Locks/);
 await assert.rejects(()=>b.capture(v,{...proposal,cycles:[...v.cycles,{id:'home',kind:'home'}]},[]),/unreviewed local changes/);
 assert.equal(f.s.getItem(a.storageKey),raw);
 await b.capture(v,proposal,[]);
 const s=b.state(),id=s.localDrafts[0].id,proof=b.reviewLocal(id),pending=f.s.getItem(a.storageKey);
 f.s.fail=true;await assert.rejects(()=>b.resolveLocal(proof,'apply'),/quota/);f.s.fail=false;
 assert.equal(f.s.getItem(a.storageKey),pending);
 const corrupt=C.clone(s);delete corrupt.localHistory;f.s.setItem(a.storageKey,C.canonical(corrupt));
 const malformed=f.s.getItem(a.storageKey);
 assert.throws(()=>b.state(),/fallback history/);await assert.rejects(()=>b.capture(v,proposal,[]),/fallback history/);
 assert.equal(f.s.getItem(a.storageKey),malformed);
 f.s.setItem(a.storageKey,pending);assert.equal(b.state().localDrafts.length,1);assert.equal(f.server.calls.length,0);
});
test('N5R-A account isolation and A-B-A do not transfer or reuse an old fallback review',async()=>{
 const f=fixture(),a=f.writer(),v=defaults();await a.capture(v,{...v,show:false},[]);
 await a.capture(v,{...v,garbage:[]},[]);const saved=a.state(),d=saved.localDrafts[0],review=a.reviewLocal(d.id);
 f.bind(B);const b=f.writer();assert.deepEqual(b.state().localDrafts,[]);assert.deepEqual(b.state().localHistory,[]);
 assert.throws(()=>b.reviewLocal(d.id),/changed or is already archived/);
 await assert.rejects(()=>b.resolveLocal(review,'apply'),/Review the latest/);
 f.bind(A);const back=f.writer();assert.deepEqual(back.state(),saved);
 await assert.rejects(()=>a.resolveLocal(review,'apply'),/account changed/);
 await assert.rejects(()=>back.resolveLocal(review,'apply'),/Review the latest/);
 const out=await back.resolveLocal(back.reviewLocal(d.id),'apply');
 assert.deepEqual(out.view.garbage,[]);assert.equal(out.localHistory.length,1);
 assert.equal(f.server.calls.length,0);
});
test('N5R-A combined history cap refuses a new local-only proposal without pruning shared or local records',async()=>{
 const f=fixture(),w=f.writer(),v=defaults(),newer={...v,show:false};await w.capture(v,newer,[]);
 const raw=w.state();
 raw.localDrafts=Array.from({length:239},(_,i)=>({id:randomUUID(),owner:A,path:'garbage',before:v.garbage,after:[{id:'g1',days:[i%7],label:String(i)}]}));
 f.s.setItem(w.storageKey,C.canonical(raw));const before=f.s.getItem(w.storageKey);
 await assert.rejects(()=>w.capture(v,{...v,garbage:[]},[]),/fallback history/);
 assert.equal(f.s.getItem(w.storageKey),before);
 const resolved=await w.resolveLocal(w.reviewLocal(raw.localDrafts[0].id),'keep');
 assert.equal(resolved.localDrafts.length,238);assert.equal(resolved.localHistory.length,1);assert.deepEqual(resolved.drafts,raw.drafts);
 assert.equal(f.server.calls.length,0);
});

async function rejectedFixture(live=true){
 const f=fixture(),w=f.writer(),v=defaults();
 let bases=[];
 if(live){
  f.server.mutate(A,DIG,put(cycle));
  bases=await w.applyReview(await w.read(DIG),v,v,[]);
 }
 const bad={...v,cycles:[{...cycle,every:1.5}]};
 const d=await draft(w,v,bad,bases),p=await prepare(w,d);
 return {f,w,v,bad,d,p,bases};
}
const sent=f=>f.server.calls.filter(x=>x.name==='ga_calendar_shared_write');

test('N5R-F1 exact rejected request archives with an existing corrected draft and fresh review, never automatic prepare/send',async()=>{
 const {f,w,bad,d,p,bases}=await rejectedFixture();
 const original=w.state(),clock=f.server.clock(),row=f.server.snapshot(A,DIG);
 const first=await w.run(d.id);
 assert.equal(first.status,'rejected');assert.equal(first.replayed,false);assert.equal(first.rejection_code,'invalid_value');
 assert.equal(first.rejected_revision,p.intent.expectedRevision);assert.deepEqual(first.current,p.base);
 assert.deepEqual(w.state(),original);assert.equal(f.server.clock(),clock);assert.deepEqual(f.server.snapshot(A,DIG),row);assert.equal(f.server.receipts.size,0);
 assert.equal(f.server.rejections.size,1);
 await assert.rejects(()=>w.localOnly(d.id),/Pending Calendar request/);
 for(const a of ['confirm','keep','reapply'])await assert.rejects(()=>w.resolve(d.id,first,a),/definitive Calendar rejection/);
 const correctedView={...bad,cycles:[{...cycle,every:9}]};
 const corrected=await draft(w,bad,correctedView,bases),oldRead=await w.read(DIG);
 await assert.rejects(()=>w.prepare(corrected.id,oldRead),/Resolve the original/);
 await assert.rejects(()=>w.resolve(d.id,first,'correct-rejected',corrected.id),/Original displayed/);
 const retry=await w.run(d.id);assert.equal(retry.replayed,true);
 const before=w.state();
 const closed=await w.resolve(d.id,retry,'correct-rejected',corrected.id);
 assert.deepEqual(closed.view,before.view);assert.deepEqual(closed.reviews,before.reviews);
 assert.deepEqual(closed.localDrafts,before.localDrafts);assert.deepEqual(closed.localHistory,before.localHistory);
 assert.deepEqual(closed.drafts,[corrected]);
 assert.deepEqual(closed.history.at(-1),{draft:p,resolution:'rejected-corrected',rejection:retry,correctedDraftId:corrected.id});
 assert.equal(sent(f).length,2);
 const reload=f.writer();assert.deepEqual(reload.state(),closed);
 await assert.rejects(()=>w.prepare(corrected.id),/after the rejection/);
 await assert.rejects(()=>w.prepare(corrected.id,oldRead),/Review the current Calendar server value again/);
 const fresh=await w.read(DIG),prepared=await w.prepare(corrected.id,fresh);
 assert.notEqual(prepared.intent.requestId,p.intent.requestId);assert.equal(prepared.intent.expectedRevision,fresh.revision);
 assert.deepEqual(prepared.intent.change,corrected.change);assert.equal(sent(f).length,2);
 const saved=await w.run(corrected.id);assert.equal(saved.status,'saved');await w.resolve(corrected.id,saved,'confirm');
 assert.equal(f.server.receipts.size,1);assert.equal(f.server.rejections.size,1);assert.equal(f.server.snapshot(A,DIG).record.value.every,9);
 assert.equal(w.state().history.length,2);assert.deepEqual(w.state().history[0],closed.history[0]);
});
test('N5R-F1 local-only definitive rejection preserves newer views, fallback history and unrelated pending intents without advancing bases',async()=>{
 const {f,w,bad,d,p,bases}=await rejectedFixture();
 await w.run(d.id);
 const other=f.writer(),view={...bad,show:false};await draft(other,bad,view,bases);
 const show=other.state().drafts.find(x=>x.target.path==='show');await prepare(other,show);
 await other.capture(bad,{...bad,garbage:[]},bases); // stale local-only proposal
 const st=other.state();assert.equal(st.localDrafts.length,1);
 const remote=f.server.mutate(A,DIG,put({...cycle,every:1.5})); // legacy row may change after rejection
 const r=await w.run(d.id);assert.equal(r.status,'rejected');assert.equal(r.replayed,true);assert.deepEqual(r.current,remote);
 const out=await w.resolve(d.id,r,'keep-rejected');
 assert.deepEqual(out.view,st.view);assert.deepEqual(out.reviews,st.reviews);assert.deepEqual(out.localDrafts,st.localDrafts);
 assert.deepEqual(out.localHistory,st.localHistory);assert.deepEqual(out.drafts,st.drafts.filter(x=>x.id!==d.id));
 assert.deepEqual(out.history.at(-1),{draft:p,resolution:'rejected-local-only',rejection:r});
 assert.equal(f.server.receipts.size,0);
 const later={...out.view,cycles:[{...cycle,every:10}]},n=await draft(w,out.view,later,out.reviews);
 assert.ok(n.base);await assert.rejects(()=>w.prepare(n.id),/after the rejection/);
 const fresh=await w.read(DIG);const prepared=await w.prepare(n.id,fresh);
 assert.equal(prepared.intent.expectedRevision,remote.revision);assert.notEqual(prepared.intent.requestId,p.intent.requestId);
});
test('N5R-F1 malformed or ambiguous rejection evidence never offers terminal resolution',async()=>{
 const {f,w,d,p}=await rejectedFixture(),r=await w.run(d.id),before=f.s.getItem(w.storageKey);
 const bad=[
  x=>{x.rejection_code='unknown';},x=>{delete x.rejection_code;},x=>{delete x.rejected_revision;},
  x=>{x.rejected_revision=null;},x=>{x.applied_revision='1'.repeat(32);},x=>{x.applied_items=[];},
  x=>{x.request_id='different';},x=>{x.owner=B;},x=>{x.target.path='away';},
  x=>{x.change.value.every=2;},x=>{x.replayed='false';},x=>{x.current.owner=B;},
  x=>{delete x.current.record.updated_at;},x=>{x.current.record.deleted_at='not a date';},
  x=>{x.current.revision='f'.repeat(32);},x=>{x.current.record.value.name='changed';},
  x=>{x.extra='unreviewed';},x=>{x.status='saved';}
 ];
 for(const alter of bad){const invalid=C.clone(r);alter(invalid);assert.throws(()=>C.checkResult(invalid,A,p.intent,p.base));}
 await assert.rejects(()=>w.resolve(d.id,C.clone(r),'keep-rejected'),/Original displayed/);
 const tampered=await w.run(d.id);tampered.rejection_code='invalid_put';
 await assert.rejects(()=>w.resolve(d.id,tampered,'keep-rejected'),/Original displayed/);
 f.server.alterNext(x=>{delete x.rejection_code;return x;});await assert.rejects(()=>w.run(d.id),/rejection evidence/);
 await assert.rejects(()=>w.localOnly(d.id),/Pending Calendar request/);
 assert.equal(f.s.getItem(w.storageKey),before);assert.equal(f.server.receipts.size,0);
 const fresh=await w.run(d.id);await w.resolve(d.id,fresh,'keep-rejected');
 assert.equal(w.state().history.at(-1).rejection.rejection_code,'invalid_value');
});
test('N5R-F1 ordinary SQLSTATE, transport and authorization errors remain nonterminal, lost rejection response retries original UUID',async()=>{
 const {f,w,d,p}=await rejectedFixture(false),raw=f.s.getItem(w.storageKey);
 for(const code of ['22023','P2901','42501','40001','NETWORK']){
  f.server.failNext(code);await assert.rejects(()=>w.run(d.id),/not confirmed/);
  await assert.rejects(()=>w.localOnly(d.id),/Pending Calendar request/);
  assert.equal(f.s.getItem(w.storageKey),raw);assert.equal(f.server.rejections.size,0);
 }
 f.server.lose();await assert.rejects(()=>w.run(d.id),/not confirmed/);
 assert.equal(f.server.rejections.size,1);assert.equal(f.server.receipts.size,0);assert.equal(f.s.getItem(w.storageKey),raw);
 const reload=f.writer();assert.deepEqual(reload.state().drafts[0].intent,p.intent);
 const r=await reload.run(d.id);assert.equal(r.status,'rejected');assert.equal(r.replayed,true);assert.equal(r.current.record,null);
 await reload.resolve(d.id,r,'keep-rejected');assert.equal(reload.state().drafts.length,0);
 assert.ok(sent(f).every(x=>x.args.p_request_id===p.intent.requestId));assert.equal(f.server.clock(),0);
});
test('N5R-F1 exact correction selection refuses different target, identical payload, and stale displayed proof',async()=>{
 const {f,w,bad,d,bases}=await rejectedFixture();
 const first=await w.run(d.id);
 await w.capture(bad,{...bad,show:false},bases);
 await w.capture({...bad,show:false},{...bad,show:false,cycles:[{...cycle,every:6}]},bases);
 const current=w.state();const unrelated=current.drafts.find(x=>x.target.path==='show'),corrected=current.drafts.find(x=>x.id!==d.id&&x.target.path==='cycles');
 await assert.rejects(()=>w.resolve(d.id,first,'correct-rejected',corrected.id),/Original displayed/);
 const r=await w.run(d.id),raw=f.s.getItem(w.storageKey);
 for(const id of [unrelated.id,d.id])await assert.rejects(()=>w.resolve(d.id,r,'correct-rejected',id),/Select a different/);
 await assert.rejects(()=>w.resolve(d.id,r,'correct-rejected','missing'),/changed or is already archived/);
 assert.equal(f.s.getItem(w.storageKey),raw);
 await w.capture(current.view,{...current.view,cycles:[{...cycle,every:1.5}]},bases);
 const identical=w.state().drafts.at(-1),again=await w.run(d.id);
 await assert.rejects(()=>w.resolve(d.id,again,'correct-rejected',identical.id),/Select a different/);
 const closed=await w.resolve(d.id,again,'correct-rejected',corrected.id);
 assert.equal(closed.history.at(-1).correctedDraftId,corrected.id);assert.ok(closed.drafts.some(x=>x.id===identical.id));assert.ok(closed.drafts.some(x=>x.id===unrelated.id));
});
test('N5R-F1 rejection archive is atomic under storage refusal and preserves exact proof after retry',async()=>{
 const {f,w,d,p}=await rejectedFixture(),r=await w.run(d.id),raw=f.s.getItem(w.storageKey);
 f.s.fail=true;await assert.rejects(()=>w.resolve(d.id,r,'keep-rejected'),/quota/);f.s.fail=false;
 assert.equal(f.s.getItem(w.storageKey),raw);
 const unlocked=f.writer(f.accounts.scope(),{});assert.throws(()=>unlocked.resolve(d.id,r,'keep-rejected'),/Web Locks/);
 assert.equal(f.s.getItem(w.storageKey),raw);
 const closed=await w.resolve(d.id,r,'keep-rejected');
 assert.deepEqual(closed.history.at(-1),{draft:p,resolution:'rejected-local-only',rejection:r});
 // Corrupt proof must not be silently normalized or allow new writes.
 const original=f.s.getItem(w.storageKey);
 for(const alter of [h=>delete h.rejection,h=>{h.rejection.request_id='wrong';},h=>{h.rejection.applied_items=[];},h=>{h.resolution='local-only';}]){
  const bad=C.clone(closed);alter(bad.history.at(-1));f.s.setItem(w.storageKey,C.canonical(bad));const broken=f.s.getItem(w.storageKey);
  assert.throws(()=>w.state());await assert.rejects(()=>w.capture(closed.view,{...closed.view,wm:false},closed.reviews));
  assert.equal(f.s.getItem(w.storageKey),broken);
 }
 f.s.setItem(w.storageKey,original);assert.deepEqual(w.state(),closed);
});
test('N5R-F1 fresh correction review must be made after archived rejection and latest local journal change',async()=>{
 const {f,w,bad,d,bases}=await rejectedFixture(),r=await w.run(d.id);
 await w.resolve(d.id,r,'keep-rejected');
 const n=await draft(w,bad,{...bad,cycles:[{...cycle,every:8}]},bases),proof=await w.read(DIG);
 const other=f.writer(),st=other.state();await other.capture(st.view,{...st.view,wm:false},st.reviews);
 const raw=f.s.getItem(w.storageKey);
 await assert.rejects(()=>w.prepare(n.id,proof),/again after resolving/);
 assert.equal(f.s.getItem(w.storageKey),raw);
 const fresh=await w.read(DIG);await assert.rejects(()=>w.prepare(n.id,C.clone(fresh)),/Review the exact/);
 const prepared=await w.prepare(n.id,fresh);assert.equal(prepared.intent.expectedRevision,fresh.revision);
 assert.equal(f.server.receipts.size,0);
});
test('N5R-F1 late rejected response across A-B-A cannot transfer proof or archive the original account request',async()=>{
 const {f,w,d,p}=await rejectedFixture(),held=f.server.hold(),run=w.run(d.id);
 await held.begun;f.bind(B);const b=f.writer();assert.deepEqual(b.state().drafts,[]);
 f.bind(A);const back=f.writer();assert.deepEqual(back.state().drafts[0].intent,p.intent);
 held.release();await assert.rejects(run,/account changed/);
 const result=await back.run(d.id);assert.equal(result.status,'rejected');assert.equal(result.replayed,true);
 assert.throws(()=>w.resolve(d.id,result,'keep-rejected'),/account changed/);
 assert.equal(back.state().drafts.length,1);await back.resolve(d.id,result,'keep-rejected');
 assert.equal(back.state().history.at(-1).rejection.request_id,p.intent.requestId);
});


test('R1R-CAP-C exact scalar capacity rejection survives lost reply, offline-equivalent reload, malformed proof and archive quota failure',async()=>{
 const f=fixture(),w=f.writer(),v=defaults();f.server.mutate(A,T,put([]));
 const bases=await w.applyReview(await w.read(T),v,v,[]);
 const edited={...v,away:['2026-12-01']},d=await draft(w,v,edited,bases),p=await prepare(w,d);
 // Independent pending request and stale local-only fallback must survive.
 const newer={...edited,show:false};const other=await draft(w,edited,newer,bases);await prepare(w,other);
 await w.capture(edited,{...edited,garbage:[]},bases);
 const original=w.state(),raw=f.s.getItem(w.storageKey);
 assert.equal(original.localDrafts.length,1);
 const row=f.server.snapshot(A,T),clock=f.server.clock(),rows=C.clone([...f.server.rows.entries()]);
 f.server.failNext('22023');await assert.rejects(()=>w.run(d.id),/not confirmed/);
 assert.equal(f.server.rejections.size,0);assert.equal(f.s.getItem(w.storageKey),raw);
 f.server.rejectNext('collection_capacity');f.server.lose();await assert.rejects(()=>w.run(d.id),/not confirmed/);
 assert.equal(f.server.rejections.size,1);assert.equal(f.server.receipts.size,0);
 assert.equal(f.server.clock(),clock);assert.deepEqual([...f.server.rows.entries()],rows);assert.equal(f.s.getItem(w.storageKey),raw);
 f.bind(B);assert.deepEqual(f.writer().state().drafts,[]);
 f.bind(A);const back=f.writer();assert.deepEqual(back.state(),original);
 f.server.failNext('NETWORK');await assert.rejects(()=>back.run(d.id),/not confirmed/);
 assert.equal(f.s.getItem(w.storageKey),raw);
 f.server.malform();await assert.rejects(()=>back.run(d.id),/identity was not confirmed/);
 const proof=await back.run(d.id);assert.equal(proof.status,'rejected');assert.equal(proof.replayed,true);
 assert.equal(proof.rejection_code,'collection_capacity');assert.equal(proof.rejected_revision,p.intent.expectedRevision);
 assert.deepEqual(proof.current,row);
 for(const alter of [r=>{r.owner=B;},r=>{r.target.path='done';},r=>{r.request_id=randomUUID();},r=>{r.change.value=['2026-12-02'];},
  r=>{r.rejected_revision=null;},r=>{r.replayed='true';},r=>{r.applied_items=[];},r=>{r.current.record.value=['2026-12-02'];},r=>{r.rejection_code='unknown_capacity';}]){
  const wrong=C.clone(proof);alter(wrong);assert.throws(()=>C.checkResult(wrong,A,p.intent,p.base));
 }
 await assert.rejects(()=>back.resolve(d.id,C.clone(proof),'keep-rejected'),/Original displayed/);
 await assert.rejects(()=>back.resolve(d.id,proof,'confirm'),/definitive Calendar rejection/);
 await assert.rejects(()=>back.localOnly(d.id),/Pending Calendar request/);
 f.s.fail=true;await assert.rejects(()=>back.resolve(d.id,proof,'keep-rejected'),/quota/);f.s.fail=false;
 assert.equal(f.s.getItem(w.storageKey),raw);
 const closed=await back.resolve(d.id,proof,'keep-rejected');
 assert.deepEqual(closed.view,original.view);assert.deepEqual(closed.reviews,original.reviews);
 assert.deepEqual(closed.localDrafts,original.localDrafts);assert.deepEqual(closed.localHistory,original.localHistory);
 assert.deepEqual(closed.drafts,original.drafts.filter(x=>x.id!==d.id));
 assert.deepEqual(closed.history.at(-1),{draft:p,resolution:'rejected-local-only',rejection:proof});
 assert.deepEqual(f.writer().state(),closed);assert.equal(f.server.rejections.size,1);assert.equal(f.server.receipts.size,0);
 assert.ok(sent(f).every(x=>x.args.p_request_id===p.intent.requestId&&C.same(x.args.p_change,p.intent.change)));
 const corrected=await draft(back,closed.view,{...closed.view,away:['2026-12-02']},closed.reviews);
 await assert.rejects(()=>back.prepare(corrected.id),/after the rejection/);
 const next=await prepare(back,corrected);assert.notEqual(next.intent.requestId,p.intent.requestId);
 assert.equal(f.server.receipts.size,0);
});
test('R1R-CAP-C capacity reason is restricted to the reviewed cross-app practical scalar paths, not digital cycles',async()=>{
 const {f,w,d,p}=await rejectedFixture(),result=await w.run(d.id);
 assert.equal(result.rejection_code,'invalid_value');
 assert.throws(()=>C.checkResult({...result,rejection_code:'collection_capacity'},A,p.intent,p.base),/rejection evidence/);
 const raw=f.s.getItem(w.storageKey);
 f.server.alterNext(r=>({...r,rejection_code:'collection_capacity'}));
 await assert.rejects(()=>w.run(d.id),/rejection evidence/);
 assert.equal(f.s.getItem(w.storageKey),raw);assert.deepEqual(w.state().drafts[0],p);
});
