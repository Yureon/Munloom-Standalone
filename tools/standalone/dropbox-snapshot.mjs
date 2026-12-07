// Explicit Dropbox backup transport, separate from the reader's OAuth grant.
// All requests go to fixed API endpoints. Split objects are immutable; only
// the explicitly selected device snapshot can be updated by verified revision.
import {cloudRequestOptions,validCloudToken} from './cloud-request-policy.mjs';
import {dropboxContentHash,validDropboxId,validDropboxHash} from './dropbox-protocol.mjs';
import {readBoundedBlob,ENCRYPTION_OVERHEAD} from './remote-crypto.mjs';
const API='https://api.dropboxapi.com/2/',CONTENT='https://content.dropboxapi.com/2/files/';
export const DROPBOX_SNAPSHOT_DIRECTORY='https://munloom-dropbox-sync.invalid/';
const SPLIT='https://munloom-cloud-split.invalid/';
const splitName=n=>typeof n==='string'&&/^[a-f0-9]{64}(?:\.munloom-set|\.[0-9]{4}\.munloom-part)$(?![\s\S])/.test(n);
const readingName=n=>typeof n==='string'&&/^munloom-device-[a-z0-9_-]{1,64}\.munloom-reading$(?![\s\S])/.test(n);
const revision=v=>typeof v==='string'&&/^[a-f0-9]{9,128}$(?![\s\S])/.test(v);
const pathOK=v=>typeof v==='string'&&v.length<=4096&&v.startsWith('/')&&v.split('/').slice(1).every(x=>x&&x!=='.'&&x!=='..'&&!/[\\\x00-\x1f\x7f]/.test(x));
// JSON in Dropbox-API-Arg must be ASCII, including Unicode path components.
const headerJSON=v=>JSON.stringify(v).replace(/[\u007f-\uffff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
const close=async r=>{await r.body?.cancel().catch(()=>{});};
const failure=status=>Object.assign(Error(`Dropbox backup HTTP ${status}`),{status});
export function dropboxSyncTargets(own,peer){if(!readingName(own)||!readingName(peer)||own===peer)throw Error('Use two different munloom-device-<name>.munloom-reading filenames (lowercase ASCII)');return [own,peer].map(n=>DROPBOX_SNAPSHOT_DIRECTORY+n);}
export function createDropboxSnapshotAdapter({folderId,token,own,peer},fetcher){
 const sync=own!==undefined||peer!==undefined;
 if(!validDropboxId(folderId)||!validCloudToken(token)||typeof fetcher!=='function')throw Error('Invalid Dropbox backup credentials or folder ID');
 if(sync)dropboxSyncTargets(own,peer);
 const prefix=sync?DROPBOX_SNAPSHOT_DIRECTORY:SPLIT,auth={Authorization:'Bearer '+token};let folderPath=null,account=null,busy=false;const seen=new Map();
 const req=(url,headers,body,signal)=>{signal?.throwIfAborted();return fetcher(url,{...cloudRequestOptions,method:'POST',headers:{...auth,...headers},body,signal});};
 async function json(r,signal){return JSON.parse(await (await readBoundedBlob(r,1024**2,signal)).text());}
 async function expect(r,signal){if(r.status!==200){await close(r);throw failure(r.status);}return json(r,signal);}
 async function rpc(route,body,signal,{missing=false}={}){const r=await req(API+route,{'Content-Type':'application/json'},JSON.stringify(body),signal);if(missing&&r.status===409){const e=await json(r,signal);if(e?.error?.['.tag']==='path'&&e.error.path?.['.tag']==='not_found')return null;throw failure(409);}return expect(r,signal);}
 async function folder(signal){const row=await rpc('files/get_metadata',{path:folderId},signal);if(row?.['.tag']!=='folder'||row.id!==folderId||!pathOK(row.path_lower)||row.path_lower!==row.path_lower.toLowerCase())throw Error('Select an existing Dropbox backup folder ID');if(folderPath!==null&&folderPath!==row.path_lower)throw Error('Dropbox backup folder moved; restart operation');folderPath=row.path_lower;return folderPath;}
 async function identity(signal){const row=await rpc('users/get_current_account',null,signal);if(typeof row?.account_id!=='string'||!/^dbid:[A-Za-z0-9_-]{1,512}$/.test(row.account_id)||account!==null&&account!==row.account_id)throw Error('Dropbox backup account changed');account=row.account_id;await folder(signal);return account;}
 const limit=name=>(sync||name.endsWith('.munloom-set')?2:128)*1024**2+ENCRYPTION_OVERHEAD;
 function metadata(row,path,name){if(!validDropboxId(row?.id)||!revision(row.rev)||row.name!==name||row.path_lower!==path||!Number.isSafeInteger(row.size)||row.size<=0||row.size>limit(name)||!validDropboxHash(row.content_hash)||row.is_downloadable===false||row['.tag']!==undefined&&row['.tag']!=='file')throw Error('Invalid Dropbox snapshot metadata');return row;}
 const same=(a,b)=>!!a&&!!b&&['id','rev','size','content_hash','path_lower'].every(k=>a[k]===b[k]);
 // A synthetic strong ETag covers the entire verified metadata identity.
 async function tag(row){return '"'+await dropboxContentHash(new Blob([JSON.stringify([row.id,row.rev,row.size,row.content_hash,row.path_lower])]))+'"';}
 async function lookup(path,name,signal){const row=await rpc('files/get_metadata',{path:folderId+'/'+name},signal,{missing:true});return row?metadata(row,path,name):null;}
 async function download(row,path,name,signal){const r=await req(CONTENT+'download',{'Dropbox-API-Arg':headerJSON({path:row.id})},undefined,signal);if(r.status!==200){await close(r);throw failure(r.status);}let actual;try{const h=r.headers.get('Dropbox-API-Result');if(!h||h.length>65536)throw Error('Dropbox snapshot metadata unavailable');actual=metadata(JSON.parse(h),path,name);if(!same(row,actual))throw Error('Dropbox snapshot changed during download');}catch(e){await close(r);throw e;}
  const blob=await readBoundedBlob(r,row.size,signal);if(blob.size!==row.size||await dropboxContentHash(blob,signal)!==row.content_hash)throw Error('Dropbox snapshot checksum mismatch');return blob;
 }
 async function transfer({url,method,body,signal,etag=null}){
  const name=typeof url==='string'&&url.startsWith(prefix)?url.slice(prefix.length):'';
  if(!(sync?readingName(name)&&(name===own||name===peer):splitName(name))||!['GET','PUT'].includes(method)||method==='GET'&&body!=null||method==='PUT'&&(!(body instanceof Blob)||!body.size||body.size>limit(name))||!sync&&etag!==null||sync&&etag!==null&&(typeof etag!=='string'||!/^"[a-f0-9]{64}"$/.test(etag))||sync&&method==='PUT'&&name!==own)throw Error('Invalid Dropbox snapshot request');
  if(sync&&method==='PUT'&&await body.slice(0,20).text()!=='MUNLOOM-ENCRYPTED/1\n')throw Error('Encrypted Dropbox reading snapshot required');
  if(busy)throw Error('Dropbox snapshot request already active');busy=true;
  try{await identity(signal);const path=folderPath+'/'+name,row=await lookup(path,name,signal);
   if(method==='GET'){
    if(!row){seen.delete(name);return new Response(null,{status:404});}
    const value=await tag(row);if(sync&&etag===value&&seen.get(name)?.tag===value&&same(seen.get(name).row,row))return new Response(null,{status:304});
    const blob=await download(row,path,name,signal);if(sync)seen.set(name,{row,tag:value});return new Response(blob,{status:200,headers:{etag:value,'Content-Length':String(blob.size)}});
   }
   const previous=seen.get(name);if(row&&(!sync||!etag||previous?.tag!==etag||!same(previous.row,row))||!row&&etag)return new Response(null,{status:412});
   const hash=await dropboxContentHash(body,signal);await folder(signal);
   const mode=row?{'.tag':'update',update:row.rev}:'add',arg={path:folderId+'/'+name,mode,autorename:false,strict_conflict:true,content_hash:hash};
   const r=await req(CONTENT+'upload',{'Content-Type':'application/octet-stream','Dropbox-API-Arg':headerJSON(arg)},body,signal);
   if(r.status===409){const e=await json(r,signal);if(e?.error?.['.tag']==='path'&&e.error.reason?.['.tag']==='conflict')return new Response(null,{status:412});throw failure(409);}
   const saved=metadata(await expect(r,signal),path,name);if(saved.size!==body.size||saved.content_hash!==hash||row&&saved.id!==row.id)throw Error('Dropbox snapshot upload identity mismatch');
   const value=await tag(saved);if(sync)seen.set(name,{row:saved,tag:value});signal?.throwIfAborted();return new Response(null,{status:201,headers:{etag:value}});
  }finally{busy=false;}
 }
 transfer.identity=identity;return transfer;
}
