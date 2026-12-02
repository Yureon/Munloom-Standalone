import assert from 'node:assert/strict';
import path from 'node:path';import {pathToFileURL} from 'node:url';
const load=n=>import(pathToFileURL(path.join(path.resolve(process.argv[2]),n)).href);
const {createCloudLibrary}=await load('cloud-library.mjs'),{buildRemoteIndex,detectRemoteIndexChanges}=await load('remote-index.mjs');
const origin='https://app.invalid',base={id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',label:'fixture',scope:'fixture',endpoint:'',prefix:'',region:''};
const json=value=>new Response(JSON.stringify(value));
for(const provider of ['google','onedrive']){
 const google=provider==='google',profile={...base,provider};let serial=0,lists=0,feed=[],broken=false;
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
  lists++;const parent=google?u.searchParams.get('q').match(/^'([^']+)'/)[1]:u.pathname.split('/').at(-2);if(broken&&parent==='sub')return new Response(null,{status:503});
  const entries=[...folders.filter(f=>f.parent===parent).map(folder),...books.filter(b=>b.parent===parent).map(file)];return json(google?{files:entries}:{value:entries});};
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
 await check('mixed file and folder changes',()=>{folders.find(f=>f.id==='f2').name='Mixed rename';books.find(b=>b.id==='b3').name='Changed.txt';const b=books.find(b=>b.id==='b3');feed=[hint(folders.find(f=>f.id==='f2')),google?{fileId:b.id,file:file(b)}:file(b)];},false);
 await check('missing claimed target',()=>{feed=[hint({id:'ghost',name:'Ghost',parent:'root'})];},false);
 const f=folders.find(f=>f.id==='f2');folders.push({id:'sub',name:'Sub',parent:f.id});feed=[hint(f)];broken=true;await assert.rejects(run(s=>detectRemoteIndexChanges(s,profile,old,{origin,cloudChanges:true})),/503/);broken=false;
}
console.log(JSON.stringify({pass:'standalone-stage41-folder-delta',actualCloud:false}));
