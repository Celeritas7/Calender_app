/* Prepared copy of Calendar's adapter. Production cal-adapter.js is unchanged. */
(function(){
 'use strict';
 function CalHub(sb,opts={}){
  const uid=opts.uid||(()=>null),accounts=CalN5B.createAccounts({getOwner:()=>CalN5B.uuid(uid())?uid():null});
  let writer=null,watchStop=null,cache=null,flights=new Map();
  function bind(owner){
   const s=accounts.bind(CalN5B.uuid(owner)?owner:null);
   if(!s){watchStop?.();watchStop=null;writer=null;cache=null;flights=new Map();return null;}
   if(writer?.scope===s)return writer;
   watchStop?.();watchStop=null;
   const client=CalN5B.accountClient(sb,s);
   writer=CalN5B.createWriter({scope:s,client,storage:localStorage,locks:navigator.locks});
   cache=CalN5RC.create({scope:s,client,storage:localStorage,locks:navigator.locks});flights=new Map();
   return writer;
  }
  const blocked=()=>{throw Error('Legacy Calendar shared writes are disabled in N5B preparation.');};
  function safeId(v){return typeof v==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(v);}
  function safeColor(v){return v==null||typeof v==='string'&&/^#[0-9a-f]{3,8}$/i.test(v);}
  function cycle(v,kind){return v&&v.kind===kind&&safeId(v.id)&&typeof v.name==='string'&&
   Number.isSafeInteger(v.every)&&v.every>0&&v.every<=36500&&typeof v.anchor==='string'&&
   (v.anchor===''||/^\d{4}-\d{2}-\d{2}$/.test(v.anchor))&&safeColor(v.color)&&(v.wk===undefined||typeof v.wk==='boolean');}
  async function refreshPath(path,onRemote){
   if(!writer||!cache)return null;
   const s=writer.scope,c=cache,pending=flights;
   let job=pending.get(path);
   if(!job){
    job=c.refresh(path);pending.set(path,job);
    job.then(()=>{if(pending.get(path)===job)pending.delete(path);},()=>{if(pending.get(path)===job)pending.delete(path);});
   }
   await job;s.assert();
   const remote=c.current();if(onRemote)await onRemote(remote);
   s.assert();return c.current();
  }
  async function pullSukkiri(onRemote){
   if(!writer)return null;
   const s=writer.scope,c=cache;
   await Promise.all(CalN5RC.paths.map(path=>refreshPath(path,onRemote)));
   s.assert();return c.current();
  }
  return {
   bind,get writer(){return writer;},get applying(){return false;},
   hub:{put:blocked,remove:blocked},
   syncSukkiri(before,after,reviews){if(!writer)throw Error('Calendar owner not bound.');return writer.capture(before,after,reviews);},
   pullSukkiri,cachedSukkiri:()=>cache?.current()??null,
   watch(onRemote,ms=opts.pollMs||20000){
    if(!writer)return ()=>{};
    const s=writer.scope,c=cache;let stopped=false,last=null;
    const busy=new Set();
    const notify=async remote=>{
     s.assert();if(stopped)return;
     const sig=CalN5B.canonical(remote);if(sig===last)return;
     last=sig;await onRemote(remote);s.assert();
    };
    const runPath=async path=>{
     if(stopped||busy.has(path))return;busy.add(path);
     try{await refreshPath(path,notify);}
     catch(e){if(!stopped&&!s.signal.aborted)(opts.log||(()=>{}))('Sukkiri pull retained',e.message);}
     finally{busy.delete(path);}
    };
    const run=()=>{for(const path of CalN5RC.paths)void runPath(path);};
    const readCache=()=>{if(!stopped&&!s.signal.aborted){try{void notify(c.current()).catch(()=>{});}catch(e){}}};
    const storageChanged=e=>{if(CalN5RC.paths.some(path=>e.key===c.key(path)))readCache();};
    const vis=()=>{if(document.visibilityState==='visible'){readCache();run();}};
    const stop=()=>{if(stopped)return;stopped=true;clearInterval(timer);window.removeEventListener('online',run);window.removeEventListener('storage',storageChanged);window.removeEventListener('focus',readCache);document.removeEventListener('visibilitychange',vis);s.signal.removeEventListener('abort',stop);};
    window.addEventListener('online',run);window.addEventListener('storage',storageChanged);window.addEventListener('focus',readCache);document.addEventListener('visibilitychange',vis);
    const timer=setInterval(run,ms);s.signal.addEventListener('abort',stop,{once:true});watchStop=stop;run();return stop;
   },
   // day.mark is a separate stream, not part of N5B; synthetic preview never publishes it.
   async dayMark(){return {status:'skipped'};},
   safeCycle:cycle
  };
 }
 window.CalHub=CalHub;
})();
