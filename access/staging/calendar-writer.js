/* N5B preparation only. No legacy writes, activation toggle or hosted connection. */
(function(root){
 'use strict';
 const protocol='calendar.shared.v1',doc='calapp_sukkiri',whole=['away','done','overrides','block','show','wm'];
 const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
 const hash=x=>typeof x==='string'&&/^[0-9a-f]{32}$/.test(x);
 const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
 const bytes=s=>new TextEncoder().encode(s).length;
 const rejectionCodes=['invalid_value','invalid_put','duplicate_cycle','not_live_item','legacy_reconciliation','invalid_operation','collection_capacity'];
 const exact=(v,keys)=>obj(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
 const timestamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
 function canonical(x,limit=32){
  function norm(v,d){
   if(d>limit)throw Error('Calendar data is too deeply nested.');
   if(v===null||typeof v==='boolean'||typeof v==='string'||typeof v==='number'&&Number.isFinite(v))return v;
   if(Array.isArray(v))return v.map(a=>norm(a,d+1));
   if(obj(v))return Object.fromEntries(Object.keys(v).sort().map(k=>[k,norm(v[k],d+1)]));
   throw Error('Calendar data is not JSON.');
  }
  return JSON.stringify(norm(x,0));
 }
 const clone=x=>JSON.parse(canonical(x)),same=(a,b)=>canonical(a)===canonical(b);
 const target=(path,key='')=>({doc,app:'cal',path,key});
 function checkTarget(t){
  if(!obj(t)||Object.keys(t).length!==4||t.doc!==doc||t.app!=='cal'||typeof t.key!=='string'||
   bytes(t.key)>1024||/[\x00-\x1f\x7f]/.test(t.key)||
   !(whole.includes(t.path)&&t.key===''||t.path==='cycles'&&t.key.startsWith('sk_')&&t.key.length>3))throw Error('Unreviewed Calendar target.');
  return t;
 }
 function pgBytes(value){
  canonical(value,20);
  function string(s){
   for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);if(c===0)throw Error('NUL is not supported.');
    if(c>=0xd800&&c<=0xdbff){const n=s.charCodeAt(++i);if(!(n>=0xdc00&&n<=0xdfff))throw Error('Invalid Unicode.');}
    else if(c>=0xdc00&&c<=0xdfff)throw Error('Invalid Unicode.');}
   return bytes(JSON.stringify(s));
  }
  function count(v){
   if(v===null)return 4;
   if(typeof v==='string')return string(v);
   if(typeof v==='boolean')return v?4:5;
   if(typeof v==='number'){
    const raw=JSON.stringify(v);if(!raw.includes('e'))return raw.length;
    const [m,e]=raw.split('e'),neg=m.startsWith('-'),[w,f='']=(neg?m.slice(1):m).split('.'),digits=w+f,p=w.length+Number(e);
    return (neg?1:0)+(p<=0?2-p+digits.length:p>=digits.length?p:digits.length+1);
   }
   if(Array.isArray(v))return 2+Math.max(0,v.length-1)*2+v.reduce((n,a)=>n+count(a),0);
   return 2+Math.max(0,Object.keys(v).length-1)*2+Object.entries(v).reduce((n,[k,a])=>n+string(k)+2+count(a),0);
  }
  return count(value);
 }
 function checkChange(t,c,wire=false){
  checkTarget(t);
  if(!obj(c)||!(c.op==='put'&&Object.keys(c).length===2&&Object.hasOwn(c,'value')||
      c.op==='remove'&&Object.keys(c).length===1&&t.path==='cycles'))throw Error('Unreviewed Calendar operation.');
  if(c.op==='put'){
   const v=c.value;
   if(t.path==='cycles'&&(!obj(v)||typeof v.id!=='string'||t.key!=='sk_'+v.id||v.kind!=='digital'))throw Error('Calendar can only write its own digital cycle.');
   if(['show','wm'].includes(t.path)&&typeof v!=='boolean'||t.path==='away'&&!Array.isArray(v)||
    ['done','overrides','block'].includes(t.path)&&!obj(v))throw Error('Invalid Calendar value.');
  }
  if(wire&&(pgBytes(c)>32768||pgBytes(t)>4096))throw Error('Calendar draft exceeds the JSONB input limit. Original draft retained.');
  return c;
 }
 function checkSnapshot(s,owner,t){
  checkTarget(t);
  if(!obj(s)||s.protocol!==protocol||s.owner!==owner||!same(s.target,t))throw Error('Calendar snapshot identity was not confirmed.');
  if(s.record===null&&s.revision===null)return s;
  const v=s.record;
  if(!hash(s.revision)||!obj(v)||v.user_id!==owner||v.doc!==doc||v.path!==t.path||v.item_key!==t.key||v.owner_app!=='cal'||
    !Number.isSafeInteger(v.seq)||v.seq<0||!Object.hasOwn(v,'value')||!(v.deleted_at===null||typeof v.deleted_at==='string'))
   throw Error('Calendar snapshot version was not confirmed.');
  return s;
 }
 function checkRejection(r,owner,p,base){
  // Candidates 29/35: a terminal response is exact; an ordinary SQLSTATE,
  // local estimate or incomplete receipt cannot close a possibly sent intent.
  if(!exact(r,['protocol','owner','target','request_id','expected_revision','change','status','replayed','rejection_code','rejected_revision','current'])||
   !rejectionCodes.includes(r.rejection_code)||r.rejected_revision!==p.expectedRevision||
   !exact(r.current,['protocol','owner','target','revision','record'])||
   // Candidate 35 does not impose cross-app capacity on digital cycles.
   r.rejection_code==='collection_capacity'&&(!whole.includes(p.target.path)||p.target.key!==''||p.change.op!=='put'))
   throw Error('Calendar rejection evidence was not confirmed.');
  checkSnapshot(r.current,owner,p.target);
  const row=r.current.record;
  if(row!==null&&(!exact(row,['user_id','doc','path','item_key','owner_app','value','seq','updated_by','deleted_at','updated_at'])||
    !(row.updated_by===null||typeof row.updated_by==='string')||!timestamp(row.updated_at)||
    !(row.deleted_at===null||timestamp(row.deleted_at))))
   throw Error('Calendar rejection current row was not confirmed.');
  if(!base||!r.replayed&&r.current.revision!==p.expectedRevision||
   r.current.revision===p.expectedRevision&&!same(r.current,base))
   throw Error('Calendar rejection original revision was not confirmed.');
  return r;
 }
 function checkResult(r,owner,p,base){
  if(!obj(r)||r.protocol!==protocol||r.owner!==owner||r.request_id!==p.requestId||!same(r.target,p.target)||
   r.expected_revision!==p.expectedRevision||!same(r.change,p.change)||typeof r.replayed!=='boolean')throw Error('Calendar save identity was not confirmed.');
  checkSnapshot(r.current,owner,p.target);
  if(r.status==='rejected')return checkRejection(r,owner,p,base);
  if(Object.hasOwn(r,'rejection_code')||Object.hasOwn(r,'rejected_revision'))throw Error('Calendar save outcome was not confirmed.');
  if(r.status==='conflict'){
   if(r.replayed||r.current.revision===p.expectedRevision||Object.hasOwn(r,'applied_revision')||Object.hasOwn(r,'applied_items'))throw Error('Calendar conflict was not confirmed.');
  }else if(r.status==='saved'){
   if(!hash(r.applied_revision)||!Array.isArray(r.applied_items)||r.applied_items.length||r.applied_revision===p.expectedRevision)throw Error('Calendar receipt was not confirmed.');
   if(!r.replayed&&(r.applied_revision!==r.current.revision||!r.current.record||r.current.record.updated_by!=='cal'||
     (p.change.op==='put'?(r.current.record.deleted_at!==null||!same(r.current.record.value,p.change.value)):r.current.record.deleted_at===null||!base?.record||!same(r.current.record.value,base.record.value))))
    throw Error('Calendar mutation was not confirmed.');
  }else throw Error('Calendar save outcome was not confirmed.');
  return r;
 }
 function changes(before,after){
  const out=[];
  for(const path of whole)if(!same(before[path],after[path]))out.push({target:target(path),change:{op:'put',value:clone(after[path])}});
  function digital(v){
   const m=new Map();
   for(const c of v.cycles||[])if(c.kind==='digital'){
    const t=checkTarget(target('cycles','sk_'+c.id));if(typeof c.id!=='string'||m.has(t.key))throw Error('Duplicate or invalid digital cycle. Local draft retained.');
    m.set(t.key,c);
   }
   return m;
  }
  const old=digital(before),next=digital(after);
  for(const [key,c] of next)if(!old.has(key)||!same(old.get(key),c))out.push({target:target('cycles',key),change:{op:'put',value:clone(c)}});
  for(const key of old.keys())if(!next.has(key))out.push({target:target('cycles',key),change:{op:'remove'}});
  return out;
 }
 function createAccounts({getOwner}){
  let current=null;
  return {bind(owner){if(owner!==null&&!uuid(owner))throw Error('Verified Calendar owner required.');if(owner===current?.owner||owner===null&&current===null)return current;
    current?.stop();if(owner===null){current=null;return null;}
    const abort=new AbortController();const s={owner,signal:abort.signal,stop(){abort.abort();},assert(){
     if(abort.signal.aborted||getOwner()!==owner)throw Error('Calendar account changed. Original work was retained.');
    }};current=s;return s;
   },scope(){if(!current)throw Error('Sign in to the original Calendar account.');current.assert();return current;}};
 }
 // SDK builders are lazy: explicitly pin the captured owner's JWT immediately before dispatch.
 function accountClient(sb,scope){
  async function request(builder){
   scope.assert();const {data,error}=await sb.auth.getSession();scope.assert();const s=data?.session;
   if(error||!s||s.user?.id!==scope.owner||s.user?.is_anonymous||typeof s.access_token!=='string'||!s.access_token)
    throw Error('Original verified Calendar session required.');
   if(typeof builder.setHeader!=='function'||typeof builder.abortSignal!=='function')throw Error('Account-bound request transport unavailable.');
   const result=await builder.setHeader('Authorization','Bearer '+s.access_token).abortSignal(scope.signal);scope.assert();return result;
  }
  return {rpc:(name,args)=>{scope.assert();return request(sb.rpc(name,args));}};
 }
 const SOFT=1200000,HARD=1500000,MAX=240;
 function createWriter({scope,client,storage,locks,newId=()=>crypto.randomUUID()}){
  const owner=scope.owner,key='cal-n5b-v1:'+owner,reviewProofs=new WeakMap(),resultProofs=new WeakMap(),localProofs=new WeakMap();
  const init=()=>({version:1,owner,view:null,reviews:[],drafts:[],history:[],localDrafts:[],localHistory:[]});
  function draft(d){
   if(!obj(d)||!uuid(d.id)||d.owner!==owner)throw Error('Saved Calendar draft requires review.');
   checkChange(d.target,d.change);if(d.base!==null)checkSnapshot(d.base,owner,d.target);
   const p=d.intent;if(p!==null){
    if(!obj(p)||!uuid(p.requestId)||p.owner!==owner||!same(p.target,d.target)||!same(p.change,d.change)||
     !(p.expectedRevision===null||hash(p.expectedRevision))||d.base===null||p.expectedRevision!==d.base.revision)
     throw Error('Saved Calendar request requires review.');
   }
  }
  // Only Calendar's editable local garbage fallback has a local resolution
  // contract. Preserve it independently of server drafts/revisions.
  function localDraft(d){
   if(!obj(d)||Object.keys(d).length!==5||d.owner!==owner||!uuid(d.id)||d.path!=='garbage'||
    !Array.isArray(d.before)||!Array.isArray(d.after)||same(d.before,d.after))
    throw Error('Saved Calendar fallback draft requires review.');
   canonical(d);
  }
  function parse(raw){
   if(raw===null)return init();
   if(bytes(raw)>HARD)throw Error('Saved Calendar history exceeds the recovery limit; original bytes retained.');
   const s=JSON.parse(raw);
   if(!obj(s)||s.version!==1||s.owner!==owner||!(s.view===null||obj(s.view))||
    !Array.isArray(s.reviews)||!Array.isArray(s.drafts)||!Array.isArray(s.history)||s.drafts.length+s.history.length>MAX)
    throw Error('Saved Calendar history requires review.');
   // Existing v1 slots have neither field. Do not silently normalize a
   // partially present or malformed journal; retain those original bytes.
   if(!Object.hasOwn(s,'localDrafts')&&!Object.hasOwn(s,'localHistory')){
    s.localDrafts=[];s.localHistory=[];
   }
   if(!Array.isArray(s.localDrafts)||!Array.isArray(s.localHistory)||
    s.drafts.length+s.history.length+s.localDrafts.length+s.localHistory.length>MAX)
    throw Error('Saved Calendar fallback history requires review.');
   const seen=new Set(),pending=new Set(),reviews=new Set(),requests=new Set();
   for(const x of s.reviews){checkSnapshot(x,owner,x.target);const k=canonical(x.target);if(reviews.has(k))throw Error('Duplicate Calendar review.');reviews.add(k);}
   for(const d of [...s.drafts,...s.history.map(h=>{
    if(!obj(h)||!['saved','kept-current','rebased','local-only','rejected-local-only','rejected-corrected'].includes(h.resolution))throw Error('Invalid Calendar history.');
    return h.draft;
   })]){
    draft(d);if(seen.has(d.id))throw Error('Duplicate Calendar draft.');seen.add(d.id);
    if(d.intent){if(requests.has(d.intent.requestId))throw Error('Duplicate Calendar request.');requests.add(d.intent.requestId);}
   }
   const allDrafts=[...s.drafts,...s.history.map(h=>h.draft)];
   for(const h of s.history){
    if(h.resolution==='rejected-local-only'||h.resolution==='rejected-corrected'){
     const corrected=h.resolution==='rejected-corrected';
     if(!exact(h,corrected?['draft','resolution','rejection','correctedDraftId']:['draft','resolution','rejection'])||
       !h.draft.intent||h.rejection?.status!=='rejected')
      throw Error('Saved Calendar rejection history requires review.');
     checkResult(h.rejection,owner,h.draft.intent,h.draft.base);
     if(corrected){
      const n=allDrafts.find(x=>x.id===h.correctedDraftId);
      if(!n||n.id===h.draft.id||!same(n.target,h.draft.target)||same(n.change,h.draft.change))
       throw Error('Saved Calendar corrected draft reference requires review.');
     }
    }else if(Object.hasOwn(h,'rejection')||Object.hasOwn(h,'correctedDraftId'))throw Error('Saved Calendar rejection history requires review.');
   }
   for(const d of [...s.localDrafts,...s.localHistory.map(h=>{
    if(!obj(h)||Object.keys(h).length!==3||!['applied','kept-current'].includes(h.resolution)||
      !Array.isArray(h.previous))throw Error('Saved Calendar fallback history requires review.');
    return h.draft;
   })]){
    localDraft(d);if(seen.has(d.id))throw Error('Duplicate Calendar draft.');seen.add(d.id);
   }
   if(s.localDrafts.length&&(s.view===null||!Array.isArray(s.view.garbage)))
    throw Error('Saved Calendar fallback has no current local view.');
   for(const d of s.drafts)if(d.intent){const k=canonical(d.target);if(pending.has(k))throw Error('Multiple pending requests for one Calendar target.');pending.add(k);}
   return s;
  }
  function raw(){scope.assert();return storage.getItem(key);}
  function state(){return parse(raw());}
  function save(s,previous,terminal=false){
   scope.assert();const encoded=canonical(s);parse(encoded);
   if(bytes(encoded)>(terminal?HARD:SOFT))throw Error('Calendar draft storage is full. Original work retained.');
   if(raw()!==previous)throw Error('Calendar recovery changed in another tab. Original work retained.');
   storage.setItem(key,encoded);
   if(raw()!==encoded)throw Error('Calendar recovery was not durably stored.');
  }
  function locked(work){scope.assert();if(!locks?.request)throw Error('Calendar saves paused: Web Locks are required. Original work retained.');
   return locks.request(key,{signal:scope.signal},async()=>{scope.assert();return work();});}
  function find(s,id){const d=s.drafts.find(x=>x.id===id);if(!d)throw Error('Calendar draft changed or is already archived.');return d;}
  function make(t,c,b){checkChange(t,c);if(b!==null)checkSnapshot(b,owner,t);const id=newId();if(!uuid(id))throw Error('Stable Calendar draft ID required.');
   return {id,owner,target:clone(t),change:clone(c),base:b===null?null:clone(b),intent:null};}
  function findLocal(s,id){
   const d=s.localDrafts.find(x=>x.id===id);
   if(!d)throw Error('Calendar fallback draft changed or is already archived.');
   return d;
  }
  // Reconstruct what the shared draft list plus the editable fallback
  // actually represents. Unknown local fields or reorder-only changes must
  // fail closed rather than be acknowledged and lost from the caller queue.
  function staleFallback(before,after,edits){
   const represented=clone(before);
   for(const e of edits){
    if(e.target.path!=='cycles')represented[e.target.path]=clone(e.change.value);
    else{
     const i=represented.cycles.findIndex(c=>c.kind==='digital'&&'sk_'+c.id===e.target.key);
     if(e.change.op==='remove'){if(i>=0)represented.cycles.splice(i,1);}
     else if(i>=0)represented.cycles[i]=clone(e.change.value);
     else represented.cycles.push(clone(e.change.value));
    }
   }
   if(!Array.isArray(before.garbage)||!Array.isArray(after.garbage))
    throw Error('Calendar fallback requires review. Original edit retained.');
   represented.garbage=clone(after.garbage);
   if(!same(represented,after))throw Error('Stale Calendar edit includes unreviewed local changes. Original edit retained.');
   return !same(before.garbage,after.garbage);
  }
  function remembered(s,t,prior){checkSnapshot(s,owner,t);const out=clone(s);reviewProofs.set(out,{encoded:canonical(out),raw:prior});return out;}
  function reviewed(s,t,requiredRaw){
   scope.assert();const proof=reviewProofs.get(s);
   if(!proof||proof.encoded!==canonical(s))throw Error('Review the exact Calendar server value first.');
   if(requiredRaw!==undefined&&proof.raw!==requiredRaw)throw Error('Review the current Calendar server value again after resolving the rejection or newer local work.');
   checkSnapshot(s,owner,t);
  }
  function rejectionHistory(s,t){return s.history.some(h=>['rejected-local-only','rejected-corrected'].includes(h.resolution)&&same(h.draft.target,t));}
  function prepareIntent(s,d,b){
   if(d.intent||s.drafts.some(x=>x.id!==d.id&&x.intent&&same(x.target,d.target)))throw Error('Resolve the original pending request for this target first.');
   checkSnapshot(b,owner,d.target);checkChange(d.target,d.change,true);
   if(d.change.op==='remove'&&(!b.record||b.record.deleted_at!==null))throw Error('Review an existing live cycle before removal.');
   const requestId=newId();if(!uuid(requestId)||s.drafts.some(x=>x.intent?.requestId===requestId)||s.history.some(x=>x.draft.intent?.requestId===requestId))throw Error('New stable Calendar request ID required.');
   d.base=clone(b);d.intent={owner,target:clone(d.target),requestId,expectedRevision:b.revision,change:clone(d.change)};
  }
  function archive(s,d,resolution,result){
   s.drafts=s.drafts.filter(x=>x.id!==d.id);
   const entry={draft:clone(d),resolution};
   if(result)entry.proof={currentRevision:result.current.revision,appliedRevision:result.applied_revision??null,replayed:result.replayed};
   s.history.push(entry);
  }
  function displayedMatches(view,t,r){
   if(!view)return false;
   if(t.path==='cycles'){
    const c=(view.cycles||[]).find(x=>x.kind==='digital'&&'sk_'+x.id===t.key);
    return r&&r.deleted_at===null?!!c&&same(c,r.value):!c;
   }
   return !!r&&r.deleted_at===null&&same(view[t.path],r.value);
  }
  function expectedReviewedView(before,snapshot){
   const t=snapshot.target,r=snapshot.record,after=clone(before);
   if(t.path==='cycles'){
    after.cycles=after.cycles.filter(c=>c.kind!=='digital'||'sk_'+c.id!==t.key);
    if(r&&r.deleted_at===null)after.cycles.push(clone(r.value));
   }else if(r&&r.deleted_at===null)after[t.path]=clone(r.value);
   return after;
  }
  async function rpc(name,args){scope.assert();const r=await client.rpc(name,args);scope.assert();if(r?.error)throw Object.assign(Error('Calendar request not confirmed. Original draft retained.'),{code:r.error.code});return r?.data;}
  return {
   owner,scope,storageKey:key,state:()=>clone(state()),
   async capture(before,after,reviews){
    const previousView=clone(before),nextView=clone(after),bases=clone(reviews),edits=changes(previousView,nextView);
    return locked(async()=>{
     const previous=raw(),s=parse(previous);
     const sameView=s.view===null?s.reviews.length===0&&bases.length===0:same(s.view,previousView)&&same(s.reviews,bases);
     let localDrafts=0;
     if(!sameView&&staleFallback(previousView,nextView,edits)){
      const d={id:newId(),owner,path:'garbage',before:clone(previousView.garbage),after:clone(nextView.garbage)};
      localDraft(d);s.localDrafts.push(d);localDrafts=1;
     }
     for(const e of edits){const b=bases.find(x=>same(x.target,e.target))||null;s.drafts.push(make(e.target,e.change,b));}
     if(sameView)s.view=nextView; // Never replace another tab's newer view or reviewed versions.
     save(s,previous);return {viewSaved:sameView,drafts:edits.length,localDrafts};
    });
   },
   // Local review is separate from RPC snapshot proof. Bind it to the
   // exact journal bytes so even a concurrent edit on another target
   // invalidates a previously displayed decision.
   reviewLocal(id){
    const previous=raw(),s=parse(previous),d=findLocal(s,id);
    const review=clone({owner,draft:d,current:s.view.garbage});
    localProofs.set(review,{raw:previous,encoded:canonical(review)});
    return review;
   },
   async resolveLocal(review,action){
    return locked(async()=>{
     const previous=raw(),proof=localProofs.get(review),s=parse(previous);
     if(!proof||proof.raw!==previous||proof.encoded!==canonical(review)||review.owner!==owner)
      throw Error('Review the latest saved Calendar fallback before deciding.');
     const d=findLocal(s,review.draft.id);
     if(!same(d,review.draft)||!same(s.view.garbage,review.current)||!['apply','keep'].includes(action))
      throw Error('Calendar fallback decision was not confirmed.');
     // Keep both competing values in retained history. Only the local
     // fallback field can change; no server draft, review or request ID.
     s.localHistory.push({draft:clone(d),resolution:action==='apply'?'applied':'kept-current',previous:clone(s.view.garbage)});
     s.localDrafts=s.localDrafts.filter(x=>x.id!==d.id);
     if(action==='apply')s.view.garbage=clone(d.after);
     save(s,previous,true);return clone(s);

    });
   },
   async read(t){checkTarget(t);const prior=raw();return remembered(await rpc('ga_calendar_shared_read',{p_target:clone(t)}),t,prior);},
   async list(){
    const results=[];for(const path of whole)results.push(await this.read(target(path)));
    const prior=raw(),r=await rpc('ga_calendar_shared_list',{p_app:'cal',p_path:'cycles'});
    if(!obj(r)||r.protocol!==protocol||r.owner!==owner||r.app!=='cal'||r.path!=='cycles'||!Array.isArray(r.records))throw Error('Calendar inventory was not confirmed.');
    const seen=new Set();
    for(const v of r.records){if(v?.target?.path!=='cycles'||seen.has(v?.target?.key)||v.record===null)throw Error('Invalid Calendar inventory.');seen.add(v.target.key);results.push(remembered(v,v.target,prior));}
    return results;
   },
   applyReview(snapshot,before,after,reviews){
    reviewed(snapshot,snapshot.target);const t=clone(snapshot.target),b=clone(before),a=clone(after),rs=clone(reviews);
    return locked(async()=>{
     reviewed(snapshot,t);const previous=raw(),s=parse(previous);
     if(s.drafts.some(d=>same(d.target,t)))throw Error('Resolve drafts for this target before replacing the displayed value.');
     if(s.view!==null&&(!same(s.view,b)||!same(s.reviews,rs))||s.view===null&&rs.length)throw Error('Calendar view changed in another tab. Review again.');
     if(!same(a,expectedReviewedView(b,snapshot)))throw Error('Displayed Calendar view does not match the reviewed server value.');
     s.view=a;s.reviews=s.reviews.filter(x=>!same(x.target,t)).concat([clone(snapshot)]);save(s,previous);return clone(s.reviews);
    });
   },
   prepare(id,explicitReview){
    return locked(async()=>{
     const previous=raw(),s=parse(previous),d=find(s,id);
     const fresh=rejectionHistory(s,d.target);
     if(fresh&&explicitReview===undefined)throw Error('Review the current Calendar server value after the rejection before preparing this draft.');
     let b=d.base;if(explicitReview!==undefined){reviewed(explicitReview,d.target,fresh?previous:undefined);b=explicitReview;}
     if(b===null)throw Error('Review the server value before preparing this unreviewed draft.');
     prepareIntent(s,d,b);save(s,previous);return clone(d);
    });
   },
   async run(id){
    return locked(async()=>{
     const previous=raw(),s=parse(previous),d=find(s,id);
     if(!d.intent)throw Error('Prepare the original Calendar request first.');
     const p=clone(d.intent),r=await rpc('ga_calendar_shared_write',{p_target:p.target,p_expected_revision:p.expectedRevision,p_change:p.change,p_request_id:p.requestId});
     scope.assert();if(raw()!==previous)throw Error('Calendar recovery changed while saving. Retry the original request.');
     const result=clone(checkResult(r,owner,p,d.base));resultProofs.set(result,{id,raw:previous,encoded:canonical(result)});return result;
    });
   },
   resolve(id,result,action,correctedId){
    return locked(async()=>{
     const previous=raw(),proof=resultProofs.get(result),s=parse(previous),d=find(s,id);
     if(!proof||proof.id!==id||proof.raw!==previous||proof.encoded!==canonical(result)||!d.intent)throw Error('Original displayed Calendar result required; retry the saved request.');
     checkResult(result,owner,d.intent,d.base);
     if(result.status==='rejected'){
      if(!['keep-rejected','correct-rejected'].includes(action))throw Error('Review the definitive Calendar rejection before closing.');
      let corrected=null;
      if(action==='correct-rejected'){
       corrected=find(s,correctedId);
       if(corrected.id===d.id||corrected.intent||!same(corrected.target,d.target)||same(corrected.change,d.change))
        throw Error('Select a different, unprepared corrected Calendar draft for this target.');
       checkChange(corrected.target,corrected.change,true);
      }else if(correctedId!==undefined)throw Error('Unreviewed Calendar correction choice.');
      // Preserve the entire exact server proof, not just a revision summary.
      // A correction already captured by the normal editor remains untouched.
      // No rejection result advances reviewed bases or changes the local view.
      s.drafts=s.drafts.filter(x=>x.id!==d.id);
      s.history.push({draft:clone(d),resolution:corrected?'rejected-corrected':'rejected-local-only',rejection:clone(result),
       ...(corrected?{correctedDraftId:corrected.id}:{})});
      save(s,previous,true);return clone(s);
     }
     if(correctedId!==undefined)throw Error('Unreviewed Calendar correction choice.');
     if(result.status==='saved'&&action==='confirm'){archive(s,d,'saved',result);}
     else if(result.status==='conflict'&&action==='keep'){archive(s,d,'kept-current',result);}
     else if(result.status==='conflict'&&action==='reapply'){
      archive(s,d,'rebased',result);const n=make(d.target,d.change,result.current);s.drafts.push(n);prepareIntent(s,n,result.current);
     }else throw Error('Unconfirmed Calendar operation cannot be discarded or rebased.');
     if(action!=='reapply'&&!s.drafts.some(x=>same(x.target,d.target))&&displayedMatches(s.view,d.target,result.current.record))
      s.reviews=s.reviews.filter(x=>!same(x.target,d.target)).concat([clone(result.current)]);
     save(s,previous,action!=='reapply');return clone(s);
    });
   },
   localOnly(id){return locked(async()=>{const previous=raw(),s=parse(previous),d=find(s,id);
     if(d.intent)throw Error('Pending Calendar request must be resolved with an exact server result.');
     archive(s,d,'local-only');save(s,previous,true);return clone(s);
    });}
  };
 }
 const api={protocol,whole,uuid,target,clone,same,canonical,pgBytes,checkTarget,checkSnapshot,checkResult,changes,createAccounts,accountClient,createWriter};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.CalN5B=api;
})(typeof globalThis!=='undefined'?globalThis:this);
