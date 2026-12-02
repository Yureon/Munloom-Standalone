import assert from 'node:assert/strict';
import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {uploadCloudSession}=await load('cloud-upload.mjs'),{createCloudLibrary}=await load('cloud-library.mjs'),{buildRemoteIndex,detectRemoteIndexChanges,refreshRemoteIndexFolder}=await load('remote-index.mjs'),{scanRangeText}=await load('range-text.mjs'),{parseDirect}=await load('source-store.mjs'),{previewAddress}=await load('preview-resume.mjs');
const MiB=1024**2,chunk=10*MiB,blob=new Blob([new Uint8Array(22*MiB+3)]),auth={Authorization:'Bearer mock'},json=(value,status=200)=>new Response(JSON.stringify(value),{status});
for(const provider of ['google','onedrive']){
 const google=provider==='google',align=google?256*1024:320*1024,upload=google?'https://www.googleapis.com/upload/drive/v3/files?upload_id=mock':'https://fixture.1drv.com/upload';let committed=0,failed=false,probes=0,puts=[];
 const progress=(status=google?308:202)=>google?new Response(null,{status,headers:{range:`bytes=0-${committed-1}`}}):json({nextExpectedRanges:[`${committed}-`]},status);
 const request=async(url,init)=>{assert.equal(url,upload);assert.equal(!!init.headers?.Authorization,google);if(init.method==='GET'||init.headers?.['Content-Range']?.startsWith('bytes */')){probes++;return progress(google?308:200);}
  const match=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(init.headers['Content-Range']);assert(match);const [start,end,total]=match.slice(1).map(Number);assert.equal(start,committed);assert.equal(total,blob.size);assert.equal(init.body.size,end-start+1);puts.push(start);
  if(!failed){failed=true;committed=align*8;throw new TypeError('fixture disconnect after partial receipt');}
  committed=end+1;return committed===blob.size?json({id:'final'},201):progress();};
 const result=await uploadCloudSession({provider,upload,body:blob,auth,request});assert.equal(result.result.id,'final');assert.equal(probes,1);assert.equal(puts[1],align*8);assert.equal(committed,blob.size);
 // No blind replay when status reports an unaligned or missing range.
 let calls=0;await assert.rejects(uploadCloudSession({provider,upload,body:blob,auth,request:async()=>{if(++calls===1)throw new TypeError('lost');return google?new Response(null,{status:308}):json({nextExpectedRanges:['1-']});}}),/Range header unavailable|Unexpected cloud upload range/);assert.equal(calls,2);
 const ac=new AbortController();calls=0;await assert.rejects(uploadCloudSession({provider,upload,body:blob,auth,signal:ac.signal,request:async()=>{calls++;ac.abort();throw new TypeError('lost');}}),{name:'AbortError'});assert.equal(calls,1);
 console.log(JSON.stringify({provider,uploadedBytes:committed,resumedAt:puts[1],statusProbes:probes,putRequests:puts.length}));
}
const origin='https://app.invalid',profileBase={id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',label:'fixture',scope:'fixture',endpoint:'',prefix:'',region:''};
for(const provider of ['google','onedrive']){
 const google=provider==='google',profile={...profileBase,provider};let account='acct',cursor=0,changed=false,expired=false,foreign=false,lists=0,feedCalls=0,rename=false;
 const folder=(id,name,parent)=>google?{id,name,mimeType:'application/vnd.google-apps.folder',parents:[parent],trashed:false}:{id,name,folder:{},parentReference:{id:parent,driveId:'drive'}};
 const file=(id,name,parent)=>google?{id,name,mimeType:'text/plain',size:'5',version:'1',parents:[parent],trashed:false}:{id,name,size:5,file:{},eTag:'"v1"',parentReference:{id:parent,driveId:'drive'}};
 const delta='https://graph.microsoft.com/v1.0/drives/drive/root/delta';
 const fetch=async(url,init)=>{assert.equal(init.headers.Authorization,'Bearer token');const u=new URL(url);assert(['https://www.googleapis.com','https://graph.microsoft.com'].includes(u.origin));
  if(u.pathname.endsWith('/about'))return json({user:{permissionId:account}});
  if(u.pathname.endsWith('/startPageToken'))return json({startPageToken:String(++cursor)});
  if(u.pathname.endsWith('/changes')){feedCalls++;if(expired)return new Response(null,{status:410});return json(changed?{changes:[{fileId:'book'}],newStartPageToken:String(++cursor)}:{changes:[],newStartPageToken:String(++cursor)});}
  if(u.pathname.endsWith('/delta')){const initial=u.searchParams.get('token')==='latest';if(!initial){feedCalls++;if(expired)return new Response(null,{status:410});}return json({value:!initial&&changed?[{id:'book'}]:[], '@odata.deltaLink':foreign?'https://attacker.invalid/delta?token=1':`${delta}?token=${++cursor}`});}
  if(u.pathname.endsWith('/root'))return json(folder('root','Root',''));
  lists++;const parent=google?u.searchParams.get('q').match(/^'([^']+)'/)[1]:u.pathname.split('/').at(-2);const entries=parent==='root'?[folder('sub','Sub','root')]:[file('book',rename?'Renamed.txt':'Book.txt','sub')];return json(google?{files:entries}:{value:entries});};
 const session=()=>createCloudLibrary({provider,credentials:{bearer:'token'},identityScope:'fixture'},fetch);
 let s=session();const old=await buildRemoteIndex(s,profile,{origin,cloudChanges:true});assert(old.changeMarker);assert.equal(old.rows.length,1);assert.equal(lists,2);s.close();
 lists=0;s=session();const same=await detectRemoteIndexChanges(s,profile,old,{origin,cloudChanges:true});assert.equal(same.usedChangeFeed,true);assert.equal(lists,1);assert.deepEqual(same.index.rows,old.rows);s.close();
 changed=rename=true;lists=0;s=session();const update=await detectRemoteIndexChanges(s,profile,same.index,{origin,cloudChanges:true});assert.equal(update.changed,1);assert.equal(update.index.rows[0].name,'Renamed.txt');assert.equal(lists,3);assert(!update.usedChangeFeed);s.close();
 changed=false;expired=true;lists=0;s=session();const refresh=await detectRemoteIndexChanges(s,profile,update.index,{origin,cloudChanges:true});assert.equal(lists,3);assert.equal(refresh.changed,0);s.close();expired=false;
 if(google){account='other';lists=0;s=session();assert(!(await detectRemoteIndexChanges(s,profile,refresh.index,{origin,cloudChanges:true})).usedChangeFeed);assert.equal(lists,3);s.close();}
 else{foreign=true;lists=0;s=session();assert(!(await detectRemoteIndexChanges(s,profile,refresh.index,{origin,cloudChanges:true})).usedChangeFeed);assert.equal(lists,3);s.close();foreign=false;}
 lists=0;s=session();const aged=await detectRemoteIndexChanges(s,profile,refresh.index,{origin,cloudChanges:true,now:()=>refresh.index.changeScanAt+86400001});assert.equal(lists,3);assert(!aged.usedChangeFeed);s.close();
 s=session();const partial=await refreshRemoteIndexFolder(s,profile,aged.index,['sub'],{origin});assert(!partial.index.changeMarker);s.close();
 console.log(JSON.stringify({provider,noChangeListings:1,changedListings:3,expiredFallback:true,accountOrEndpointIsolation:true,periodicSweep:true,folderRefreshClearsMarker:true,feedCalls}));
}
// Gate a tail request, then read beyond the first 64 KiB before indexing finishes.
const token='b'.repeat(64),id='local-'+token,body=new File(['a'.repeat(65535)+'😀\r\n'+('문장😀\n\n'.repeat(100000))],'Novel.txt');let release,shown;const gate=new Promise(r=>release=r),eventReady=new Promise(r=>shown=r);let done=false;
const file={size:body.size,name:body.name,async readRange(a,b){if(a>=256*1024)await gate;return body.slice(a,b);}};
const scan=scanRangeText(file,id,{progressive:true,onProgress:e=>{if(e.previewChars>65536)shown(e);}}).then(v=>{done=true;return v;});
const early=await eventReady;assert(!done);const first=early.previewRead(0,65536).replace(/[\uD800-\uDBFF]$/,'');assert.equal(first.length,65535);const second=early.previewRead(first.length,first.length+1024);assert(second.startsWith('😀\n'));assert.throws(()=>early.previewRead(0,65537));assert.throws(()=>early.previewRead(early.previewChars,early.previewChars+1));release();const indexed=await scan,canonical=await parseDirect(body,token);assert.equal(indexed.hash,canonical.book.contentHash);assert.deepEqual(indexed.manifest,canonical.manifest);const address=previewAddress({...canonical,readTextRange:indexed.readTextRange},id,indexed.hash,second,4,first.length);assert(address&&address.fileCharIndex>=65539);assert.equal(previewAddress({...canonical,readTextRange:indexed.readTextRange},id,indexed.hash,second,4,first.length+1),null);
// An encoding retry revokes the previous pass's reader, not just its UI.
const invalid=new File([new Uint8Array(16390).fill(97),new Uint8Array([0xb0,0xa1])],'Novel.txt');let stale;await scanRangeText({size:invalid.size,readRange:async(a,b)=>invalid.slice(a,b)},id,{progressive:true,onProgress:e=>{if(e.encoding==='utf-8'&&e.previewRead)stale=e.previewRead;}});assert(stale);assert.throws(()=>stale(0,10),/Invalid provisional/);
console.log(JSON.stringify({pass:'standalone-stage37-p2',progressiveWindowBeyondPrefix:true,canonicalHandoff:address.fileCharIndex,encodingRetryRevokesWindow:true,actualCloud:false,actualBrowser:false}));
