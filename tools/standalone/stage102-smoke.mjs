import assert from 'node:assert/strict';
import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {createCloudLibrary}=await load('cloud-library.mjs');
const {searchRemote}=await load('remote-search.mjs');
const ids=Array.from({length:16},(_,i)=>'file'+i);let active=0,peak=0,calls=[],fail='',mismatch='',abortOn='',controller;
const fetcher=async(url,opts)=>{const u=new URL(url);assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');assert.equal(new Headers(opts.headers).get('Authorization'),'Bearer fixture-token');if(u.pathname.endsWith('/about'))return Response.json({user:{permissionId:'account'}});const id=u.pathname.split('/').at(-1);assert(ids.includes(id));calls.push(id);active++;peak=Math.max(peak,active);try{if(id===abortOn)controller.abort();await new Promise(r=>setTimeout(r,2+(16-Number(id.slice(4)))%4));opts.signal.throwIfAborted();if(id===fail)return new Response(null,{status:401});return Response.json({id:id===mismatch?'other':id,name:id+'.txt',mimeType:'text/plain',size:'4',version:'1',capabilities:{canDownload:true}});}finally{active--;}};
const create=()=>createCloudLibrary({provider:'google',credentials:{bearer:'fixture-token',pickedIds:ids,expiresAt:Date.now()+60000}},fetcher);
let session=create();const view=await session.list();assert.deepEqual(view.entries.map(v=>v.key),ids);assert.equal(peak,4);assert.deepEqual(calls,ids);session.close();
for(const bad of ['401','mismatch','abort']){calls=[];controller=new AbortController();fail=bad==='401'?ids[1]:'';mismatch=bad==='mismatch'?ids[1]:'';abortOn=bad==='abort'?ids[1]:'';session=create();await assert.rejects(session.list({signal:controller.signal}),bad==='401'?/401/:bad==='mismatch'?/ID mismatch/:/abort/i);assert(calls.length<=4);assert.equal(active,0);session.close();}
// Metadata traversal still observes ordering, result and byte limits and never
// treats persistent metadata as an authenticated capability.
const rows=[{key:'a',name:'Ａlpha story.txt',readable:true,size:4},{key:'b',name:'Beta.txt',readable:true,size:4}];
const fake={async list(){return {entries:rows,trail:[],path:'/',hasNext:false,complete:true}}};
assert.deepEqual((await searchRemote(fake,'alpha STORY')).results.map(r=>r.key),['a']);
assert.equal((await searchRemote(fake,'',{collectAll:true,maxBytes:1})).truncated,true);
assert.equal((await searchRemote(fake,'',{collectAll:true,maxBytes:1})).results.length,0);
console.log('Stage 102 PASS: bounded Picker metadata concurrency/order, failure/abort, remote search normalization and limits');
