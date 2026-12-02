import assert from 'node:assert/strict';
import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {createCloudLibrary}=await load('cloud-library.mjs'),{buildRemoteIndex,detectRemoteIndexChanges}=await load('remote-index.mjs');
const origin='https://app.invalid',base={id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',label:'fixture',scope:'fixture',endpoint:'',prefix:'',region:''};
const json=value=>new Response(JSON.stringify(value));
for(const provider of ['google','onedrive']){
 const google=provider==='google',profile={...base,provider};let serial=0,lists=0,feedCalls=0,feed=[],foreign=false,cycle=false,broken=false;
 const folders=Array.from({length:12},(_,i)=>({id:`f${i}`,name:`Folder ${i}`}));const books=Array.from({length:12},(_,i)=>({id:`b${i}`,name:`Book ${i}.txt`,parent:`f${i}`}));
 const folder=(id,name,parent)=>google?{id,name,mimeType:'application/vnd.google-apps.folder',parents:[parent],trashed:false}:{id,name,folder:{},parentReference:{id:parent,driveId:'drive'}};
 const file=b=>google?{id:b.id,name:b.name,mimeType:'text/plain',size:'5',version:'1',parents:[b.parent],trashed:false}:{id:b.id,name:b.name,size:5,file:{},eTag:'"v1"',parentReference:{id:b.parent,driveId:'drive'}};
 const hint=b=>google?{fileId:b.id,file:file(b)}:file(b),removed=id=>google?{fileId:id,removed:true}:{id,deleted:{state:'deleted'}};
 const delta='https://graph.microsoft.com/v1.0/drives/drive/root/delta';
 const fetch=async(url,init)=>{assert.equal(init.headers.Authorization,'Bearer token');const u=new URL(url);assert(['https://www.googleapis.com','https://graph.microsoft.com'].includes(u.origin));
  if(u.pathname.endsWith('/about'))return json({user:{permissionId:'acct'}});
  if(u.pathname.endsWith('/startPageToken'))return json({startPageToken:`c${++serial}`});
  if(u.pathname.endsWith('/changes')||u.pathname.endsWith('/delta')){const token=u.searchParams.get(google?'pageToken':'token');if(token==='latest')return json({value:[],'@odata.deltaLink':`${delta}?token=c${++serial}`});feedCalls++;
   const page=token==='next';const rows=page?feed.slice(2):feed.slice(0,2),next=!page&&feed.length>2||cycle;const link=foreign?'https://attacker.invalid/delta?token=next':`${delta}(token=next)`;
   return json(google?{changes:rows,...(next?{nextPageToken:'next'}:{newStartPageToken:`c${++serial}`})}:{value:rows,...(next?{'@odata.nextLink':link}:{'@odata.deltaLink':`${delta}?token=c${++serial}`})});}
  if(u.pathname.endsWith('/root'))return json(folder('root','Root',''));
  lists++;const parent=google?u.searchParams.get('q').match(/^'([^']+)'/)[1]:u.pathname.split('/').at(-2);if(broken&&parent==='f1')return new Response(null,{status:503});
  const entries=parent==='root'?folders.map(f=>folder(f.id,f.name,'root')):books.filter(b=>b.parent===parent).map(file);return json(google?{files:entries}:{value:entries});};
 const session=()=>createCloudLibrary({provider,credentials:{bearer:'token'},identityScope:'fixture'},fetch);
 let s=session();const old=await buildRemoteIndex(s,profile,{origin,cloudChanges:true});assert.equal(old.rows.length,12);assert(old.changeMarker);s.close();
 books.splice(0,1);books[0].name='Renamed.txt';books[1].parent='f1';const added={id:'new',name:'Added.txt',parent:'f1'};books.push(added);
 feed=[removed('b0'),hint(books[0]),hint(books[1]),hint(added)];lists=feedCalls=0;s=session();const update=await detectRemoteIndexChanges(s,profile,old,{origin,cloudChanges:true});s.close();assert(update.targeted);assert.equal(lists,7);assert.equal(feedCalls,2);assert.deepEqual([update.added,update.changed,update.removed],[2,1,2]);assert.equal(update.index.changeScanAt,old.changeScanAt);assert.equal(update.index.rows.find(r=>r.key==='b2').trail[0],'f1');assert(!update.index.rows.some(r=>r.key==='b0'));assert.equal(update.index.rows.length,12);
 const targetedLists=lists;feed=[];lists=0;s=session();const full=await detectRemoteIndexChanges(s,profile,update.index,{origin,cloudChanges:true,now:()=>old.changeScanAt+86400001});s.close();assert.equal(lists,14);const fullLists=lists;const sort=rows=>[...rows].sort((a,b)=>a.key.localeCompare(b.key));assert.deepEqual(sort(full.index.rows),sort(update.index.rows));
 const another={id:'other',name:'Other.txt',parent:'f0'};books.push(another);feed=[hint(another)];lists=0;s=session();const unknown=await detectRemoteIndexChanges(s,profile,update.index,{origin,cloudChanges:true});s.close();assert(!unknown.targeted);assert(unknown.index.rows.some(r=>r.key==='other'));assert.equal(lists,14);
 folders[3].name='Renamed folder';feed=[google?{fileId:'f3',file:folder('f3','Renamed folder','root')}:folder('f3','Renamed folder','root')];lists=0;s=session();const renamed=await detectRemoteIndexChanges(s,profile,unknown.index,{origin,cloudChanges:true});s.close();assert(renamed.folderTargeted);assert.equal(renamed.index.rows.find(r=>r.key==='b3').path,'/Renamed folder');
 feed=[hint(books[0]),hint(books[1]),hint(added)];cycle=google;foreign=!google;lists=0;s=session();const fallback=await detectRemoteIndexChanges(s,profile,renamed.index,{origin,cloudChanges:true});s.close();assert(!fallback.targeted);assert.equal(lists,14);cycle=foreign=false;
 feed=[hint(books[0])];broken=true;s=session();await assert.rejects(detectRemoteIndexChanges(s,profile,fallback.index,{origin,cloudChanges:true}),/503/);s.close();broken=false;
 console.log(JSON.stringify({provider,targetedLists,fullLists,added:update.added,changed:update.changed,removed:update.removed,multiPageFeed:true,fullParity:true,unknownFolderFallback:true,folderRenameTargeted:true,invalidCursorFallback:true,failedRefreshRejects:true}));
}
console.log(JSON.stringify({pass:'standalone-stage38-targeted-delta',actualCloud:false}));
// Status probes may themselves suffer a temporary outage. Continue the same
// in-memory session, not a second create; never replay uncertain bytes.
const {uploadCloudSession}=await load('cloud-upload.mjs');
for(const provider of ['google','onedrive']){
 const google=provider==='google',align=google?256*1024:320*1024,body=new Blob([new Uint8Array(12*1024**2)]),auth={Authorization:'Bearer fixture'};let committed=0,puts=0,probes=0;
 const result=await uploadCloudSession({provider,upload:'https://fixture.invalid/session',body,auth,request:async(url,init)=>{
  assert.equal(!!init.headers?.Authorization,google);const probe=init.method==='GET'||init.headers?.['Content-Range']?.startsWith('bytes */');
  if(probe){if(++probes===1)return new Response(null,{status:503});return google?new Response(null,{status:308,headers:{Range:`bytes=0-${committed-1}`}}):json({nextExpectedRanges:[`${committed}-`]});}
  const m=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(init.headers['Content-Range']);assert.equal(Number(m[1]),committed);if(++puts===1){committed=align*8;throw new TypeError('lost fragment');}committed=Number(m[2])+1;return new Response(JSON.stringify({id:'done'}),{status:201});
 }});assert.equal(result.result.id,'done');assert.equal(puts,2);assert.equal(probes,2);assert.equal(committed,body.size);
 let calls=0;await assert.rejects(uploadCloudSession({provider,upload:'https://fixture.invalid/session',body,auth,request:async()=>{calls++;throw new TypeError('offline');}}),/offline/);assert.equal(calls,4);
 console.log(JSON.stringify({provider,probeRetry:true,recoveryBudgetBounded:true,puts,probes}));
}
