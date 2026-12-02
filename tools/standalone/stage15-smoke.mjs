import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]);const load=name=>import(pathToFileURL(path.join(root,name)).href);
const {createShelfSnapshot}=await load('shelf-tools.mjs');
const {buildUnifiedIndex,searchUnifiedIndex,recentRemoteRows}=await load('unified-search.mjs');
let reads=0,clock=0;
const books=Array.from({length:10000},(_,i)=>({id:'book'+i,title:`Ｎovel ${i} 한글`,author:'Author',localHiddenAt:i===99?1:0,localDeletedAt:i===98?1:0}));
const sources=[{token:'a',kind:'linked',name:'Novel linked.txt'},{token:'b',kind:'opfs',name:'Novel opfs.txt'},{token:'c',kind:'folder',name:'Novel folder'}];
const remote={profiles:[{id:'p',label:'NAS'}],recent:[{profileId:'p',name:'Novel old.txt',key:'old',mode:'full',at:1},{profileId:'p',name:'Novel new.txt',key:'new',mode:'range',at:2},{profileId:'removed',name:'Novel orphan',key:'orphan',mode:'full',at:3}]};
const snapshot=createShelfSnapshot(async()=>{reads++;return buildUnifiedIndex(books,sources,remote);},{now:()=>clock});
const a=snapshot.get(),b=snapshot.get();assert.equal(a,b);const index=await a;assert.equal(index.length,10002);assert.equal(reads,1);
for(let i=0;i<20;i++){const found=searchUnifiedIndex(await snapshot.get(),'novel 한글',{kind:'ordinary',offset:i*100});assert.equal(found.total,9998);assert.equal(found.rows.length,100);}
assert.equal(reads,1);assert.equal(searchUnifiedIndex(index,'novel',{kind:'remote'}).total,2);assert.equal(searchUnifiedIndex(index,'nas new').rows[0].title,'Novel new.txt');assert.equal(searchUnifiedIndex(index,'novel',{kind:'opfs',offset:900}).offset,0);assert.equal(searchUnifiedIndex(index,'novel 99',{kind:'ordinary'}).rows.some(r=>r.id==='book99'),false);assert.equal(searchUnifiedIndex(index,'folder',{kind:'linked'}).total,0);
assert.deepEqual(recentRemoteRows(remote).map(x=>x.recent.key),['new','old']);assert.equal(recentRemoteRows(remote,1).length,1);
clock=30000;assert.notEqual(await snapshot.get(),index);assert.equal(reads,2);snapshot.invalidate();await snapshot.get();assert.equal(reads,3);
let resolveOld,resolveNew,calls=0;const race=createShelfSnapshot(()=>new Promise(resolve=>{if(++calls===1)resolveOld=resolve;else resolveNew=resolve;}));const old=race.get();await Promise.resolve();race.invalidate();const fresh=race.get();await Promise.resolve();resolveNew('new');assert.equal(await fresh,'new');resolveOld('old');assert.equal(await old,'old');assert.equal(await race.get(),'new');
let attempts=0;const retry=createShelfSnapshot(()=>{if(++attempts===1)throw Error('read failed');return 'ok';});await assert.rejects(retry.get());assert.equal(await retry.get(),'ok');
console.log(JSON.stringify({pass:'standalone-stage15-search',fixtureBooks:books.length,queries:20,catalogLoads:1,filteredSources:true,hiddenExcluded:true,recentOrdered:true,ttl:true,invalidationRace:true,failedReadRetry:true}));
