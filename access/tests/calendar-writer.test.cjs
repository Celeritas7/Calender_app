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
 const rows=new Map(),receipts=new Map(),calls=[];let seq=0,lose=false,malformed=false,held=null;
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
  const t=args.p_target,c=args.p_change,rev=args.p_expected_revision,id=args.p_request_id,receiptKey=owner+':'+id,current=snapshot(owner,t);
  const envelope={protocol:C.protocol,owner,target:t,request_id:id,expected_revision:rev,change:c};
  const prior=receipts.get(receiptKey);let result;
  if(prior){if(!C.same(prior.envelope,envelope))return {error:{code:'22023'}};result={...envelope,status:'saved',replayed:true,applied_revision:prior.revision,applied_items:[],current};}
  else if(rev!==current.revision)result={...envelope,status:'conflict',replayed:false,current};
  else{const after=mutate(owner,t,c);receipts.set(receiptKey,{envelope:C.clone(envelope),revision:after.revision});result={...envelope,status:'saved',replayed:false,applied_revision:after.revision,applied_items:[],current:after};}
  if(held){const h=held;held=null;h.started();await h.wait;}
  if(lose){lose=false;return {error:{code:'NETWORK'}};}
  if(malformed){malformed=false;return {data:{...result,request_id:'wrong'}};}
  return {data:C.clone(result),error:null};
 }
 return {rows,receipts,calls,snapshot,mutate,lose(){lose=true;},malform(){malformed=true;},hold(){let release,started;const wait=new Promise(r=>release=r),begun=new Promise(r=>started=r);held={wait,started};return {begun,release};},rpc};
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
 assert.deepEqual(await w.capture(v,v,[]),{viewSaved:true,drafts:0});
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
