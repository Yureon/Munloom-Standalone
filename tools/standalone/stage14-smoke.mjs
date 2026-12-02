import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]);
const {deferTools,sortSources,sourcePage,SOURCE_PAGE_SIZE}=await import(pathToFileURL(path.join(root,'shelf-tools.mjs')).href);
// Hundreds of source records, in arbitrary input order. Only the current
// page is returned; searching and paging never mutate the source snapshot.
const rows=Array.from({length:125},(_,i)=>({token:String(i),name:`${i%3===0?'Ｎovel':'Other'} ${i} 한글.txt`,createdAt:i}));
const sorted=sortSources(rows);assert.equal(rows[0].token,'0');assert.equal(sorted[0].token,'124');
const first=sourcePage(sorted,'');assert.equal(first.total,125);assert.equal(first.rows.length,SOURCE_PAGE_SIZE);assert.equal(first.offset,0);
const second=sourcePage(sorted,'',{offset:50});assert.equal(second.rows.length,50);assert.equal(second.rows[0].token,'74');
const last=sourcePage(sorted,'',{offset:100});assert.equal(last.rows.length,25);
assert.equal(sourcePage(sorted,'',{offset:1000}).offset,100);assert.equal(sourcePage(sorted,'',{offset:-50}).offset,0);
const filtered=sourcePage(sorted,'novel 한글',{offset:100});assert.equal(filtered.total,42);assert.equal(filtered.offset,0);assert.equal(filtered.rows.length,42);assert(filtered.rows.every(r=>r.name.startsWith('Ｎovel')));
assert.equal(sourcePage(sorted,'not found').total,0);assert.equal(sourcePage([], '',{offset:100}).offset,0);
assert.equal(sourcePage(sorted.slice(0,60),'',{offset:100}).offset,50);
// Repeated opening while pending or after successful mount never mounts twice.
let loads=0,mounts=0,resolveLoad,states=[];
const delayed=new Promise(resolve=>{resolveLoad=resolve;});
const group=deferTools(()=>{loads++;return delayed;},modules=>{assert.equal(modules,'fixture');mounts++;},state=>states.push(state));
assert.equal(group.state,'idle');assert.equal(loads,0);const pending=group.ensure();assert.equal(group.ensure(),pending);
await Promise.resolve();assert.equal(loads,1);assert.equal(group.state,'loading');assert.equal(mounts,0);resolveLoad('fixture');assert(await pending);assert.equal(group.state,'ready');assert(await group.ensure());assert.equal(loads,1);assert.equal(mounts,1);assert.deepEqual(states,['loading','ready']);
let attempts=0;const failed=deferTools(()=>{attempts++;throw Error('import unavailable');},()=>assert.fail('mount after failed import'));
assert.equal(await failed.ensure(),false);assert.equal(await failed.ensure(),false);assert.equal(attempts,1);assert.equal(failed.state,'failed');
const partial=deferTools(()=>[],()=>{attempts++;throw Error('partial mount');});assert.equal(await partial.ensure(),false);assert.equal(await partial.ensure(),false);assert.equal(attempts,2);
console.log(JSON.stringify({pass:'standalone-stage14-shelf',sourcePageSize:SOURCE_PAGE_SIZE,pagination:true,normalizedSearch:true,clampedOffset:true,deferredLoad:true,singleMount:true,failedMountNotDuplicated:true,browserBoot:false}));
