import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,cp,lstat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root=fileURLToPath(new URL('../',import.meta.url)),stage=path.join(root,'access/.n5b-stage');
const pins={
 'index.html':'7409ca277c91f677ebbe333a66a48c17dc64714d',
 'js/app.js':'50aad11b78f760e017557c5f4b8207ab8fe687ff',
 'js/sukkiri.js':'68b3eec4a13a3f93878560ca2b1a73a250075134',
 'js/cal-adapter.js':'3e1401ee0401fb46970d0da454735f8e425fa3ba',
 'js/akatsuki-client.js':'cdda0bbcc93872031dc02de43069e7c0d8815b6c',
 'js/sukkiri-trash.js':'9ced61834628fba57013161a945e1d53d78b76af',
 'css/styles.css':'820dd86b6556963a972b731c6121aeb958442df6',
 'sw.js':'ba6898ffa494108562346afef7d49ba5d6a79f2a'
};
const sources={};
function replaceOnce(s,from,to,label){
 if(s.split(from).length!==2)throw Error('Calendar source drift: '+label);
 return s.replace(from,()=>to);
}
for(const [name,sha] of Object.entries(pins)){
 const b=await readFile(path.join(root,name)),actual=createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
 if(actual!==sha)throw Error('Review pinned source drift: '+name);sources[name]=b.toString('utf8');
}
// Output is ignored and stage-specific. Never clear a directory or copy real browser storage.
const stat=await lstat(stage).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
if(stat&&(!stat.isDirectory()||stat.isSymbolicLink()))throw Error('Unsafe stage directory.');
if(stat&&(await readFile(path.join(stage,'.synthetic-n5b'),'utf8').catch(()=>null))!=='synthetic-n5b\n')throw Error('Refusing unknown preview directory.');
await mkdir(stage,{recursive:true});await writeFile(path.join(stage,'.synthetic-n5b'),'synthetic-n5b\n');
for(const sub of ['js','css','icons']){
 const dst=path.join(stage,sub),st=await lstat(dst).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
 if(st&&(!st.isDirectory()||st.isSymbolicLink()))throw Error('Unsafe preview subdirectory.');
 await mkdir(dst,{recursive:true});
}
const output=async(name,content)=>{
 const dst=path.join(stage,name),st=await lstat(dst).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
 if(st&&(!st.isFile()||st.isSymbolicLink()||st.nlink!==1))throw Error('Unsafe preview output: '+name);
 await writeFile(dst,content);
};
let html=sources['index.html'];
// All scripts and network destinations are stage-local. Browser CSP blocks remote resources.
html=html.replace(/^[ \t]*<link\b[^>]*href="https:\/\/(?:fonts\.googleapis\.com|fonts\.gstatic\.com)[^"]*"[^>]*>\s*$/gm,'');
html=replaceOnce(html,'<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.117.2/dist/umd/supabase.js"></script>',
 '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\' \'unsafe-inline\'; style-src \'self\' \'unsafe-inline\'; img-src \'self\' data:; connect-src \'self\'; font-src \'self\'; object-src \'none\'; base-uri \'none\'">\n<script src="js/calendar-writer.js"></script>\n<script src="js/calendar-collection-cache.js"></script>\n<script src="js/synthetic-sdk.js"></script>\n<link rel="stylesheet" href="css/calendar-preview.css">','SDK pin');
html=replaceOnce(html,'<script src="js/akatsuki-client.js"></script>','<!-- legacy SDK not loaded in N5B preview -->','legacy SDK');
html=replaceOnce(html,'<script src="https://celeritas7.github.io/Akatsuki/js/akatsuki-broadcast.js"></script>','<!-- unrelated broadcast disabled in synthetic preview -->','broadcast');
html=replaceOnce(html,"if('serviceWorker'in navigator&&location.protocol!=='file:')addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));",
 '// Synthetic preview does not install or replace the live PWA worker.','worker');
