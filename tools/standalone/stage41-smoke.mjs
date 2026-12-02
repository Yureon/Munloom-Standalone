import assert from 'node:assert/strict';
import path from 'node:path';import {pathToFileURL} from 'node:url';
const load=n=>import(pathToFileURL(path.join(path.resolve(process.argv[2]),n)).href);
const {createCloudLibrary}=await load('cloud-library.mjs'),{buildRemoteIndex,detectRemoteIndexChanges}=await load('remote-index.mjs');
const origin='https://app.invalid',base={id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',label:'fixture',scope:'fixture',endpoint:'',prefix:'',region:''};
const json=value=>new Response(JSON.stringify(value));
for(const provider of ['google','onedrive']){
 const google=provider==='google',profile={...base,provider};let serial=0,lists=0,feed=[],broken=false,partial=false,abortOnList=null;
 const folders=Array.from({length:20},(_,i)=>({id:`f${i}`,name:`Folder ${i}`,parent:'root'}));folders.push({id:'sub',name:'Sub',parent:'f0'});
 const books=Array.from({length:20},(_,i)=>({id:`b${i}`,name:`Book ${i}.txt`,parent:`f${i}`}));books.push({id:'nested',name:'Nested.txt',parent:'sub'});
 const folder=f=>google?{...f,mimeType:'application/vnd.google-apps.folder',parents:[f.parent],trashed:false}:{...f,folder:{},parentReference:{id:f.parent,driveId:'drive'}};
 const file=b=>google?{id:b.id,name:b.name,mimeType:'text/plain',size:'5',version:'1',parents:[b.parent],trashed:false}:{id:b.id,name:b.name,size:5,file:{},eTag:'"v1"',parentReference:{id:b.parent,driveId:'drive'}};
 const hint=f=>google?{fileId:f.id,file:folder(f)}:folder(f),removed=id=>google?{fileId:id,removed:true}:{id,deleted:{state:'deleted'}};
 const delta='https://graph.microsoft.com/v1.0/drives/drive/root/delta';
 const fetch=async(url,init)=>{assert.equal(init.headers.Authorization,'Bearer token');const u=new URL(url);
  if(u.pathname.endsWith('/about'))return json({user:{permissionId:'acct'}});
  if(u.pathname.endsWith('/startPageToken'))return json({startPageToken:`c${++serial}`});
  if(u.pathname.endsWith('/changes')||u.pathname.endsWith('/delta'))return json(google?{changes:feed,newStartPageToken:`c${++serial}`}:{value:u.searchParams.get('token')==='latest'?[]:feed,'@odata.deltaLink':`${delta}?token=c${++serial}`});
  if(u.pathname.endsWith('/root'))return json(folder({id:'root',name:'Root',parent:''}));
  lists++;if(abortOnList)abortOnList.abort();const parent=google?u.searchParams.get('q').match(/^'([^']+)'/)[1]:u.pathname.split('/').at(-2);if(broken&&parent==='sub')return new Response(null,{status:503});
  const entries=[...folders.filter(f=>f.parent===parent).map(folder),...books.filter(b=>b.parent===parent).map(file)];return json(google?{files:entries,...(partial&&parent==='f2'?{incompleteSearch:true}:{})}:{value:entries});};
 const session=()=>createCloudLibrary({provider,credentials:{bearer:'token'},identityScope:'fixture'},fetch);
 async function run(fn){const s=session();try{return await fn(s);}finally{s.close();}}
 let old=await run(s=>buildRemoteIndex(s,profile,{origin,cloudChanges:true}));assert.equal(old.rows.length,21);
 const sort=rows=>[...rows].sort((a,b)=>a.key.localeCompare(b.key));
 async function check(label,mutate,expected){mutate();lists=0;const update=await run(s=>detectRemoteIndexChanges(s,profile,old,{origin,cloudChanges:true})),targetedLists=lists;assert.equal(!!update.folderTargeted,expected,label);lists=0;const full=await run(s=>detectRemoteIndexChanges(s,profile,old,{origin,cloudChanges:false}));assert.deepEqual(sort(update.index.rows),sort(full.index.rows),label);if(expected){assert(targetedLists<lists);assert.equal(update.index.changeScanAt,old.changeScanAt);}console.log(JSON.stringify({provider,label,targeted:expected,targetedLists,fullLists:lists,parity:true}));old=update.index;}
 await check('rename nested tree',()=>{folders[0].name='Renamed';feed=[hint(folders[0])];},true);assert.equal(old.rows.find(r=>r.key==='nested').path,'/Renamed/Sub');
 await check('move nested tree',()=>{folders[0].parent='f1';feed=[hint(folders[0])];},true);assert.deepEqual(old.rows.find(r=>r.key==='nested').trail,['f1','f0','sub']);
 await check('create populated folder',()=>{const n={id:'newfolder',name:'New folder',parent:'root'};folders.push(n);books.push({id:'newbook',name:'New.txt',parent:n.id});feed=[hint(n)];},true);
 await check('delete subtree',()=>{folders.splice(folders.findIndex(f=>f.id==='f0'),1);folders.splice(folders.findIndex(f=>f.id==='sub'),1);books.splice(books.findIndex(b=>b.id==='b0'),1);books.splice(books.findIndex(b=>b.id==='nested'),1);feed=[removed('f0')];},true);assert(!old.rows.some(r=>r.key==='nested'));
 await check('unobserved delete must fall back',()=>{feed=[removed('unknown')];},false);
 await check('mixed file and folder changes',()=>{folders.find(f=>f.id==='f2').name='Mixed rename';books.find(b=>b.id==='b3').name='Changed.txt';const b=books.find(b=>b.id==='b3');feed=[hint(folders.find(f=>f.id==='f2')),google?{fileId:b.id,file:file(b)}:file(b)];},true);
 // Both changed descendants and new parents are resolved independent of feed order.
 const fh=id=>hint(folders.find(f=>f.id===id)),bh=id=>{const b=books.find(b=>b.id===id);return google?{fileId:b.id,file:file(b)}:file(b);};
 await check('nested creation child first',()=>{folders.push({id:'outer',name:'Outer',parent:'root'},{id:'inner',name:'Inner',parent:'outer'});books.push({id:'deep',name:'Deep.txt',parent:'inner'});feed=[bh('deep'),fh('inner'),fh('outer')];},true);
 await check('move parent and child independently',()=>{folders.find(f=>f.id==='outer').parent='f4';folders.find(f=>f.id==='inner').parent='f5';books.find(b=>b.id==='b6').parent='outer';feed=[fh('inner'),bh('b6'),fh('outer')];},true);
 assert.deepEqual(old.rows.find(r=>r.key==='deep').trail,['f5','inner']);assert.deepEqual(old.rows.find(r=>r.key==='b6').trail,['f4','outer']);
 await check('move file out of deleted parent',()=>{folders.splice(folders.findIndex(f=>f.id==='outer'),1);books.find(b=>b.id==='b6').parent='f7';feed=[removed('outer'),bh('b6')];},true);
 await check('parent and child rename',()=>{folders.find(f=>f.id==='f5').name='Parent renamed';folders.find(f=>f.id==='inner').name='Child renamed';feed=[fh('inner'),fh('f5')];},true);
 assert.equal(old.rows.find(r=>r.key==='deep').path,'/Parent renamed/Child renamed');
 await check('delete nested parent and child',()=>{folders.splice(folders.findIndex(f=>f.id==='inner'),1);folders.splice(folders.findIndex(f=>f.id==='f5'),1);books.splice(books.findIndex(b=>b.id==='deep'),1);books.splice(books.findIndex(b=>b.id==='b5'),1);feed=[removed('inner'),removed('f5'),removed('deep'),removed('b5')];},true);
 await check('cyclic folder hint fallback',()=>{const f=folders.find(f=>f.id==='f2');feed=[hint({...f,parent:f.id})];},false);
 await check('unknown parent fallback',()=>{const f=folders.find(f=>f.id==='f2');feed=[hint({...f,parent:'unknown'})];},false);
 await check('unreported sibling rename fallback',()=>{folders.find(f=>f.id==='f8').name='Unreported rename';folders.find(f=>f.id==='f2').name='Another rename';feed=[fh('f2')];},false);
 await check('missing claimed target',()=>{feed=[hint({id:'ghost',name:'Ghost',parent:'root'})];},false);
 // A failed targeted walk must not mutate the previous persistent index.
 const saved=JSON.stringify(old);feed=[fh('f2')];
 if(google){partial=true;await assert.rejects(run(s=>detectRemoteIndexChanges(s,profile,old,{origin,cloudChanges:true})),/Incomplete remote listing/);partial=false;assert.equal(JSON.stringify(old),saved);}
 const abort=new AbortController();abortOnList=abort;await assert.rejects(run(s=>detectRemoteIndexChanges(s,profile,old,{origin,cloudChanges:true,signal:abort.signal})),{name:'AbortError'});abortOnList=null;assert.equal(JSON.stringify(old),saved);
 const f=folders.find(f=>f.id==='f2');folders.push({id:'sub',name:'Sub',parent:f.id});feed=[hint(f)];broken=true;await assert.rejects(run(s=>detectRemoteIndexChanges(s,profile,old,{origin,cloudChanges:true})),/503/);broken=false;
}
console.log(JSON.stringify({pass:'standalone-stage41-folder-delta',actualCloud:false}));
