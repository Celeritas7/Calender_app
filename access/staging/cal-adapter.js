/* Prepared copy of Calendar's adapter. Production cal-adapter.js is unchanged. */
(function(){
 'use strict';
 function CalHub(sb,opts={}){
  const uid=opts.uid||(()=>null),accounts=CalN5B.createAccounts({getOwner:()=>CalN5B.uuid(uid())?uid():null});
  let writer=null,watchStop=null;
  function bind(owner){
   const s=accounts.bind(CalN5B.uuid(owner)?owner:null);
   if(!s){watchStop?.();watchStop=null;writer=null;return null;}
   if(writer?.scope===s)return writer;
   watchStop?.();watchStop=null;
   writer=CalN5B.createWriter({scope:s,client:CalN5B.accountClient(sb,s),storage:localStorage,locks:navigator.locks});
   return writer;
  }
  const blocked=()=>{throw Error('Legacy Calendar shared writes are disabled in N5B preparation.');};
  function safeId(v){return typeof v==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(v);}
  function safeColor(v){return v==null||typeof v==='string'&&/^#[0-9a-f]{3,8}$/i.test(v);}
  function cycle(v,kind){return v&&v.kind===kind&&safeId(v.id)&&typeof v.name==='string'&&
   Number.isSafeInteger(v.every)&&v.every>0&&v.every<=36500&&typeof v.anchor==='string'&&
   (v.anchor===''||/^\d{4}-\d{2}-\d{2}$/.test(v.anchor))&&safeColor(v.color)&&(v.wk===undefined||typeof v.wk==='boolean');}
  function garbage(v){return v&&safeId(v.id)&&typeof v.label==='string'&&(v.short===undefined||typeof v.short==='string')&&
   (v.icon===undefined||v.icon===null||safeId(v.icon)||v.icon==='')&&safeColor(v.color)&&
   Array.isArray(v.days)&&v.days.every(x=>Number.isInteger(x)&&x>=0&&x<=6)&&
   Array.isArray(v.weeks)&&v.weeks.every(x=>Number.isInteger(x)&&x>=1&&x<=5);}
  async function pullSukkiri(){
   if(!writer)return null;
   const s=writer.scope,client=CalN5B.accountClient(sb,s),{data,error}=await client.remote();s.assert();
   if(error||!Array.isArray(data))throw Error('Sukkiri shared read unavailable; local fallback retained.');
   const rows=data.filter(r=>r?.owner_app==='sukkiri'&&['cycles','garbage'].includes(r.path));
   if(rows.some(r=>!Number.isSafeInteger(r.seq)||r.seq<0)||rows.filter(r=>r.path==='cycles').length>1||rows.filter(r=>r.path==='garbage').length>1)
    throw Error('Ambiguous Sukkiri read; local fallback retained.');
   const c=rows.find(r=>r.path==='cycles'),g=rows.find(r=>r.path==='garbage');
   if(c&&(!Array.isArray(c.items)||c.scalar!=null||!c.items.every(x=>cycle(x,'home'))||new Set(c.items.map(x=>x.id)).size!==c.items.length))
    throw Error('Unreviewed Sukkiri cycle representation.');
   // The old grouped view may contain both a scalar and item rows. Do not pick one silently.
   if(g&&g.items!=null&&g.scalar!=null)throw Error('Mixed legacy garbage needs reconciliation.');
   const rules=g?(g.items??g.scalar):null;
   if(rules!==null&&(!Array.isArray(rules)||!rules.every(garbage)||new Set(rules.map(x=>x.id)).size!==rules.length))
    throw Error('Unreviewed Sukkiri garbage representation.');
   return {cycles:c&&c.items.length?CalN5B.clone(c.items):null,garbage:rules?.some(x=>x.days.length)?CalN5B.clone(rules):null,
    seq:Math.max(0,...rows.map(r=>r.seq))};
  }
  return {
   bind,get writer(){return writer;},get applying(){return false;},
   hub:{put:blocked,remove:blocked},
   syncSukkiri(before,after,reviews){if(!writer)throw Error('Calendar owner not bound.');return writer.capture(before,after,reviews);},
   pullSukkiri,
   watch(onRemote,ms=opts.pollMs||20000){
    if(!writer)return ()=>{};
    const s=writer.scope;let stopped=false,busy=false,last=null;
    const run=async()=>{if(stopped||busy)return;busy=true;
     try{const remote=await pullSukkiri();s.assert();if(stopped||!remote)return;
      const sig=CalN5B.canonical(remote);if(sig!==last){await onRemote(remote);s.assert();last=sig;}
     }catch(e){if(!stopped&&!s.signal.aborted)(opts.log||(()=>{}))('Sukkiri pull retained',e.message);}
     finally{busy=false;}
    };
    const vis=()=>{if(document.visibilityState==='visible')void run();};
    const stop=()=>{if(stopped)return;stopped=true;clearInterval(timer);window.removeEventListener('online',run);document.removeEventListener('visibilitychange',vis);s.signal.removeEventListener('abort',stop);};
    window.addEventListener('online',run);document.addEventListener('visibilitychange',vis);
    const timer=setInterval(run,ms);s.signal.addEventListener('abort',stop,{once:true});watchStop=stop;void run();return stop;
   },
   // day.mark is a separate stream, not part of N5B; synthetic preview never publishes it.
   async dayMark(){return {status:'skipped'};},
   safeCycle:cycle
  };
 }
 window.CalHub=CalHub;
})();
