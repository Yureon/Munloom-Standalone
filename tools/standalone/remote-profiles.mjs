import {s3BucketUrl,s3KeyPath} from './s3-storage.mjs';
// Local, opt-in connection metadata. Whitelist fields, never serialize credentials.
const UUID=/^[a-f0-9-]{36}$/i,HEX=/^[a-f0-9]{64}$/,PROVIDERS=new Set(['dav-basic','dav-bearer','s3','google','onedrive','dropbox','box']);
const key='munloom-remote-profiles-v1';
export const REMOTE_REGISTERED_LIMIT=100,REMOTE_RECENT_LIMIT=100,REMOTE_ID_LIMIT=REMOTE_REGISTERED_LIMIT+REMOTE_RECENT_LIMIT;
const partition=rows=>({registered:rows.filter(r=>r.registered===true),recent:rows.filter(r=>r.registered!==true)});
function checkLimits(rows){const {registered,recent}=partition(rows);if(registered.length>REMOTE_REGISTERED_LIMIT||recent.length>REMOTE_RECENT_LIMIT)throw Error('Remote registered or recent entry limit');}
const clean=(v,max)=>typeof v==='string'&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);
// A collection URL may be entered without a trailing slash (native DAV clients
// commonly accept it). Normalize locally; never follow an authenticated redirect.
export function normalizeDavCollection(value,origin){
 if(typeof value!=='string'||value.length>2048||/[\x00-\x1f\x7f\\]/.test(value))throw Error('Invalid WebDAV collection URL');
 let u;try{u=new URL(value.trim());}catch{throw Error('Invalid WebDAV collection URL');}
 if(u.protocol!=='https:'||u.origin===origin||u.username||u.password||u.search||u.hash)throw Error('Use an external HTTPS WebDAV collection URL without credentials, query or fragment');
 if(!u.pathname.endsWith('/'))u.pathname+='/';
 for(const part of u.pathname==='/'?[]:u.pathname.slice(1,-1).split('/')){
  let decoded;try{decoded=decodeURIComponent(part);}catch{throw Error('Unsupported WebDAV path');}
  if(!decoded||decoded==='.'||decoded==='..'||/[\\/\x00-\x1f\x7f]/.test(decoded))throw Error('Unsupported WebDAV path');
 }
 if(u.href.length>2048)throw Error('Invalid WebDAV collection URL');return u;
}
export function normalizeRemoteEndpoint(provider,value,origin){
 if(!['dav-basic','dav-bearer','s3'].includes(provider))throw Error('Invalid endpoint provider');
 const url=normalizeDavCollection(value,origin);
 if(provider==='s3')return s3BucketUrl(url.href,origin);
 return url;
}
export function normalizeS3Prefix(value=''){
 if(!clean(value,1024))throw Error('Invalid S3 prefix');if(!value)return '';
 const prefix=value.endsWith('/')?value:value+'/';s3KeyPath(prefix.slice(0,-1));return prefix;
}
export function normalizeProfile(value,origin){
 if(!value||!UUID.test(value.id)||!PROVIDERS.has(value.provider)||!clean(value.label,120)||!value.label.trim()||!clean(value.scope,128))throw Error('Invalid connection profile');
 const cloud=['google','onedrive','dropbox','box'].includes(value.provider);let endpoint='',prefix='',region='';
 if(!cloud){const u=normalizeRemoteEndpoint(value.provider,value.endpoint,origin);if(u.protocol!=='https:'||u.origin===origin||u.username||u.password||u.search||u.hash||!u.pathname.endsWith('/')||u.href.length>2048)throw Error('Invalid profile endpoint');endpoint=u.href;
 if(value.provider==='s3'){if(!clean(value.prefix,1024)||!clean(value.region,63)||!/^[a-z0-9][a-z0-9-]*$/.test(value.region))throw Error('Invalid S3 profile');prefix=normalizeS3Prefix(value.prefix);region=value.region;}}
 return {id:value.id,provider:value.provider,label:value.label.trim(),scope:value.scope,endpoint,prefix,region};
}
function normalizeRecent(r,profiles){if(!r||!profiles.some(p=>p.id===r.profileId)||!HEX.test(r.token)||!['range','full'].includes(r.mode)||!clean(r.name,512)||!r.name||!clean(r.key,4096)||!r.key||!Array.isArray(r.trail)||r.trail.length>32||!r.trail.every(k=>clean(k,4096)&&k)||!Number.isSafeInteger(r.at)||r.at<0)throw Error('Invalid recent remote item');
 // DAV keys contain a path, never credentials or query; cloud IDs and S3 keys
 // are opaque names and are never used directly as a network URL by reopen.
 const p=profiles.find(p=>p.id===r.profileId);if(p.provider==='box'&&![...r.trail,r.key].every(k=>/^[0-9]{1,32}$(?![\s\S])/.test(k)&&k!=='0'))throw Error('Invalid Box reference');if(p.provider==='dropbox'&&![...r.trail,r.key].every(k=>/^id:[A-Za-z0-9_-]{1,508}$/.test(k)))throw Error('Invalid Dropbox reference');if(p.provider.startsWith('dav-'))for(const k of [...r.trail,r.key]){const u=new URL(k);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.origin!==new URL(p.endpoint).origin||!u.pathname.startsWith(new URL(p.endpoint).pathname))throw Error('Invalid recent path');}
 return {profileId:r.profileId,token:r.token,mode:r.mode,name:r.name,key:r.key,trail:[...r.trail],at:r.at,...(r.registered===true?{registered:true}:{})};}
