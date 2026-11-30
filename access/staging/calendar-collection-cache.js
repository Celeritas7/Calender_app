/* N5R-C: candidate 28 read-only collection cache. Never a publication source. */
(function(root){
 'use strict';
 const C=typeof module==='object'&&module.exports?require('./calendar-writer.js'):root.CalN5B;
 const paths=['cycles','garbage'],protocol='calendar.shared.collection.v1',doc='calapp_sukkiri';
 // Candidate 35 keeps the existing limits; a canonical UTF-8 slot cap
 // is not a guarantee of browser-origin quota or physical-device storage.
 const MAX_ROWS=1024,LIMIT=2400000;
 const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x),hash=x=>typeof x==='string'&&/^[0-9a-f]{32}$/.test(x);
 const bytes=x=>new TextEncoder().encode(x).length,own=(x,k)=>Object.hasOwn(x,k);
 const exact=(x,keys)=>obj(x)&&Object.keys(x).length===keys.length&&keys.every(k=>own(x,k));
 const safeId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(x);
 const color=x=>x==null||typeof x==='string'&&/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(x);
 const icons=['flame','recycle','bottle','can','paper','trash','leaf','box','battery','glass'];
 const stamp=x=>typeof x==='string'&&Number.isFinite(Date.parse(x));
 const date=x=>{
  if(x==='')return true;
  if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x)||x.startsWith('0000-'))return false;
  const n=new Date(x+'T00:00:00Z');return Number.isFinite(n.getTime())&&n.toISOString().slice(0,10)===x;
 };
 function cycle(v,k){
  return obj(v)&&v.kind==='home'&&safeId(v.id)&&(k==='sk_'+v.id||v.id.startsWith('sk_')&&k===v.id)&&
   typeof v.name==='string'&&Number.isSafeInteger(v.every)&&v.every>0&&v.every<=36500&&date(v.anchor)&&
   color(v.color)&&(!own(v,'wk')||typeof v.wk==='boolean');
 }
 function garbage(v){
  return obj(v)&&safeId(v.id)&&typeof v.label==='string'&&(!own(v,'short')||typeof v.short==='string')&&
   (v.icon==null||v.icon===''||icons.includes(v.icon))&&color(v.color)&&
   Array.isArray(v.days)&&v.days.every(n=>Number.isInteger(n)&&n>=0&&n<=6)&&
   Array.isArray(v.weeks)&&v.weeks.every(n=>Number.isInteger(n)&&n>=1&&n<=5);
 }
 function byteOrder(a,b){
  const enc=new TextEncoder(),x=enc.encode(a),y=enc.encode(b);
  for(let i=0;i<Math.min(x.length,y.length);i++)if(x[i]!==y[i])return x[i]-y[i];
  return x.length-y.length;
 }
 function check(v,owner,path){
  if(!paths.includes(path)||!exact(v,['protocol','owner','consumer','source_app','doc','path','status','revision','max_seq','records'])||
    v.protocol!==protocol||v.owner!==owner||v.consumer!=='cal'||v.source_app!=='sukkiri'||v.doc!==doc||v.path!==path||
    !Array.isArray(v.records))
   throw Error('Sukkiri collection identity or shape was not confirmed.');
  if(v.records.length>MAX_ROWS)throw Error('Sukkiri collection exceeds the retained-row capacity (1024).');
  if(v.records.length===0){
   if(v.status!=='absent'||v.revision!==null||v.max_seq!==null)throw Error('Sukkiri absence evidence was not confirmed.');
   return v;
  }
  if(!hash(v.revision)||!Number.isSafeInteger(v.max_seq)||v.max_seq<0)
   throw Error('Sukkiri collection revision was not confirmed.');
  let prev=null,max=0,nBad=0,nLive=0,nScalar=0,nItems=0;
  for(const s of v.records){
   const t=s?.target,row=s?.record,k=t?.key;
   if(!exact(s,['protocol','owner','target','revision','record'])||s.protocol!=='calendar.shared.v1'||s.owner!==owner||!hash(s.revision)||
    !exact(t,['doc','app','path','key'])||t.doc!==doc||t.app!=='sukkiri'||t.path!==path||typeof k!=='string'||
    !exact(row,['user_id','doc','path','item_key','owner_app','value','seq','updated_by','deleted_at','updated_at'])||
    row.user_id!==owner||row.doc!==doc||row.path!==path||row.item_key!==k||row.owner_app!=='sukkiri'||
    !Number.isSafeInteger(row.seq)||row.seq<0||!(row.updated_by===null||typeof row.updated_by==='string')||
    !(row.deleted_at===null||stamp(row.deleted_at))||!stamp(row.updated_at)||prev!==null&&byteOrder(prev,k)>=0)
    throw Error('Sukkiri collection row identity or ordering was not confirmed.');
   prev=k;max=Math.max(max,row.seq);
   if(bytes(k)>1024||/[\x00-\x1f\x7f-\x9f]/.test(k)||path==='cycles'&&(!k.startsWith('sk_')||k.length<=3))nBad++;
   if(k!=='')nItems++;
   if(row.deleted_at===null){nLive++;if(k==='')nScalar++;}
  }
  // Candidate 28 classifies structure, not semantic renderability.
  const expected=nBad?'unreviewed':nScalar&&nItems?'mixed':!nLive?'deleted':nScalar?'scalar':'items';
  if(v.max_seq!==max||v.status!==expected)throw Error('Sukkiri collection status or sequence was not confirmed.');
  return v;
 }
 function project(v){
  if(!v||v.status==='absent')return null;
  if(v.status==='mixed'||v.status==='unreviewed')throw Error('Sukkiri collection needs legacy reconciliation.');
  if(v.status==='deleted')return v.path==='cycles'?[]:null;
  const live=v.records.filter(s=>s.record.deleted_at===null);
  if(v.path==='cycles'){
   if(v.status!=='items'||!live.every(s=>cycle(s.record.value,s.target.key)))throw Error('Sukkiri home cycle is not safe to render.');
   const items=live.map(s=>s.record.value);
   if(new Set(items.map(x=>x.id)).size!==items.length)throw Error('Duplicate Sukkiri home cycle identity needs review.');
   return C.clone(items);
  }
  let rules;
  if(v.status==='scalar'){
   rules=live[0].record.value;
   // Historical null is a live scalar, not absence or deletion.
   if(rules===null)rules=[];
  }else{
   if(!live.every(s=>s.record.value?.id===s.target.key))throw Error('Sukkiri garbage item key needs review.');
   rules=live.map(s=>s.record.value);
  }
  if(!Array.isArray(rules)||!rules.every(garbage)||new Set(rules.map(x=>x.id)).size!==rules.length)
   throw Error('Sukkiri garbage rules are not safe to render.');
  return rules.some(x=>x.days.length)?C.clone(rules):null;
 }
 function advance(old,next){
  if(!old)return;
  if(next.status==='absent')throw Error('Sukkiri collection absence is not deletion evidence.');
  if(next.max_seq<old.max_seq||next.max_seq===old.max_seq&&!C.same(old,next)||
     next.revision===old.revision&&!C.same(old,next))
   throw Error('Older or inconsistent Sukkiri collection retained for review.');
  const retained=new Map(next.records.map(s=>[s.target.key,s]));
  for(const before of old.records){
   const after=retained.get(before.target.key);
   if(!after)throw Error('Missing retained Sukkiri key requires reconciliation.');
   if(after.record.seq<before.record.seq||
    after.record.seq===before.record.seq&&!C.same(after,before)||
    after.revision===before.revision&&!C.same(after,before))
    throw Error('Older or inconsistent Sukkiri row retained for review.');
  }
  const known=new Set(old.records.map(s=>s.target.key));
  if(next.records.some(s=>!known.has(s.target.key)&&s.record.seq<=old.max_seq))
   throw Error('Unreviewed older Sukkiri row appeared.');
 }
 function create({scope,client,storage,locks}){
  const owner=scope.owner,last={cycles:null,garbage:null},notes={cycles:'cached',garbage:'cached'};
  const key=path=>'cal-n5r-c-v1:'+owner+':'+path;
  function load(path){
   scope.assert();const raw=storage.getItem(key(path));
   if(raw===null){
    if(last[path])throw Error('Saved Sukkiri collection disappeared; last confirmed value retained.');
    return null;
   }
   if(bytes(raw)>LIMIT)throw Error('Saved Sukkiri collection exceeds the local cache limit.');
   const slot=JSON.parse(raw);
   if(!exact(slot,['version','owner','path','collection'])||slot.version!==1||slot.owner!==owner||slot.path!==path)
    throw Error('Saved Sukkiri collection belongs to an unreviewed cache.');
   const v=check(slot.collection,owner,path);
   if(v.status==='absent')throw Error('Saved absence is not a confirmed collection.');
   project(v);advance(last[path],v);last[path]=C.clone(v);return raw;
  }
  function current(){
   scope.assert();const out={cycles:null,garbage:null,details:{}};
   for(const path of paths){
    try{load(path);}catch(e){notes[path]='cache held: '+(e instanceof SyntaxError?'invalid saved JSON':e.message);}
    const v=last[path];out[path]=project(v);
    out.details[path]={status:v?.status??'unknown',revision:v?.revision??null,max_seq:v?.max_seq??null,note:notes[path]};
   }
   return out;
  }
  async function refresh(path){
   scope.assert();if(!paths.includes(path))throw Error('Unreviewed Sukkiri collection path.');
   try{
    const r=await client.rpc('ga_calendar_collection_read',{p_consumer:'cal',p_path:path});scope.assert();
    if(r?.error){
     if(r.error.code==='22023'&&r.error.message==='calendar collection exceeds review limit')
      throw Error('Sukkiri collection exceeds the reviewed server capacity; retained last confirmed value.');
     throw Error('Sukkiri collection unavailable; retained last confirmed value.');
    }
    // Bound the complete canonical slot before cloning/projecting a new
    // collection. Never replace the retained evidence with live rows only.
    const data=check(r?.data,owner,path);
    const encoded=C.canonical({version:1,owner,path,collection:data});
    if(bytes(encoded)>LIMIT)throw Error('Sukkiri collection exceeds the local cache limit.');
    const v=JSON.parse(encoded).collection;project(v);
    if(!locks?.request)throw Error('Sukkiri cache update paused: Web Locks required.');
    await locks.request(key(path),{signal:scope.signal},async()=>{
     scope.assert();const previous=load(path);
     if(v.status==='absent'){
      notes[path]=last[path]?'absent: retained last confirmed value':'absent: local fallback';return;
     }
     advance(last[path],v);
     if(last[path]&&C.same(last[path],v)){notes[path]='confirmed';return;}
     if(storage.getItem(key(path))!==previous)throw Error('Saved Sukkiri collection changed; review again.');
     // Web Storage replacement is atomic on quota refusal. No evictions
     // of other paths, owners, legacy data or the writer journal.
     try{storage.setItem(key(path),encoded);}catch(e){
      if(e?.name==='QuotaExceededError')throw Error('Sukkiri cache storage quota reached. Last confirmed value retained; saved work was not cleared.');
      throw e;
     }
     if(storage.getItem(key(path))!==encoded)throw Error('Sukkiri collection was not durably stored.');
     last[path]=v;notes[path]='confirmed';
    });
   }catch(e){
    scope.assert();notes[path]='held: '+(e instanceof SyntaxError?'invalid collection JSON':e.message||'read not confirmed');
   }
   scope.assert();return current();
  }
  return {key,current,refresh};
 }
 const api={paths,protocol,check,project,advance,create};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.CalN5RC=api;
})(typeof globalThis!=='undefined'?globalThis:this);