const loginStart=html.indexOf('    <div class="login-tabs">'),loginEnd=html.indexOf('    <div class="login-error" id="login-error">',loginStart);
if(loginStart<0||loginEnd<0)throw Error('Login source drift');
html=html.slice(0,loginStart)+'    <p>Loopback synthetic preview only. Never enter real credentials.</p>\n    <div class="n5b-signin"><button class="login-btn" id="n5b-signin-a" onclick="CalN5BFixture.signIn(CalN5BFixture.A)">Synthetic account A</button><button class="login-btn" id="n5b-signin-b" onclick="CalN5BFixture.signIn(CalN5BFixture.B)">Synthetic account B</button><button class="login-btn" id="n5b-guest" onclick="enterGuest()">Guest preview</button></div>\n'+html.slice(loginEnd);
html=replaceOnce(html,'<script src="js/sukkiri.js"></script>','<script src="js/sukkiri.js"></script>\n<script src="js/calendar-preview-ui.js"></script>','UI order');
html=replaceOnce(html,'<div id="pr-opts" class="pr-opts">','<div id="n5b-status" role="status" aria-live="polite" hidden></div>\n<div id="pr-opts" class="pr-opts">','status');
let app=sources['js/app.js'];
const sbStart=app.indexOf('const sb = window.supabase.createClient('),sbEnd=app.indexOf('\n);',sbStart);
if(sbStart<0||sbEnd<0)throw Error('Backend source drift.');
app=app.slice(0,sbStart)+"const sb = window.supabase.createClient('http://127.0.0.1','synthetic-n5b');"+app.slice(sbEnd+3);
app=replaceOnce(app,"const AK_BUILD='mycal-v7';","const AK_BUILD='mycal-n5b-synthetic';",'build label');
app=replaceOnce(app,"let calHubWatching=false;","let calHubWatching=null,calBootEpoch=0;",'watch lifecycle');
app=replaceOnce(app,"  UID = 'guest';","  UID = 'guest';\n  calBootEpoch++;calHubWatching?.();calHubWatching=null;CalN5BUI.bind(UID);",'guest binding');
app=replaceOnce(app,"function resetSignedOutState(){UID=null;calData={};birthdays=[]}","function resetSignedOutState(){calBootEpoch++;calHubWatching?.();calHubWatching=null;UID=null;GUEST=false;CalN5BUI.bind(null);calData={};birthdays=[]}",'sign-out');
app=replaceOnce(app,"async function bootApp() {\n  await Promise.allSettled","async function bootApp() {\n  const epoch=calBootEpoch;\n  await Promise.allSettled",'boot guard');
app=replaceOnce(app,"  skOccCache.from='';\n  applyTheme(activeTheme());","  if(epoch!==calBootEpoch)return;\n  skOccCache.from='';\n  applyTheme(activeTheme());",'boot result guard');
app=replaceOnce(app,"  await loadAndRender();\n  renderNoDate();\n  if(!calHubWatching&&!GUEST){calHubWatching=true;calHub.watch(r=>{skApplyRemote(r);skOccCache.from='';if(typeof renderCal==='function')renderCal()})}",
 "  await loadAndRender();\n  if(epoch!==calBootEpoch)return;\n  renderNoDate();\n  if(!calHubWatching&&!GUEST){calHubWatching=calHub.watch(r=>{if(epoch!==calBootEpoch)return;skApplyRemote(r)})}",'boot watch');
app=replaceOnce(app,"    UID = session.user.id;\n    hideLoginScreen();","    UID = session.user.id;GUEST=false;calBootEpoch++;CalN5BUI.bind(UID);\n    hideLoginScreen();",'initial owner');
app=replaceOnce(app,"  sb.auth.onAuthStateChange(async (event, session) => {\n    if (event === 'SIGNED_IN' && session) {\n      UID = session.user.id;\n      hideLoginScreen();\n      await bootApp();",
 "  sb.auth.onAuthStateChange((event, session) => {\n    if (event === 'SIGNED_IN' && session) {\n      if(UID===session.user.id&&!GUEST)return;\n      calBootEpoch++;calHubWatching?.();calHubWatching=null;UID=session.user.id;GUEST=false;CalN5BUI.bind(UID);\n      hideLoginScreen();\n      const epoch=calBootEpoch;setTimeout(()=>{if(epoch===calBootEpoch)void bootApp()},0);",'auth change');
