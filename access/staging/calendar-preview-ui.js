/* N5B copied-app wiring. All user edits remain local until explicit per-target review/send. */
(function(){
 'use strict';
 let stage=null;
 const unsavedByOwner=new Map(),drainingQueues=new WeakSet(),guestKey='cal-n5b-guest-view-v1';
 const clone=CalN5B.clone,same=CalN5B.same;
 const isActive=s=>stage===s&&(!s.writer||!s.writer.scope.signal.aborted);
 function remoteSummary(s){
  if(!s.writer||!s.remote?.details)return '';
  const lines=CalN5RC.paths.map(path=>{
   const d=s.remote.details[path];
   return (path==='cycles'?'Home cycles':'Garbage')+': '+d.status+' ('+d.note+')';
  });
  if(s.remoteCollision)lines.push('Home cycle ID conflicts with a local digital routine; local view retained for reconciliation.');
  return lines.join(' · ');
 }
 function say(s,message){
  if(!isActive(s))return;
  s.message=message;const host=document.getElementById('n5b-status');if(host){host.hidden=s.owner==='guest'||!s.owner;host.textContent=message+(remoteSummary(s)?' — '+remoteSummary(s):'');}
  renderRecovery();
 }
 function closeOldViews(){
  document.getElementById('sk-ov')?.classList.add('hidden');
  if(typeof closeModal==='function'&&typeof modalKey!=='undefined'&&modalKey!==null)closeModal();
 }
 function resetDisplay(s){
  sk=clone(s.local);
  const digital=sk.cycles.filter(c=>c.kind==='digital'),ids=new Set(digital.map(c=>c.id));
  s.remoteCollision=Array.isArray(s.remote?.cycles)&&s.remote.cycles.some(c=>ids.has(c.id));
  // null means no confirmed overlay; [] means explicit final deletion.
  if(Array.isArray(s.remote?.cycles)&&!s.remoteCollision)sk.cycles=digital.concat(clone(s.remote.cycles));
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
  // Preserve the same owner's not-yet-stored view across A-B-A transitions.
  // Its captured revisions remain original; never adopt the next owner's work.
  const pending=writer?unsaved.at(-1):null;
  if(pending)message='Unsaved Calendar changes for this account — retry storage or copy them before reloading.';
  else if(stored?.localDrafts?.length)message='Local garbage fallback drafts need review. No server write was sent.';
  stage={owner,writer,local:pending?clone(pending.after):stored?.view?clone(stored.view):skDefaults(),
    reviews:pending?clone(pending.reviews):stored?.reviews||[],remote:writer?calHub.cachedSukkiri():null,display:null,
    unsaved,inventory:[],draftReads:new Map(),results:new Map(),message};
  resetDisplay(stage);say(stage,message);
 }
 async function pull(){
  const s=stage;if(!s?.writer)return;
  try{await calHub.pullSukkiri(remote=>{if(isActive(s)&&remote)applyRemote(remote);});}
  catch(e){if(isActive(s))say(s,'Sukkiri read not confirmed; last confirmed data retained.');}
 }
 function applyRemote(remote){
  const s=stage;if(!s||!isActive(s)||!s.writer||!remote)return;
  // Read the current owner cache, not an aggregate captured before another
  // path committed.
  const next=calHub.cachedSukkiri()||remote;
  if(s.remote&&same(s.remote,next))return;
  const before=clone(sk),wasRemote=skGarbRemote;
  s.remote=clone(next);resetDisplay(s);
  if(!same(before,sk)||wasRemote!==skGarbRemote){
   renderCal();
   // Replace obsolete remote controls; local input handlers capture their
   // changes synchronously before awaiting storage.
   if(!document.getElementById('sk-ov')?.classList.contains('hidden'))renderSukkiriSettings();
   if(typeof modalKey!=='undefined'&&modalKey!==null)renderModalSukkiri(modalKey);
  }
  say(s,s.message);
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
  if(!isActive(s)||!s.writer)return;
  // A-B-A may rebind the same owner while its old drain is waiting for a
  // lock. Share the single-flight guard with the queue, not the UI instance.
  if(drainingQueues.has(s.unsaved))return;
  drainingQueues.add(s.unsaved);
  try{
   while(s.unsaved.length&&isActive(s)){
    const item=s.unsaved[0];const result=await s.writer.capture(item.before,item.after,item.reviews);
    // Only acknowledge the exact queue head once its changed fields have
    // a durable view or separate draft representation.
    if(s.unsaved[0]!==item||!result.viewSaved&&(
       result.drafts!==CalN5B.changes(item.before,item.after).length||
       result.localDrafts!==Number(!same(item.before.garbage,item.after.garbage))||
       result.drafts+result.localDrafts===0))
     throw Error('Calendar edit retention was not confirmed. Original edit retained.');
    s.unsaved.shift();
    if(isActive(s))say(s,result.viewSaved?'Local Calendar changes retained; review drafts before sending.':
      result.localDrafts?'Another tab changed the saved view. Your local garbage fallback draft was retained; review it below.':
      'Another tab changed the saved view. Your separate drafts were retained; review before sending.');
   }
  }catch(e){if(isActive(s))say(s,'Draft not stored: '+e.message+' Keep this page open; retry or copy unsaved data.');}
  finally{drainingQueues.delete(s.unsaved);if(stage?.unsaved===s.unsaved&&isActive(stage))renderRecovery();}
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
  if(s.unsaved.length||drainingQueues.has(s.unsaved))throw Error('Store or copy unsaved changes before applying a reviewed value.');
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
 async function resolveFallback(s,review,choice){
  if(s.unsaved.length||drainingQueues.has(s.unsaved))throw Error('Store or copy unsaved changes before deciding on the local fallback.');
  const before=clone(s.local);
  const updated=await s.writer.resolveLocal(review,choice);
  if(!isActive(s))return;
  if(!same(s.local,before)||s.unsaved.length||drainingQueues.has(s.unsaved)){
   say(s,'Fallback decision stored; a newer edit is still visible. Reload the saved view after storing or copying unsaved changes.');
   return;
  }
  // Update only the fallback. The rest of this tab may be a stale view
  // containing its own shared drafts. Never adopt a newer shared revision.
  s.local.garbage=clone(updated.view.garbage);resetDisplay(s);renderCal();
  if(!document.getElementById('sk-ov')?.classList.contains('hidden'))renderSukkiriSettings();
  say(s,choice==='apply'?'Reviewed garbage fallback applied on this device. Both versions retained in local history. No server write sent.':
   'Kept the saved garbage fallback; original proposal retained in local history. No server write sent.');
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
  const remoteInfo=el('p',remoteSummary(s),'n5b-status');remoteInfo.id='n5r-c-remote-status';panel.appendChild(remoteInfo);
  action(panel,'Refresh Sukkiri schedules (read only)','refresh-sukkiri',()=>pull());
  let state;
  try{state=s.writer.state();}catch(e){panel.appendChild(el('p',e.message));return;}
  if(localStorage.getItem('calapp_sukkiri')!==null||localStorage.getItem('akatsuki_seen_cal_v2')!==null)
   panel.appendChild(el('p','Older unscoped Calendar data exists. Original bytes are retained; it is not assigned to this account.'));
  if(s.unsaved.length){
   panel.appendChild(el('p','Unsaved local changes — do not reload until stored or copied.'));
   const text=el('textarea');text.readOnly=true;text.value=JSON.stringify(s.unsaved,null,2);text.setAttribute('aria-label','Copy unsaved Calendar data');panel.appendChild(text);
   action(panel,'Retry local storage','retry-storage',()=>drain(s));
  }
  if(state.localDrafts.length){
   panel.appendChild(el('h4','Local garbage fallback drafts ('+state.localDrafts.length+')'));
   action(panel,'Refresh saved local fallback review','refresh-fallback',async()=>{renderRecovery();});
   panel.appendChild(el('p','These are local-only edits from another view. Compare the original, currently saved, and proposed fallback before deciding. They never go to the server.'));
   for(const d of state.localDrafts){
    const card=el('div',undefined,'n5b-item');card.dataset.localDraftCard=d.id;
    try{
     const review=s.writer.reviewLocal(d.id);
     card.append(el('strong','Original fallback when edited'),pre(review.draft.before),
      el('strong','Currently saved fallback'),pre(review.current),
      el('strong','Proposed local fallback'),pre(review.draft.after));
     action(card,'Apply proposed fallback locally','apply-fallback',async()=>{
      if(confirm('Replace only the displayed saved local garbage fallback with this proposal? Both versions will remain in history.'))await resolveFallback(s,review,'apply');
     },d.id);
     action(card,'Keep saved fallback; retain proposal','keep-fallback',()=>resolveFallback(s,review,'keep'),d.id);
    }catch(e){card.appendChild(el('p','Local fallback review changed. Reopen settings to review the latest value.'));}
    panel.appendChild(card);
   }
  }
  if(state.localHistory.length){const history=el('details');history.append(el('summary','Retained fallback history ('+state.localHistory.length+')'),pre(state.localHistory));panel.appendChild(history);}
  action(panel,'Review server values','inventory',async()=>{const list=await s.writer.list();if(isActive(s)){s.inventory=list;say(s,'Review the exact values before using them.');}});
  for(const snapshot of s.inventory){
   const card=el('div',undefined,'n5b-item');card.append(el('strong',snapshot.target.path+(snapshot.target.key?' / '+snapshot.target.key:'')),pre(snapshot));
   action(card,'Use reviewed value locally','apply-review',()=>apply(s,snapshot),snapshot.target.key||snapshot.target.path);panel.appendChild(card);
  }
  panel.appendChild(el('h4','Saved drafts ('+state.drafts.length+')'));
  for(const d of state.drafts){
   const card=el('div',undefined,'n5b-item');card.dataset.draftCard=d.id;
   card.append(el('strong',d.target.path+(d.target.key?' / '+d.target.key:'')+(d.intent?' — original request pending':' — local draft')),pre(d.change));
   if(d.base!==null)card.appendChild(el('p','Captured revision: '+(d.base.revision||'reviewed absence')));
   const show=s.draftReads.get(d.id),result=s.results.get(d.id);
   if(!d.intent){
    const fresh=state.history.some(h=>['rejected-local-only','rejected-corrected'].includes(h.resolution)&&same(h.draft.target,d.target));
    if(fresh)card.appendChild(el('p','After a definitive rejection, review the current server value again before preparing this draft.'));
    if(d.base!==null&&!fresh)action(card,'Prepare captured revision','prepare',async()=>{await s.writer.prepare(d.id);say(s,'Original request stored. Send it explicitly.');},d.id);
    action(card,'Review current server value','review-draft',async()=>{const current=await s.writer.read(d.target);if(isActive(s)){s.draftReads.set(d.id,current);say(s,'Compare the server value and your draft.');}},d.id);
    if(show){card.appendChild(pre(show));action(card,'Prepare draft using this reviewed value','prepare-reviewed',async()=>{
      if(!confirm('Prepare this local draft against the displayed server revision?'))return;
      await s.writer.prepare(d.id,show);say(s,'Reviewed request stored; send explicitly.');
     },d.id);}
    action(card,'Keep draft local only','local-only',async()=>{await s.writer.localOnly(d.id);say(s,'Original draft kept in local history. No write sent.');},d.id);
   }else{
    action(card,'Send / retry original request','send',async()=>{
     s.results.delete(d.id);
     const r=await s.writer.run(d.id);
     if(isActive(s)){
      s.results.set(d.id,r);
      say(s,r.status==='rejected'?(r.rejection_code==='collection_capacity'?'Collection capacity rejection confirmed. Local work retained; publication was refused.':'Definitive rejection confirmed. The original request cannot become saved. Review the evidence below.'):
       r.status==='conflict'?'Server changed; review the displayed current value.':'Server receipt confirmed. Review current value before closing.');
     }
    },d.id);
    if(result){
     card.append(el('strong',result.status==='rejected'?'Definitive rejection — original request and current server value':
      result.status==='conflict'?'Conflict — current server value':'Saved receipt — current server value'),pre(result));
     const resolve=async choice=>{const updated=await s.writer.resolve(d.id,result,choice);if(!isActive(s))return;
      s.results.delete(d.id);if(updated.view!==null&&same(updated.view,s.local))s.reviews=updated.reviews;
      say(s,choice==='reapply'?'Original draft archived; new reviewed request stored. Send explicitly.':'Original draft retained in history. Review server values to update the Calendar view.');};
     if(result.status==='saved')action(card,'Confirm displayed result','confirm',()=>resolve('confirm'),d.id);
     else if(result.status==='rejected'){
      if(result.rejection_code==='collection_capacity')card.appendChild(el('p','Collection capacity hold: this publication would exceed the reviewed retained-row or byte limit. Local work remains saved. Retained tombstones still occupy space. Do not clear saved data. The original UUID cannot become saved; any later fresh publication requires explicit review.'));
      card.appendChild(el('p','The rejected request is retained until you close it explicitly. Edit the original Calendar controls to save a corrected draft, then retry the original request to refresh its exact rejection proof. Closing does not replace your local view or publish a correction.'));
      const closeRejected=async(choice,correctedId)=>{
       if(s.unsaved.length||drainingQueues.has(s.unsaved))throw Error('Store or copy unsaved changes before closing a rejected Calendar request.');
       if(!confirm(choice==='correct-rejected'?'Archive this rejected request and retain the displayed corrected draft for a fresh server review? No corrected request is sent.':
        'Archive this definitive rejection and keep local work? No new server request is sent.'))return;
       await s.writer.resolve(d.id,result,choice,correctedId);
       if(!isActive(s))return;
       s.results.delete(d.id);s.draftReads.delete(d.id);
       // Prior reads cannot prepare a correction; the controller also binds
       // fresh proofs to journal bytes captured before the read.
       for(const x of state.drafts)if(same(x.target,d.target))s.draftReads.delete(x.id);
       say(s,choice==='correct-rejected'?'Exact rejection archived. Corrected draft retained; review the current server value before preparing a new request.':
        'Exact rejection archived. Local work retained. Review server values or edit Calendar before making a new request.');
      };
      action(card,'Keep local only; archive definitive rejection','keep-rejected',()=>closeRejected('keep-rejected'),d.id);
      for(const n of state.drafts.filter(x=>x.id!==d.id&&!x.intent&&same(x.target,d.target)&&!same(x.change,d.change))){
       const choice=el('div',undefined,'n5b-item');choice.append(el('p','Corrected saved draft '+n.id),pre(n.change));
       const b=action(choice,'Archive rejection and retain this corrected draft','correct-rejected',()=>closeRejected('correct-rejected',n.id),d.id);
       b.dataset.correction=n.id;card.appendChild(choice);
      }
     }else{
      action(card,'Keep server value (retain draft history)','keep',()=>resolve('keep'),d.id);
      action(card,'Reapply draft with new request','reapply',async()=>{if(confirm('Reapply this draft against the displayed current server revision?'))await resolve('reapply');},d.id);
     }
    }
   }
   panel.appendChild(card);
  }
  if(state.history.length){const history=el('details');history.appendChild(el('summary','Retained draft history ('+state.history.length+')'));
   const capacityHistory=state.history.filter(h=>h.rejection?.rejection_code==='collection_capacity');
   if(capacityHistory.length)panel.appendChild(el('p','Retained capacity rejection history: '+capacityHistory.length+' earlier publication attempt(s) were refused. Exact evidence is preserved; this history does not establish current server capacity.'));
   history.appendChild(pre(state.history));panel.appendChild(history);}
 }
 window.CalN5BUI={bind,pull,applyRemote,save,renderRecovery};
 window.addEventListener('storage',e=>{if(stage?.writer&&e.key===stage.writer.storageKey)renderRecovery();});
 // Refresh the displayed comparison when returning to a suspended tab.
 // Resolution still checks exact journal bytes under the owner lock.
 window.addEventListener('focus',()=>{if(stage?.writer&&isActive(stage))renderRecovery();});
 window.addEventListener('beforeunload',e=>{if([...unsavedByOwner.values()].some(a=>a.length)){e.preventDefault();e.returnValue='';}});
})();
