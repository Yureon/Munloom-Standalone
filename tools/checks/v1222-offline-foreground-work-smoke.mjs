import assert from 'node:assert/strict';
import {watchLocalAppStatus} from '../../public/scripts/rebuild/core/offline-shell.mjs';
import {createLocalForegroundRefresh} from '../../public/scripts/rebuild/local/foreground-refresh.mjs';
const doc=new EventTarget(),win=new EventTarget(),workers=new EventTarget(),messages=[],reports=[];
const turn=()=>new Promise(r=>setImmediate(r));
const wait=async pred=>{for(let i=0;i<100&&!pred();i++)await new Promise(r=>setTimeout(r,2));assert(pred(),'expected asynchronous report');};
Object.assign(doc,{hidden:false});Object.assign(win,{setTimeout,clearTimeout});
const worker={postMessage(data,ports){messages.push({data,port:ports[0]});}};workers.controller=worker;
Object.assign(globalThis,{document:doc,window:win});Object.defineProperty(globalThis,'navigator',{configurable:true,value:{serviceWorker:workers,onLine:true}});
const stop=watchLocalAppStatus(v=>reports.push(v));
assert.equal(messages.length,1);assert.deepEqual(messages[0].data,{type:'TXT_READER_PREPARE_LOCAL_APP',automatic:true});
// Hidden status response must not trigger DOM updates; same-worker shortcut
// must not prevent cancellation of the pending request.
doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));messages[0].port.postMessage({ready:true});await turn();await turn();assert.equal(reports.length,0);
doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));win.dispatchEvent(new Event('pageshow'));win.dispatchEvent(new Event('online'));assert.equal(messages.length,2);
messages[1].port.postMessage({ready:true,libraryReady:true});await wait(()=>reports.length===1);
// Ready watcher does not start another check for a redundant foreground event.
doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));assert.equal(messages.length,2);
// Offline transition is a status check only.
navigator.onLine=false;win.dispatchEvent(new Event('offline'));assert.equal(messages.length,3);assert.deepEqual(messages[2].data,{type:'TXT_READER_LOCAL_APP_STATUS'});
messages[2].port.postMessage({ready:true,libraryReady:true});await wait(()=>reports.length===2);stop();for(const {port} of messages)port.close();
// Coalesce catalog events, preserve a mutation arriving during a read, and
// never commit a pre-hide read after a visibility transition.
let runs=0,commits=0,release;const gate=new Promise(r=>release=r);
const refresh=createLocalForegroundRefresh(async(catalog,current)=>{runs++;if(runs===1)await gate;if(!current())return false;commits++;return true;},{document:doc,window:win,delayMs:1});
const first=refresh.request(true,{immediate:true});await turn();assert.equal(runs,1);
doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));for(let i=0;i<20;i++)refresh.request(true);release();await first;assert.equal(commits,0);assert.equal(runs,1);
doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));await wait(()=>commits===1);assert.equal(runs,2);refresh.dispose();
console.log(JSON.stringify({pass:'v1222-offline-foreground-work',automaticPrepare:true,hiddenResponseRejected:true,oneResumeRequest:true,readyReuse:true,offlineStatusOnly:true,coalescedCatalogChanges:20,staleReadRejected:true,adapter:true}));