export function createProfileStore({storage=localStorage,origin=location.origin,base=new URL('.',location.href).pathname}={}){
 const storageKey=key+':'+base;
 function load(){const raw=storage.getItem(storageKey);if(!raw)return {profiles:[],recent:[]};if(raw.length>2*1024**2)throw Error('Profile storage too large');const v=JSON.parse(raw);if(![1,2].includes(v.schema)||!Array.isArray(v.profiles)||!Array.isArray(v.recent)||v.profiles.length>64||v.recent.length>100||v.schema===2&&(!Array.isArray(v.registered)||v.registered.length>100||v.registered.some(r=>r?.registered!==true)||v.recent.some(r=>r?.registered===true)))throw Error('Invalid profile storage');const retired=new Set(v.profiles.filter(p=>p?.provider==='dav-gateway').map(p=>p.id));const profiles=v.profiles.filter(p=>p?.provider!=='dav-gateway').map(p=>normalizeProfile(p,origin));if(new Set(profiles.map(p=>p.id)).size!==profiles.length)throw Error('Duplicate connection profile');const recent=[...(v.schema===2?v.registered:[]),...v.recent].filter(r=>!retired.has(r?.profileId)).map(r=>normalizeRecent(r,profiles));checkLimits(recent);if(new Set(recent.map(r=>JSON.stringify([r.profileId,r.key,r.mode]))).size!==recent.length)throw Error('Duplicate recent remote item');return {profiles,recent};}
 function write(v){checkLimits(v.recent);const raw=JSON.stringify({schema:2,profiles:v.profiles,...partition(v.recent)});if(raw.length>2*1024**2)throw Error('Profile storage limit');storage.setItem(storageKey,raw);if(typeof window!=='undefined')try{window.dispatchEvent?.(new Event('munloom-profile-change'));}catch{}}
 function planTransfer(value){
  const incoming=profileTransfer(value,origin),v=load(),byId=new Map(v.profiles.map(p=>[p.id,p]));let added=0;
  for(const p of incoming.profiles){const old=byId.get(p.id);if(old){const identity=r=>JSON.stringify({...r,label:''});if(identity(old)!==identity(p))throw Error('Connection ID conflict; existing profiles unchanged');}else{byId.set(p.id,p);added++;}}
  if(byId.size>64)throw Error('Maximum 64 profiles');const key=r=>JSON.stringify([r.profileId,r.key,r.mode]);const recent=new Map(v.recent.map(r=>[key(r),r]));let addedRecent=0;
  for(const r of incoming.recent){const old=recent.get(key(r));if(!old){recent.set(key(r),r);addedRecent++;}else if(r.registered&&old.token===r.token&&!old.registered){recent.set(key(r),{...old,registered:true});addedRecent++;}}
  const next={profiles:[...byId.values()],recent:[...recent.values()].sort((a,b)=>b.at-a.at)};checkLimits(next.recent);if(JSON.stringify({schema:2,profiles:next.profiles,...partition(next.recent)}).length>2*1024**2)throw Error('Profile storage limit');return {next,added,addedRecent};
 }
 return {load,previewTransfer(value){return planTransfer(value).next;},purgeRetired(){const raw=storage.getItem(storageKey);if(!raw||raw.length>2*1024**2)return false;const old=JSON.parse(raw);if(!Array.isArray(old?.profiles)||!old.profiles.some(p=>p?.provider==='dav-gateway'))return false;const current=load();if(storage.getItem(storageKey)!==raw)return false;write(current);return true;},mergeTransfer(value){const {next,added,addedRecent}=planTransfer(value);if(added||addedRecent)write(next);return {added,addedRecent};
 },save(value){const p=normalizeProfile(value,origin),v=load();const old=v.profiles.find(r=>r.id===p.id);if(old){const comparable=o=>JSON.stringify({...o,label:''});if(comparable(old)!==comparable(p))v.recent=v.recent.filter(r=>r.profileId!==p.id);}v.profiles=[p,...v.profiles.filter(r=>r.id!==p.id)];if(v.profiles.length>64)throw Error('Maximum 64 profiles');write(v);return p;},remove(id){const v=load();v.profiles=v.profiles.filter(p=>p.id!==id);v.recent=v.recent.filter(r=>r.profileId!==id);write(v);},register(r){const v=load(),item=normalizeRecent({...r,at:0,registered:true},v.profiles),same=o=>o.profileId===item.profileId&&o.key===item.key&&o.mode===item.mode;const previous=v.recent.find(same);if(previous&&previous.token!==item.token)throw Error('Registered revision changed; remove the old reference first');if(previous)item.at=previous.at;const rest=v.recent.filter(o=>!same(o));if(rest.filter(o=>o.registered).length>=100)throw Error('Maximum 100 registered remote books');v.recent=[item,...rest.filter(o=>o.registered),...rest.filter(o=>!o.registered)];write(v);return item;},remember(r){const v=load(),item=normalizeRecent(r,v.profiles),same=o=>o.profileId===item.profileId&&o.key===item.key&&o.mode===item.mode;const previous=v.recent.find(same);if(previous?.registered){if(previous.token!==item.token)throw Error('Registered revision changed; remove the old reference first');item.registered=true;}const rest=v.recent.filter(o=>!same(o)),pinned=rest.filter(o=>o.registered);v.recent=item.registered?[item,...pinned,...rest.filter(o=>!o.registered)]:[...pinned,item,...rest.filter(o=>!o.registered).slice(0,REMOTE_RECENT_LIMIT-1)];write(v);},forgetRecent(r){const v=load(),same=o=>o.profileId===r.profileId&&o.key===r.key&&o.mode===r.mode&&o.token===r.token;v.recent=v.recent.flatMap(o=>!same(o)?[o]:o.registered?[{...o,at:0}]:[]);write(v);},forgetExact(r){const v=load(),same=o=>o.profileId===r.profileId&&o.key===r.key&&o.mode===r.mode&&o.token===r.token&&!!o.registered===!!r.registered;if(!v.recent.some(same))return false;v.recent=v.recent.filter(o=>!same(o));write(v);return true;},forget(r){const v=load();v.recent=v.recent.filter(o=>!(o.profileId===r.profileId&&o.key===r.key&&o.mode===r.mode));write(v);},clear(){storage.removeItem(storageKey);if(typeof window!=='undefined')try{window.dispatchEvent?.(new Event('munloom-profile-change'));}catch{}}};
}
// Reopen only entries verified by a new authenticated listing. No saved URL
// is ever issued directly. Bound the number of pages and nesting depth.
export async function locateRecent(session,initial,recent,{signal,maxPages=64}={}){
 let view=initial,pages=1;
 for(const [i,key] of [...recent.trail,recent.key].entries()){
  const folder=i<recent.trail.length;let match;
  for(;;){signal?.throwIfAborted();match=view.entries.find(e=>e.key===key&&e.folder===folder);if(match)break;if(!view.hasNext||pages>=maxPages)throw Error('Recent file not found within navigation limit');view=await session.list({next:true,signal});pages++;}
  if(!folder)return {view,entry:match};if(pages>=maxPages)throw Error('Recent navigation limit');view=await session.list({folder:match,signal});pages++;
 }
 throw Error('Invalid recent route');
}

