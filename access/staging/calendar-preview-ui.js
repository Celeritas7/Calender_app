/* N5B copied-app wiring. All user edits remain local until explicit per-target review/send. */
(function(){
 'use strict';
 let stage=null;
 const unsavedByOwner=new Map(),guestKey='cal-n5b-guest-view-v1';
 const clone=CalN5B.clone,same=CalN5B.same;
 const isActive=s=>stage===s&&(!s.writer||!s.writer.scope.signal.aborted);
 function say(s,message){
  if(!isActive(s))return;
  s.message=message;const host=document.getElementById('n5b-status');if(host){host.hidden=s.owner==='guest'||!s.owner;host.textContent=message;}
  renderRecovery();
 }
 function closeOldViews(){
  document.getElementById('sk-ov')?.classList.add('hidden');
  if(typeof closeModal==='function'&&typeof modalKey!=='undefined'&&modalKey!==null)closeModal();
 }
 function resetDisplay(s){
  sk=clone(s.local);
  if(s.remote?.cycles)sk.cycles=sk.cycles.filter(c=>c.kind==='digital').concat(clone(s.remote.cycles));
  skGarbRemote=!!s.remote?.garbage;if(skGarbRemote)sk.garbage=clone(s.remote.garbage);
  skMigrate();s.display=clone(sk);skOccCache.from='';
 }
 function bind(owner){
  if(stage&&stage.owner===owner)return;
  closeOldViews();const writer=calHub.bind(owner);
  let stored=null,message=owner==='guest'?'Guest preview — only this device.':'Synthetic Calendar preview — no hosted writes.';
  try{
   if(writer)stored=writer.state();
   else if(owner==='guest'){const raw=localStorage.getItem(guestKey);if(raw!==null)stored={view:JSON.parse(raw),reviews:[]};}
  }catch(e){message='Saved local bytes need review. No shared writes are enabled for them.';}
  const unsaved=unsavedByOwner.get(owner)||[];if(owner)unsavedByOwner.set(owner,unsaved);
  stage={owner,writer,local:stored?.view?clone(stored.view):skDefaults(),reviews:stored?.reviews||[],remote:null,display:null,
    unsaved,draining:false,inventory:[],draftReads:new Map(),results:new Map(),message};
  resetDisplay(stage);say(stage,message);
 }
 async function pull(){
  const s=stage;if(!s?.writer)return;
  try{const remote=await calHub.pullSukkiri();if(isActive(s)&&remote)applyRemote(remote);}
  catch(e){if(isActive(s))say(s,'Sukkiri rules unavailable or ambiguous; the local fallback was retained.');}
 }
 function applyRemote(remote){
  const s=stage;if(!s||!isActive(s)||!s.writer||!remote)return;
  s.remote=clone(remote);resetDisplay(s);
 }
 function applyLocalChanges(s){
  // Only a changed visible Calendar value becomes a draft. Remote home/garbage overlays
  // and UI normalization do not become writes; local garbage stays local.
  const next=clone(s.local);
  for(const e of CalN5B.changes(s.display,sk)){
   const t=e.target;if(t.path!=='cycles')next[t.path]=clone(e.change.value);
   else{
    const i=next.cycles.findIndex(c=>c.kind==='digital'&&'sk_'+c.id===t.key);
    if(e.change.op==='remove'){if(i>=0)next.cycles.splice(i,1);}
    else if(i>=0)next.cycles[i]=clone(e.change.value);else next.cycles.push(clone(e.change.value));
   }
  }
  if(!skGarbRemote&&!same(s.display.garbage,sk.garbage))next.garbage=clone(sk.garbage);
  return next;
 }
 async function drain(s){
  if(s.draining||!isActive(s)||!s.writer)return;
  s.draining=true;
  try{
   while(s.unsaved.length&&isActive(s)){
    const item=s.unsaved[0];const result=await s.writer.capture(item.before,item.after,item.reviews);
    s.unsaved.shift();
    if(isActive(s))say(s,result.viewSaved?'Local Calendar changes retained; review drafts before sending.':'Another tab changed the saved view. Your separate drafts were retained; review before sending.');
   }
  }catch(e){if(isActive(s))say(s,'Draft not stored: '+e.message+' Keep this page open; retry or copy unsaved data.');}
  finally{s.draining=false;if(isActive(s))renderRecovery();}
 }
 async function save(){
  const s=stage;if(!s||!isActive(s))return;
  let next;
  try{next=applyLocalChanges(s);}catch(e){say(s,'Cannot prepare this change: '+e.message);return;}
  const before=clone(s.local);s.local=next;s.display=clone(sk);skOccCache.from='';
  if(typeof renderCal==='function')renderCal();
  if(s.owner==='guest'){
   try{localStorage.setItem(guestKey,JSON.stringify(next));say(s,'Guest changes saved on this device.');}
   catch(e){say(s,'Guest storage unavailable; keep this page open.');}
   return;
  }
  if(!s.writer)return;
  if(same(before,next))return;
  s.unsaved.push({before,after:clone(next),reviews:clone(s.reviews)});
  // Never perform a network write from an input event, remote refresh, or reconnect.
  await drain(s);
 }
 function safeScalar(path,v){
  if(path==='show'||path==='wm')return typeof v==='boolean';
  if(path==='away')return Array.isArray(v)&&v.every(x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x));
  if(!v||typeof v!=='object'||Array.isArray(v))return false;
  return Object.values(v).every(x=>path==='overrides'?['due','before','after','skip'].includes(x):typeof x==='boolean');
 }
 async function apply(s,snapshot){
  if(s.unsaved.length||s.draining)throw Error('Store or copy unsaved changes before applying a reviewed value.');
  const before=clone(s.local),next=clone(before),t=snapshot.target,r=snapshot.record;
  if(t.path==='cycles'){
   next.cycles=next.cycles.filter(c=>c.kind!=='digital'||'sk_'+c.id!==t.key);
   if(r&&r.deleted_at===null){
    if(!calHub.safeCycle(r.value,'digital')||'sk_'+r.value.id!==t.key)throw Error('This historical cycle cannot be shown safely in the current UI; keep it for review.');
    next.cycles.push(clone(r.value));
   }
  }else if(r&&r.deleted_at===null){
   if(!safeScalar(t.path,r.value))throw Error('This historical value needs review before showing in Calendar.');
   next[t.path]=clone(r.value);
  }
  // An explicitly reviewed absent scalar leaves the local default; it does not upload it.
  const reviews=await s.writer.applyReview(snapshot,before,next,s.reviews);
  if(!isActive(s))return;
  if(!same(s.local,before)){say(s,'A newer edit was retained; reload the saved view before using the review.');return;}
  s.local=next;s.reviews=reviews;resetDisplay(s);renderCal();
  if(!document.getElementById('sk-ov')?.classList.contains('hidden'))renderSukkiriSettings();
  say(s,'Reviewed server value applied locally. No write was sent.');
 }
 function el(tag,txt,cls){const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n;}
 function pre(value){return el('pre',JSON.stringify(value,null,2),'n5b-value');}
 function action(parent,label,kind,fn,id){
  const s=stage,b=el('button',label,'sk-b n5b-button');b.type='button';b.dataset.n5b=kind;if(id)b.dataset.draft=id;
  b.onclick=async()=>{if(!isActive(s)||b.disabled)return;b.disabled=true;
   try{await fn();if(isActive(s))renderRecovery();}
   catch(e){if(isActive(s))say(s,e.message||'Calendar operation unconfirmed. Original work retained.');}
   finally{b.disabled=false;}
  };
  parent.appendChild(b);return b;
 }
 function renderRecovery(){
  const s=stage,modal=document.querySelector('#sk-ov .sk-modal');
  if(!s||!modal)return;
  let panel=modal.querySelector('#n5b-recovery');
  if(!panel){panel=el('section',undefined,'msec n5b-panel');panel.id='n5b-recovery';modal.appendChild(panel);}
  panel.replaceChildren(el('h3','Calendar sync review'),el('p',s.message,'n5b-status'));
  if(!s.writer){panel.appendChild(el('p','Guest or signed-out preview. No shared requests are sent.'));return;}
  let state;
  try{state=s.writer.state();}catch(e){panel.appendChild(el('p',e.message));return;}
  if(localStorage.getItem('calapp_sukkiri')!==null||localStorage.getItem('akatsuki_seen_cal_v2')!==null)
   panel.appendChild(el('p','Older unscoped Calendar data exists. Original bytes are retained; it is not assigned to this account.'));
  if(s.unsaved.length){
   panel.appendChild(el('p','Unsaved local changes — do not reload until stored or copied.'));
   const text=el('textarea');text.readOnly=true;text.value=JSON.stringify(s.unsaved,null,2);text.setAttribute('aria-label','Copy unsaved Calendar data');panel.appendChild(text);
   action(panel,'Retry local storage','retry-storage',()=>drain(s));
  }
  action(panel,'Review server values','inventory',async()=>{const list=await s.writer.list();if(isActive(s)){s.inventory=list;say(s,'Review the exact values before using them.');}});
  for(const snapshot of s.inventory){
   const card=el('div',undefined,'n5b-item');card.appendChild(el('strong',snapshot.target.path+(snapshot.target.key?' / '+snapshot.target.key:'')),pre(snapshot));
   action(card,'Use reviewed value locally','apply-review',()=>apply(s,snapshot),snapshot.target.key||snapshot.target.path);panel.appendChild(card);
  }
  panel.appendChild(el('h4','Saved drafts ('+state.drafts.length+')'));
  for(const d of state.drafts){
   const card=el('div',undefined,'n5b-item');card.dataset.draftCard=d.id;
   card.appendChild(el('strong',d.target.path+(d.target.key?' / '+d.target.key:'')+(d.intent?' — original request pending':' — local draft')),pre(d.change));
   if(d.base!==null)card.appendChild(el('p','Captured revision: '+(d.base.revision||'reviewed absence')));
   const show=s.draftReads.get(d.id),result=s.results.get(d.id);
   if(!d.intent){
    if(d.base!==null)action(card,'Prepare captured revision','prepare',async()=>{await s.writer.prepare(d.id);say(s,'Original request stored. Send it explicitly.');},d.id);
    action(card,'Review current server value','review-draft',async()=>{const current=await s.writer.read(d.target);if(isActive(s)){s.draftReads.set(d.id,current);say(s,'Compare the server value and your draft.');}},d.id);
    if(show){card.appendChild(pre(show));action(card,'Prepare draft using this reviewed value','prepare-reviewed',async()=>{
      if(!confirm('Prepare this local draft against the displayed server revision?'))return;
      await s.writer.prepare(d.id,show);say(s,'Reviewed request stored; send explicitly.');
     },d.id);}
    action(card,'Keep draft local only','local-only',async()=>{await s.writer.localOnly(d.id);say(s,'Original draft kept in local history. No write sent.');},d.id);
   }else{
    action(card,'Send / retry original request','send',async()=>{const r=await s.writer.run(d.id);if(isActive(s)){s.results.set(d.id,r);say(s,r.status==='conflict'?'Server changed; review the displayed current value.':'Server receipt confirmed. Review current value before closing.');}},d.id);
    if(result){
     card.appendChild(el('strong',result.status==='conflict'?'Conflict — current server value':'Saved receipt — current server value'),pre(result));
     const resolve=async choice=>{const updated=await s.writer.resolve(d.id,result,choice);if(!isActive(s))return;
      s.results.delete(d.id);if(updated.view!==null&&same(updated.view,s.local))s.reviews=updated.reviews;
      say(s,choice==='reapply'?'Original draft archived; new reviewed request stored. Send explicitly.':'Original draft retained in history. Review server values to update the Calendar view.');};
     if(result.status==='saved')action(card,'Confirm displayed result','confirm',()=>resolve('confirm'),d.id);
     else{
      action(card,'Keep server value (retain draft history)','keep',()=>resolve('keep'),d.id);
      action(card,'Reapply draft with new request','reapply',async()=>{if(confirm('Reapply this draft against the displayed current server revision?'))await resolve('reapply');},d.id);
     }
    }
   }
   panel.appendChild(card);
  }
  if(state.history.length){const history=el('details');history.appendChild(el('summary','Retained draft history ('+state.history.length+')'),pre(state.history));panel.appendChild(history);}
 }
 window.CalN5BUI={bind,pull,applyRemote,save,renderRecovery};
 window.addEventListener('storage',e=>{if(stage?.writer&&e.key===stage.writer.storageKey)renderRecovery();});
 window.addEventListener('beforeunload',e=>{if([...unsavedByOwner.values()].some(a=>a.length)){e.preventDefault();e.returnValue='';}});
})();
