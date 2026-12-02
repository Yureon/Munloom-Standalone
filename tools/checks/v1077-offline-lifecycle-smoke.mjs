import assert from 'node:assert/strict';
import {LocalReaderApi} from '../../public/scripts/rebuild/local/reader-api.mjs';
import {prepareOfflineShell} from '../../public/scripts/rebuild/core/offline-shell.mjs';
const reads=new Map();let count=0,headerCount=0;
class TestApi extends LocalReaderApi{async readBookRecord(id){headerCount++;return{id};}async readBook(id){count++;return new Promise(resolve=>reads.set(id,resolve));}}
const client=new TestApi({deviceId:'test'}),abort=new AbortController();
const cancelled=client.book('A',abort.signal).then(()=>assert.fail('aborted result accepted'),error=>assert.equal(error.name,'AbortError'));
const peer=client.book('A');await new Promise(setImmediate);assert.equal(count,1,'concurrent meta/manifest reads are coalesced');assert.equal(headerCount,1,'concurrent header checks are coalesced');
const newer=client.book('B');await new Promise(setImmediate);assert.equal(count,2);abort.abort();reads.get('A')({book:{id:'A'}});assert.equal((await peer).book.id,'A');await cancelled;assert.equal(client.loaded,null,'stale result must not overwrite newer pending book');
reads.get('B')({book:{id:'B'}});await newer;assert.equal(client.loaded.book.id,'B');assert.equal((await client.book('B')).book.id,'B');assert.equal(count,2,'loaded book reused');
// A slower, earlier header lookup must not replace the newer book's cache.
const headers=new Map();class HeaderRaceApi extends LocalReaderApi{async readBookRecord(id){return new Promise(resolve=>headers.set(id,resolve));}async readBook(id){return{book:{id}};}}
const headerClient=new HeaderRaceApi({deviceId:'test'}),olderHeader=headerClient.book('old'),newerHeader=headerClient.book('new');await new Promise(setImmediate);headers.get('new')({id:'new'});await newerHeader;headers.get('old')({id:'old'});await olderHeader;assert.equal(headerClient.loaded.book.id,'new','late old header cannot overwrite or clear the current cache');
const descriptor=Object.getOwnPropertyDescriptor(globalThis,'navigator'),oldDoc=globalThis.document,oldLocation=globalThis.location;
const messagesA=[],messagesB=[];let port;
const workerA={postMessage(data,ports){messagesA.push(data.type);if(ports)port=ports[0];}},workerB={postMessage(data){messagesB.push(data.type);}};
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{serviceWorker:{controller:workerA}}});globalThis.document={querySelectorAll:()=>[]};globalThis.location={origin:'https://reader.test',pathname:'/site.html'};
try{
 const c=new AbortController(),pending=prepareOfflineShell(c.signal);navigator.serviceWorker.controller=workerB;c.abort();await assert.rejects(pending,e=>e.name==='AbortError');assert(messagesA.includes('TXT_READER_CANCEL_OFFLINE'));assert.equal(messagesB.length,0,'cancellation goes to the original worker');port?.close();
 navigator.serviceWorker.controller={postMessage(){throw Error('worker stopped');}};await assert.rejects(prepareOfflineShell(),/worker stopped/);
 console.log(JSON.stringify({pass:'v1077-offline-lifecycle-smoke',coalescedLocalReads:true,cancelledResultRejected:true,staleCacheWriteRejected:true,loadedReuse:true,originalWorkerCancelled:true,postMessageFailureCleaned:true}));
}finally{if(descriptor)Object.defineProperty(globalThis,'navigator',descriptor);else delete globalThis.navigator;globalThis.document=oldDoc;globalThis.location=oldLocation;}