// Restore a folder route using only fresh capabilities issued by this connection.
export async function restoreRemoteFolder(session,initial,trail,{signal,maxPages=64}={}){
 if(!Array.isArray(trail)||trail.length>32)throw Error('Invalid recovery folder route');
 let view=initial,pages=1;
 for(const key of trail){
  if(typeof key!=='string'||!key||key.length>4096)throw Error('Invalid recovery folder key');
  let match;
  for(;;){signal?.throwIfAborted();match=view.entries.find(e=>e.folder&&e.key===key);if(match)break;if(!view.hasNext||pages>=maxPages)throw Error('Recovery folder unavailable');view=await session.list({next:true,signal});pages++;}
  if(pages>=maxPages)throw Error('Recovery folder navigation limit');view=await session.list({folder:match,signal});pages++;
 }
 signal?.throwIfAborted();return view;
}
// Portable connection metadata only. No secret, OAuth client state, or raw
// authorization header is accepted as a field. Merge is one storage write.
const TRANSFER_FORMAT='munloom-remote-connections/1',TRANSFER_LIMIT=2*1024**2;
export function profileTransfer(value,origin){
 if(value?.format!==TRANSFER_FORMAT||!Array.isArray(value.profiles)||!Array.isArray(value.recent)||value.profiles.length>64||value.recent.length>REMOTE_ID_LIMIT)throw Error('Invalid connection transfer');
 const profiles=value.profiles.map(p=>normalizeProfile(p,origin));if(new Set(profiles.map(p=>p.id)).size!==profiles.length)throw Error('Duplicate connection profile');
 const recent=value.recent.map(r=>normalizeRecent(r,profiles));checkLimits(recent);
 if(new Set(recent.map(r=>JSON.stringify([r.profileId,r.key,r.mode]))).size!==recent.length)throw Error('Duplicate recent remote item');
 return {profiles,recent};
}
export function exportConnections(store,{includeRecent=false}={}){
 const {profiles,recent}=store.load(),json=JSON.stringify({format:TRANSFER_FORMAT,profiles,recent:includeRecent?recent:recent.filter(r=>r.registered===true).map(r=>({...r,at:0}))},null,2);
 const blob=new Blob([json],{type:'application/json'});if(blob.size>TRANSFER_LIMIT)throw Error('Connection transfer exceeds size limit');return blob;
}
export async function importConnections(store,blob,{signal}={}){
 if(!(blob instanceof Blob)||blob.size<=0||blob.size>TRANSFER_LIMIT)throw Error('Invalid connection transfer size');
 signal?.throwIfAborted();const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await blob.arrayBuffer()));signal?.throwIfAborted();return store.mergeTransfer(value);
}
// These are explicitly registered remote identities on this device; a remote
// snapshot cannot enlarge this allowlist with arbitrary IDs of its own.
export function registeredRemoteIds(store=createProfileStore()){
 return [...new Set(store.load().recent.map(r=>'local-'+r.token))];
}