app=replaceOnce(app,"await fetch(\x60https://date.nager.at/api/v3/PublicHolidays/\${y}/JP\x60)","await Promise.resolve({ok:false})",'external holidays');
app=app.replace(/await fetch\('https:\/\/api\.open-meteo\.com\/[^']*'\)/,()=> 'await Promise.resolve({ok:false})');
if(app.includes('https://api.open-meteo.com/')||app.includes('https://date.nager.at/')||app.includes('supabase.co'))throw Error('External backend remained in stage');
let sk=sources['js/sukkiri.js'];
sk=replaceOnce(sk,"try{const s=JSON.parse(localStorage.getItem(SK_KEY)||'null');if(s)sk=Object.assign(skDefaults(),s)}catch(e){}\nskMigrate();","// Legacy unscoped payload is retained, never loaded into a synthetic account.\nskMigrate();",'legacy cache');
const a=sk.indexOf('function skApplyRemote(r){'),z=sk.indexOf('\n/* ── garbage ── */',a);
if(a<0||z<0)throw Error('Calendar shared caller drift');
sk=sk.slice(0,a)+'function skApplyRemote(r){CalN5BUI.applyRemote(r)}\nasync function loadSukkiri(){void CalN5BUI.pull()}\nasync function saveSukkiri(){await CalN5BUI.save()}\n'+sk.slice(z);
sk=replaceOnce(sk,"  ov.querySelectorAll('[data-rp]').forEach(b=>b.onclick=()=>{const r=SK_ROUTINES[+b.dataset.rp];addCycle({kind:'digital',name:r.name,every:r.every})});",
 "  ov.querySelectorAll('[data-rp]').forEach(b=>b.onclick=()=>{const r=SK_ROUTINES[+b.dataset.rp];addCycle({kind:'digital',name:r.name,every:r.every})});\n  CalN5BUI.renderRecovery();",'actual settings recovery');
// Text and attribute contexts differ. Keep the exact stored shared strings,
// but do not let a label or digital-cycle name create HTML/attributes.
sk=replaceOnce(sk,'function skIconSvg(id,color,extra){','function skAttr(s){return esc(s).replace(/"/g,"&quot;").replace(/\x27/g,"&#39;")}\nfunction skIconSvg(id,color,extra){','attribute escaping helper');
sk=replaceOnce(sk,'title="\${esc(gs.map(g=>g.label).join(\' · \'))}"','title="\${skAttr(gs.map(g=>g.label).join(\' · \'))}"','garbage watermark attribute');
sk=replaceOnce(sk,'value="\${esc(g.label)}"','value="\${skAttr(g.label)}"','local garbage input attribute');
sk=replaceOnce(sk,'value="\${esc(c.name)}"','value="\${skAttr(c.name)}"','digital cycle input attribute');
sk=replaceOnce(sk,'title="\${esc(ttl)}"','title="\${skAttr(ttl)}"','remote home cycle title attribute');
sk=replaceOnce(sk,'h+=roRow(g,','h+=roRow({...g,name:g.label},','remote garbage settings label');
let trash=sources['js/sukkiri-trash.js'];
trash=replaceOnce(trash,'\${g.short || g.label}</span>','\${esc(g.short || g.label)}</span>','trash strip short text');
trash=replaceOnce(trash,'\${g.label}</span>','\${esc(g.label)}</span>','trash strip label text');
await output('index.html',html);await output('js/app.js',app);await output('js/sukkiri.js',sk);
for(const name of ['calendar-writer.js','calendar-collection-cache.js','synthetic-sdk.js','cal-adapter.js','calendar-preview-ui.js'])
 await output('js/'+name,await readFile(new URL('./staging/'+name,import.meta.url)));
await output('js/akatsuki-client.js',sources['js/akatsuki-client.js']);
await output('js/sukkiri-trash.js',trash);
await output('css/styles.css',sources['css/styles.css']);await output('css/calendar-preview.css',await readFile(new URL('./staging/calendar-preview.css',import.meta.url)));
await output('manifest.webmanifest',await readFile(path.join(root,'manifest.webmanifest')));
for(const name of ['icon-192.png','icon-512.png','maskable-512.png','apple-touch-icon.png','favicon-32.png','logo.svg','logo-lockup.svg','logo-512.png'])
 await output('icons/'+name,await readFile(path.join(root,'icons',name)));
console.log('Prepared synthetic Calendar N5B copy at access/.n5b-stage; serve only on loopback.');
