const {test}=require('node:test'),assert=require('node:assert/strict');
const C=require('../staging/calendar-writer.js'),R=require('../staging/calendar-collection-cache.js');
const A='10000000-0000-4000-8000-000000000002',B='10000000-0000-4000-8000-000000000003';
const home={id:'sk_home',kind:'home',name:'Clean 日本語',every:7,anchor:'2026-11-29',wk:true,color:'#123456'};
const garbage={id:'g1',label:'燃えるごみ',short:'燃',icon:'flame',color:'#abcdef',days:[1,4],weeks:[]};
const hex=n=>n.toString(16).padStart(32,'0'),stamp='2026-11-29T00:00:00Z';
function row(path,key,value,seq,deleted=false,owner=A){
 const target={doc:'calapp_sukkiri',app:'sukkiri',path,key};
 return {protocol:'calendar.shared.v1',owner,target,revision:hex(seq),record:{user_id:owner,doc:target.doc,path,item_key:key,owner_app:target.app,value:C.clone(value),seq,updated_by:'sukkiri',deleted_at:deleted?stamp:null,updated_at:stamp}};
}
function collection(path,status,records=[],owner=A){
 return {protocol:R.protocol,owner,consumer:'cal',source_app:'sukkiri',doc:'calapp_sukkiri',path,status,
  revision:records.length?hex(Math.max(...records.map(s=>s.record.seq))):null,max_seq:records.length?Math.max(...records.map(s=>s.record.seq)):null,records:C.clone(records)};
}
function storage(){
 const data=new Map();return {data,fail:false,getItem:k=>data.get(k)??null,setItem(k,v){if(this.fail)throw Error('quota exceeded');data.set(k,String(v));}};
}
function locks(){
 const queues=new Map();return {request(k,{signal},work){const p=(queues.get(k)||Promise.resolve()).catch(()=>{}).then(()=>{if(signal.aborted)throw Error('Account aborted');return work();});queues.set(k,p);return p;}};
}
function fixture(){
 const store=storage(),l=locks(),calls=[],responses=new Map();let owner=A,scope;
 const accounts=C.createAccounts({getOwner:()=>owner});
 const bind=o=>{owner=o;scope=accounts.bind(o);return scope;};bind(A);
 const controller=(s=scope,lk=l)=>R.create({scope:s,storage:store,locks:lk,client:{rpc:async(name,args)=>{
  calls.push({owner:s.owner,name,args:C.clone(args)});const value=responses.get(s.owner+':'+args.p_path);
  if(typeof value==='function')return value();return value||{data:collection(args.p_path,'absent',[],s.owner),error:null};
 }}});
 const reply=(path,v,o=A)=>responses.set(o+':'+path,{data:C.clone(v),error:null});
 const fail=(path,o=A)=>responses.set(o+':'+path,{data:null,error:{code:'NETWORK'}});
 return {store,l,calls,responses,bind,scope:()=>scope,controller,reply,fail};
}
test('N5R-C exact status distinguishes absence, final deletion, legacy null and configured fallback',()=>{
 const absent=collection('cycles','absent'),live=collection('cycles','items',[row('cycles','sk_home',home,1)]),gone=collection('cycles','deleted',[row('cycles','sk_home',home,2,true)]);
 for(const v of [absent,live,gone])assert.deepEqual(R.check(v,A,'cycles'),v);
 assert.equal(R.project(absent),null);assert.deepEqual(R.project(live),[home]);assert.deepEqual(R.project(gone),[]);
 for(const value of [null,[],[{...garbage,days:[]}]])assert.equal(R.project(R.check(collection('garbage','scalar',[row('garbage','',value,3)]),A,'garbage')),null);
 assert.deepEqual(R.project(collection('garbage','scalar',[row('garbage','',[garbage],4)])),[garbage]);
 const converted=collection('garbage','items',[row('garbage','',[garbage],6,true),row('garbage','g1',garbage,5)]);
 assert.deepEqual(R.project(R.check(converted,A,'garbage')),[garbage]);
});
test('N5R-C independently commits deletion and a valid other path despite a held/failed collection',async()=>{
 const f=fixture(),a=f.controller();
 f.reply('cycles',collection('cycles','items',[row('cycles','sk_home',home,1)]));
 f.reply('garbage',collection('garbage','items',[row('garbage','g1',garbage,2)]));
 await Promise.all([a.refresh('cycles'),a.refresh('garbage')]);assert.deepEqual(a.current().cycles,[home]);assert.deepEqual(a.current().garbage,[garbage]);
 f.reply('cycles',collection('cycles','deleted',[row('cycles','sk_home',home,3,true)]));f.fail('garbage');
 await Promise.all([a.refresh('cycles'),a.refresh('garbage')]);let v=a.current();
 assert.deepEqual(v.cycles,[]);assert.equal(v.details.cycles.status,'deleted');assert.deepEqual(v.garbage,[garbage]);assert.match(v.details.garbage.note,/held/);
 const reload=f.controller();assert.deepEqual(reload.current().cycles,[]);assert.deepEqual(reload.current().garbage,[garbage]);
 f.reply('cycles',collection('cycles','absent'));f.reply('garbage',collection('garbage','items',[row('garbage','g1',{...garbage,days:[2]},4)]));
 await Promise.all([reload.refresh('cycles'),reload.refresh('garbage')]);v=reload.current();
 assert.deepEqual(v.cycles,[]);assert.match(v.details.cycles.note,/absent: retained/);assert.deepEqual(v.garbage,[{...garbage,days:[2]}]);
 assert.ok(f.calls.every(x=>x.name==='ga_calendar_collection_read'&&x.args.p_consumer==='cal'));
});
test('N5R-C mixed, malformed and invalid display values retain independent last-good bytes',async()=>{
 const f=fixture(),a=f.controller();
 const g=collection('garbage','items',[row('garbage','g1',garbage,2)]);f.reply('garbage',g);await a.refresh('garbage');const raw=f.store.getItem(a.key('garbage'));
 const bad=[
  collection('garbage','mixed',[row('garbage','',[garbage],3),row('garbage','g1',garbage,2,true)]),
  collection('garbage','items',[row('garbage','g1',{...garbage,icon:'constructor'},4)]),
  collection('garbage','items',[row('garbage','g1',{...garbage,color:'red;display:none'},4)]),
  collection('garbage','items',[row('garbage','g1',{...garbage,id:'other'},4)]),
  {...g,status:'deleted'}, {...g,owner:B}, {...g,max_seq:100}, {...g,records:[...g.records,...g.records]},
  {...g,records:[{...g.records[0],record:{...g.records[0].record,user_id:B}}]}
 ];
 for(const v of bad){f.reply('garbage',v);const result=await a.refresh('garbage');assert.deepEqual(result.garbage,[garbage]);assert.match(result.details.garbage.note,/held/);assert.equal(f.store.getItem(a.key('garbage')),raw);}
 f.reply('cycles',collection('cycles','items',[row('cycles','sk_home',{...home,anchor:'2026-02-30'},5)]));
 assert.equal((await a.refresh('cycles')).cycles,null);
 f.reply('cycles',collection('cycles','items',[row('cycles','sk_home',{...home,name:'<b id="probe">Text</b>'},6),row('cycles','sk_sk_home',home,7)]));
 assert.equal((await a.refresh('cycles')).cycles,null);
 f.reply('cycles',collection('cycles','items',[row('cycles','sk_sk_home',home,8)]));assert.deepEqual((await a.refresh('cycles')).cycles,[home]);
 assert.equal(f.store.getItem(a.key('garbage')),raw);
});
test('N5R-C stale, equal-version changed, purged and newly discovered older rows cannot overwrite confirmed evidence',async()=>{
 const f=fixture(),a=f.controller(),b=f.controller();
 const one=row('cycles','sk_home',home,2),other=row('cycles','sk_other',{...home,id:'sk_other'},3);
 const original=collection('cycles','items',[one,other]);f.reply('cycles',original);await a.refresh('cycles');assert.deepEqual(b.current().cycles,[home,other.record.value]);
 const newest=collection('cycles','items',[row('cycles','sk_home',home,4,true),other]);f.reply('cycles',newest);await b.refresh('cycles');
 const raw=f.store.getItem(a.key('cycles'));
 for(const v of [
  original,
  collection('cycles','items',[row('cycles','sk_home',{...home,name:'Changed same sequence'},4,true),other]),
  collection('cycles','items',[row('cycles','sk_other',other.record.value,5)]),
  collection('cycles','items',[row('cycles','sk_home',home,1),row('cycles','sk_other',other.record.value,5)]),
  collection('cycles','items',[row('cycles','sk_ancient',{...home,id:'sk_ancient'},1),...newest.records])
 ]){
  f.reply('cycles',v);const result=await a.refresh('cycles');assert.deepEqual(result.cycles,[other.record.value]);assert.match(result.details.cycles.note,/held/);assert.equal(f.store.getItem(a.key('cycles')),raw);
 }
 assert.equal(a.current().details.cycles.max_seq,4);
});
test('N5R-C quota, corrupt bytes and missing locks keep old evidence, not a false empty result',async()=>{
 const f=fixture(),a=f.controller(),old=collection('cycles','items',[row('cycles','sk_home',home,1)]);
 f.reply('cycles',old);await a.refresh('cycles');const key=a.key('cycles'),raw=f.store.getItem(key);
 f.reply('cycles',collection('cycles','deleted',[row('cycles','sk_home',home,2,true)]));
 f.store.fail=true;assert.deepEqual((await a.refresh('cycles')).cycles,[home]);f.store.fail=false;
 assert.equal(f.store.getItem(key),raw);const unlocked=f.controller(f.scope(),{});assert.deepEqual((await unlocked.refresh('cycles')).cycles,[home]);
 f.store.setItem(key,'{corrupt');const result=await a.refresh('cycles');assert.deepEqual(result.cycles,[home]);assert.match(result.details.cycles.note,/cache held/);
 assert.equal(f.store.getItem(key),'{corrupt');
 f.reply('garbage',collection('garbage','items',[row('garbage','g1',garbage,3)]));assert.deepEqual((await a.refresh('garbage')).garbage,[garbage]);
 assert.equal(f.store.getItem(key),'{corrupt');assert.equal(f.controller().current().cycles,null);
});
test('N5R-C garbage migration, last rule retirement and empty schedule preserve local fallback semantics',async()=>{
 const f=fixture(),a=f.controller();
 f.reply('garbage',collection('garbage','scalar',[row('garbage','',[garbage],1)]));await a.refresh('garbage');
 const converted=collection('garbage','items',[row('garbage','',[garbage],3,true),row('garbage','g1',garbage,2)]);f.reply('garbage',converted);assert.deepEqual((await a.refresh('garbage')).garbage,[garbage]);
 f.reply('garbage',collection('garbage','mixed',[row('garbage','',[garbage],4),row('garbage','g1',garbage,2)]));assert.deepEqual((await a.refresh('garbage')).garbage,[garbage]);
 f.reply('garbage',collection('garbage','items',[row('garbage','',[garbage],5,true),row('garbage','g1',{...garbage,days:[]},6)]));
 let v=await a.refresh('garbage');assert.equal(v.garbage,null);assert.equal(v.details.garbage.status,'items');
 f.reply('garbage',collection('garbage','deleted',[row('garbage','',[garbage],5,true),row('garbage','g1',{...garbage,days:[]},7,true)]));
 v=await a.refresh('garbage');assert.equal(v.garbage,null);assert.equal(v.details.garbage.status,'deleted');assert.equal(f.controller().current().garbage,null);
});
test('N5R-C owner switch aborts a late read, separate path can finish while another waits, original cache survives A-B-A',async()=>{
 const f=fixture(),a=f.controller(),old=collection('cycles','items',[row('cycles','sk_home',home,1)]);
 f.reply('cycles',old);await a.refresh('cycles');
 let release,started;const begun=new Promise(r=>started=r),hold=new Promise(r=>release=r);
 f.responses.set(A+':cycles',async()=>{started();await hold;return {data:collection('cycles','deleted',[row('cycles','sk_home',home,3,true)]),error:null};});
 const waiting=a.refresh('cycles');await begun;
 f.reply('garbage',collection('garbage','items',[row('garbage','g1',garbage,2)]));assert.deepEqual((await a.refresh('garbage')).garbage,[garbage]);
 const raw=f.store.getItem(a.key('cycles'));f.bind(B);const b=f.controller();assert.equal(b.current().cycles,null);assert.equal(b.current().garbage,null);
 f.reply('cycles',collection('cycles','items',[row('cycles','sk_home',{...home,name:'Owner B'},4,false,B)],B),B);assert.equal((await b.refresh('cycles')).cycles[0].name,'Owner B');
 f.bind(A);const back=f.controller();assert.deepEqual(back.current().cycles,[home]);assert.deepEqual(back.current().garbage,[garbage]);
 release();await assert.rejects(waiting,/account changed/);assert.equal(f.store.getItem(back.key('cycles')),raw);
});

