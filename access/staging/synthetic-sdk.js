/* Synthetic loopback fixture only. No API key, external network, real login, or live writes. */
(function(){
 'use strict';
 if(!['127.0.0.1','localhost','[::1]'].includes(location.hostname))throw Error('N5B preview requires loopback.');
 const A='10000000-0000-4000-8000-000000000002',B='10000000-0000-4000-8000-000000000003';
 const DB='n5b-synthetic-server-v1',SESSION='n5b-synthetic-owner';
 const clone=x=>JSON.parse(JSON.stringify(x)),same=(a,b)=>CalN5B.same(a,b),key=t=>JSON.stringify([t.doc,t.path,t.key]);
 const session=()=>{const id=sessionStorage.getItem(SESSION);return [A,B].includes(id)?{user:{id,is_anonymous:false},access_token:'synthetic:'+id}:null;};
 const store=()=>{const s=JSON.parse(localStorage.getItem(DB)||'{"seq":0,"rows":{},"receipts":{}}');s.rejections??={};return s;};
 const persist=s=>localStorage.setItem(DB,JSON.stringify(s));
 const callbacks=new Set();let offline=sessionStorage.getItem('n5r-c-offline')==='1',lost=false,malformed=false,delay=null,remoteDelay=null,writeError=null,rejectNext=null;
 const calls=[];
 const error=(code,message)=>({data:null,error:{code,message}});
 const ok=data=>({data:clone(data),error:null});
 const revision=n=>n.toString(16).padStart(32,'0');
 const snap=(s,owner,t)=>{
  const row=s.rows[owner]?.[key(t)]||null;
  return {protocol:'calendar.shared.v1',owner,target:clone(t),revision:row?revision(row.seq):null,record:row?clone(row):null};
 };
 function mutate(s,owner,t,c){
  s.rows[owner]??={};const old=s.rows[owner][key(t)]||null;
  if(c.op==='remove'&&!old)throw Error('absent item');
  const seq=++s.seq,row={user_id:owner,doc:t.doc,path:t.path,item_key:t.key,owner_app:t.app,updated_by:t.app,
   value:c.op==='put'?clone(c.value):clone(old.value),seq,deleted_at:c.op==='remove'?'2026-11-29T00:00:00Z':null,updated_at:'2026-11-29T00:00:00Z'};
  s.rows[owner][key(t)]=row;return snap(s,owner,t);
 }
 function collection(s,owner,path){
  const records=Object.values(s.rows[owner]||{}).filter(r=>r.doc==='calapp_sukkiri'&&r.owner_app==='sukkiri'&&r.path===path)
   .map(r=>snap(s,owner,{doc:r.doc,app:r.owner_app,path:r.path,key:r.item_key})).sort((a,b)=>a.target.key<b.target.key?-1:a.target.key>b.target.key?1:0);
  const live=records.filter(r=>r.record.deleted_at===null),hasScalar=live.some(r=>r.target.key===''),hasItems=records.some(r=>r.target.key!=='');
  const bad=records.some(r=>path==='cycles'&&(!r.target.key.startsWith('sk_')||r.target.key.length<=3));
  const max=records.length?Math.max(...records.map(r=>r.record.seq)):null;
  // Opaque synthetic revision; actual MD5/UTC behavior is tested in Commonplace.
  return {protocol:'calendar.shared.collection.v1',owner,consumer:'cal',source_app:'sukkiri',doc:'calapp_sukkiri',path,
   status:!records.length?'absent':bad?'unreviewed':hasScalar&&hasItems?'mixed':!live.length?'deleted':hasScalar?'scalar':'items',
   revision:max===null?null:revision(max),max_seq:max,records};
 }
 async function execute(name,args,headers,signal){
  const owner=headers.Authorization?.replace('Bearer synthetic:','');calls.push({name,args:clone(args),owner:owner||null});
  if(![A,B].includes(owner))return error('42501','synthetic account required');
  if(signal?.aborted)throw Error('Synthetic request aborted');
  if(offline)return error('NETWORK','Synthetic offline');
  if(name==='ga_calendar_collection_read'){
   if(args.p_consumer!=='cal'||!['cycles','garbage'].includes(args.p_path))return error('22023','Unreviewed collection');
   const path=args.p_path,raw=sessionStorage.getItem('n5r-c-override:'+owner+':'+path);
   const result=raw===null?ok(collection(store(),owner,path)):JSON.parse(raw);
   if(remoteDelay&&remoteDelay.path===path){const waiting=remoteDelay;remoteDelay=null;waiting.started();await waiting.promise;}
   return result;
  }
  if(name==='ga_calendar_shared_read')return ok(snap(store(),owner,args.p_target));
  if(name==='ga_calendar_shared_list'){
   const s=store(),records=Object.values(s.rows[owner]||{}).filter(r=>r.doc==='calapp_sukkiri'&&r.path===args.p_path&&r.owner_app===args.p_app)
    .map(r=>snap(s,owner,{doc:r.doc,app:r.owner_app,path:r.path,key:r.item_key})).sort((a,b)=>a.target.key.localeCompare(b.target.key));
   return ok({protocol:'calendar.shared.v1',owner,app:args.p_app,path:args.p_path,records});
  }
  if(name!=='ga_calendar_shared_write')return error('42501','Synthetic RPC outside N5B');
  if(writeError){const code=writeError;writeError=null;return error(code,'Synthetic uncertain write error');}
  const {p_target:t,p_change:c,p_expected_revision:rev,p_request_id:id}=args,s=store();
  const current=snap(s,owner,t),receipt=s.receipts[owner+':'+id],rejected=s.rejections[owner+':'+id],envelope={protocol:'calendar.shared.v1',owner,target:t,request_id:id,expected_revision:rev,change:c};
  let result;
  if(receipt){
   if(!same(receipt.envelope,envelope))return error('22023','original calendar request changed');
   result={...envelope,status:'saved',replayed:true,applied_revision:receipt.applied_revision,applied_items:[],current};
  }else if(rejected){
   if(!same(rejected.envelope,envelope))return error('22023','original calendar request changed');
   result={...envelope,status:'rejected',replayed:true,rejection_code:rejected.reason,rejected_revision:rev,current};
  }else if(rev!==current.revision)result={...envelope,status:'conflict',replayed:false,current};
  else{
   // Synthetic reproduction of the bounded candidate-29 cases exercised
   // here; the actual SQL validation/security suite lives in Commonplace.
   let reason=rejectNext;rejectNext=null;
   if(!reason&&c.op==='remove'&&(!current.record||current.record.deleted_at!==null))reason='not_live_item';
   if(!reason&&c.op==='put'&&t.path==='cycles'&&(!Number.isSafeInteger(c.value?.every)||c.value.every<1))reason='invalid_value';
   if(reason){
    s.rejections[owner+':'+id]={envelope:clone(envelope),reason};persist(s);
    result={...envelope,status:'rejected',replayed:false,rejection_code:reason,rejected_revision:rev,current};
   }else{
    const after=mutate(s,owner,t,c);
    s.receipts[owner+':'+id]={envelope:clone(envelope),applied_revision:after.revision};persist(s);
    result={...envelope,status:'saved',replayed:false,applied_revision:after.revision,applied_items:[],current:after};
   }
  }
  if(delay){const waiting=delay;delay=null;waiting.started();await waiting.promise;}
  if(lost){lost=false;return error('NETWORK','Synthetic reply lost after commit');}
  if(malformed){malformed=false;result={...result,request_id:'wrong'};}
  return ok(result);
 }
 function builder(fn){
  const headers={};let signal=null,single=false;
  const b=new Proxy({},{
   get(_,prop){
    if(prop==='then')return (yes,no)=>Promise.resolve().then(()=>fn(headers,signal,single)).then(yes,no);
    if(prop==='setHeader')return (k,v)=>{headers[k]=v;return b;};
    if(prop==='abortSignal')return s=>{signal=s;return b;};
    if(prop==='single'||prop==='maybeSingle')return ()=>{single=true;return b;};
    return ()=>b;
   }
  });return b;
 }
 function changeOwner(id){
  if(id!==null&&![A,B].includes(id))throw Error('Use a synthetic owner.');
  if(id===null)sessionStorage.removeItem(SESSION);else sessionStorage.setItem(SESSION,id);
  const s=session();for(const f of callbacks)f(s?'SIGNED_IN':'SIGNED_OUT',s);
 }
 window.CalN5BFixture={
  A,B,signIn:changeOwner,signOut:()=>changeOwner(null),calls:()=>clone(calls),server:()=>clone(store()),
  offline:v=>{offline=!!v;if(offline)sessionStorage.setItem('n5r-c-offline','1');else sessionStorage.removeItem('n5r-c-offline');},loseNextReply:()=>{lost=true;},malformNextReply:()=>{malformed=true;},failNextWrite:code=>{writeError=code;},rejectNextWrite:code=>{rejectNext=code;},
  holdNextWrite(){let release,started;const promise=new Promise(r=>release=r),begun=new Promise(r=>started=r);delay={promise,started};return {begun,release};},
  holdNextRemote(path='cycles'){let release,started;const promise=new Promise(r=>release=r),begun=new Promise(r=>started=r);remoteDelay={path,promise,started};return {begun,release};},
  legacy(owner,t,c){const s=store();const out=mutate(s,owner,t,c);persist(s);return out;},
  collection(owner,path){return clone(collection(store(),owner,path));},
  overrideCollection(owner,path,result){
   const key='n5r-c-override:'+owner+':'+path;
   if(result===null)sessionStorage.removeItem(key);else sessionStorage.setItem(key,JSON.stringify(result));
  },
  purge(owner,t){const s=store();delete s.rows[owner]?.[key(t)];persist(s);},
 };
 window.supabase={createClient(url,token){
  if(url!=='http://127.0.0.1'||token!=='synthetic-n5b')throw Error('Nonfixture client refused.');
  return {
   from(table){return builder(async(headers,signal,single)=>{
    if(table==='akatsuki_docs'){calls.push({name:'legacy-grouped-read'});return error('42501','Grouped view is not a N5R-C fallback');}
    // Unrelated Calendar domains are stubbed, never written to any backend.
    return ok(single?null:[]);
   });},
   rpc(name,args={}){return builder((h,s)=>execute(name,args,h,s));},
   auth:{getSession:async()=>({data:{session:session()},error:null}),
    onAuthStateChange(fn){callbacks.add(fn);return {data:{subscription:{unsubscribe(){callbacks.delete(fn);}}}};},
    signOut:async()=>{changeOwner(null);return {error:null};},
    signInWithPassword:async()=>error('42501','Use synthetic account buttons; never enter a real password.'),
    signUp:async()=>error('42501','Hosted enrollment on hold.'),
    signInWithOAuth:async()=>error('42501','Hosted authentication disabled in preview.')
   }
  };
 }};
})();