test('N5R-C local cache byte bound and incomplete/inconsistently ordered snapshots fail without pruning',async()=>{
 const f=fixture(),a=f.controller(),one=row('cycles','sk_home',home,1);
 f.reply('cycles',collection('cycles','items',[one]));await a.refresh('cycles');const key=a.key('cycles'),before=f.store.getItem(key);
 f.reply('cycles',collection('cycles','items',[row('cycles','sk_home',{...home,name:'日'.repeat(810000)},2)]));
 const oversized=await a.refresh('cycles');assert.deepEqual(oversized.cycles,[home]);assert.match(oversized.details.cycles.note,/local cache limit/);
 assert.equal(f.store.getItem(key),before);
 const other=row('cycles','sk_other',{...home,id:'sk_other'},3);
 f.reply('cycles',collection('cycles','items',[other,one]));
 assert.deepEqual((await a.refresh('cycles')).cycles,[home]);assert.equal(f.store.getItem(key),before);
 const incomplete=collection('cycles','items',[one]);delete incomplete.records[0].record.updated_at;
 f.reply('cycles',incomplete);assert.deepEqual((await a.refresh('cycles')).cycles,[home]);assert.equal(f.store.getItem(key),before);
});


test('R1R-CAP-C 1024 retained home-cycle rows confirm; 1025 or exact server capacity refusal holds all original evidence',async()=>{
 const f=fixture(),a=f.controller(),rows=Array.from({length:1023},(_,i)=>{
  const id='sk_historic_'+String(i).padStart(4,'0');return row('cycles',id,{...home,id},i+1,true);
 });
 rows.push(row('cycles','sk_z_live',{...home,id:'sk_z_live'},1024));
 const at=collection('cycles','items',rows);f.reply('cycles',at);
 const confirmed=await a.refresh('cycles');assert.deepEqual(confirmed.cycles,[rows.at(-1).record.value]);assert.equal(confirmed.details.cycles.note,'confirmed');
 const raw=f.store.getItem(a.key('cycles'));assert.deepEqual(JSON.parse(raw).collection,at);
 const over=collection('cycles','items',[...rows,row('cycles','sk_zz_extra',{...home,id:'sk_zz_extra'},1025)]);
 f.reply('cycles',over);assert.match((await a.refresh('cycles')).details.cycles.note,/held:.*retained-row capacity/);
 assert.equal(f.store.getItem(a.key('cycles')),raw);
 f.responses.set(A+':cycles',{data:null,error:{code:'22023',message:'calendar collection exceeds review limit'}});
 const held=await a.refresh('cycles');assert.match(held.details.cycles.note,/held:.*reviewed server capacity/);
 assert.deepEqual(held.cycles,confirmed.cycles);assert.equal(f.store.getItem(a.key('cycles')),raw);
 assert.deepEqual(f.controller().current().cycles,confirmed.cycles);
 f.responses.set(A+':cycles',{data:null,error:{code:'22023',message:'unrelated input error'}});
 assert.match((await a.refresh('cycles')).details.cycles.note,/held:.*unavailable/);
 assert.equal(f.store.getItem(a.key('cycles')),raw);
});
test('R1R-CAP-C exact full canonical UTF-8 cache-slot byte limit is inclusive; oversized history is never truncated',async()=>{
 // Synthetic defensive boundary; the actual server also enforces row and
 // snapshot-array byte limits before returning any collection.
 const f=fixture(),a=f.controller(),bytes=s=>new TextEncoder().encode(s).length;
 const slot=v=>C.canonical({version:1,owner:A,path:'cycles',collection:v});
 const prefix='日本語';
 const build=(name,seq)=>collection('cycles','items',[row('cycles','sk_home',{...home,name},seq)]);
 const n=2400000-bytes(slot(build(prefix,1)));assert.ok(n>0);
 const at=build(prefix+'x'.repeat(n),1);assert.equal(bytes(slot(at)),2400000);assert.ok(slot(at).length<2400000);
 f.reply('cycles',at);const confirmed=await a.refresh('cycles');assert.equal(confirmed.details.cycles.note,'confirmed');
 const raw=f.store.getItem(a.key('cycles'));assert.equal(raw,slot(at));
 const over=build(prefix+'x'.repeat(n+1),2);assert.equal(bytes(slot(over)),2400001);
 f.reply('cycles',over);const held=await a.refresh('cycles');
 assert.match(held.details.cycles.note,/held:.*local cache limit/);assert.equal(f.store.getItem(a.key('cycles')),raw);
 assert.deepEqual(held.cycles,confirmed.cycles);assert.deepEqual(f.controller().current().cycles,confirmed.cycles);
});
