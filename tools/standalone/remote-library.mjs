import {normalizeRemoteEndpoint,normalizeS3Prefix} from './remote-profiles.mjs';
import {createTraversal} from './remote-traversal.mjs';
// Read-only remote catalog. No durable credentials, writes, or background requests.
import {s3KeyPath,signS3List,signS3,validateS3Credentials} from './s3-storage.mjs';
import {readBoundedBlob} from './remote-crypto.mjs';
import {remoteToken,createRangeReader,isRangeSource} from './remote-range.mjs';
import {isDirectSource,sourceLimit,rangeSourceLimit,remoteReadLimit,hashBlob} from './source-store.mjs';
const S3_NS='http://s3.amazonaws.com/doc/2006-03-01/',DAV_NS='DAV:';
const maxListBytes=4*1024**2;
export const DAV_LIST_BYTES=32*1024**2,DAV_LIST_ROWS=20000;
const options={mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'};
const strongTag=value=>typeof value==='string'&&/^"[\x21\x23-\x7e]{1,256}"$/.test(value);
const sizeValue=value=>typeof value==='string'&&/^\d{1,12}$/.test(value)?Number(value):null;
const child=(node,name,ns)=>Array.from(node.children||[]).find(c=>c.localName===name&&c.namespaceURI===ns);
const children=(node,name,ns)=>Array.from(node.children||[]).filter(c=>c.localName===name&&c.namespaceURI===ns);
const text=(node,name,ns)=>child(node,name,ns)?.textContent??'';
const decode=value=>decodeURIComponent(value);
const safeSegment=s=>!!s&&s!=='.'&&s!=='..'&&!/[\\/\x00-\x1f\x7f]/.test(s);
function xmlRoot(xml,name,ns,parseXml){
 if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('Unexpected XML declaration');
 const root=parseXml(xml).documentElement;
 if(root?.localName!==name||root.namespaceURI!==ns||root.querySelector?.('parsererror'))throw Error('Invalid remote XML response');return root;
}
const defaultXml=xml=>new DOMParser().parseFromString(xml,'application/xml');
export function parseS3List(xml,prefix,parseXml=defaultXml){
 const root=xmlRoot(xml,'ListBucketResult',S3_NS,parseXml);
 if(text(root,'EncodingType',S3_NS).trim()!=='url'||decode(text(root,'Prefix',S3_NS))!==prefix)throw Error('Unexpected S3 listing prefix or encoding');
 const entries=[],seen=new Set();
 function add(key,folder,node){
  if(!key.startsWith(prefix))throw Error('S3 response escaped the requested prefix');
  const rest=key.slice(prefix.length);if(!rest||rest==='/'||!folder&&rest.endsWith('/'))return;
  const name=folder?rest.slice(0,-1):rest;if(!safeSegment(name)||folder&&!rest.endsWith('/'))return;
  try{s3KeyPath(folder?key.slice(0,-1):key);}catch{return;}
  if(seen.has(key))throw Error('Duplicate S3 listing key');seen.add(key);
  if(folder)entries.push({key,name,folder:true});else if(isDirectSource(name))entries.push({key,name,folder:false,size:sizeValue(text(node,'Size',S3_NS).trim()),etag:text(node,'ETag',S3_NS).trim()});
 }
 for(const node of children(root,'CommonPrefixes',S3_NS))add(decode(text(node,'Prefix',S3_NS)),true,node);
 for(const node of children(root,'Contents',S3_NS))add(decode(text(node,'Key',S3_NS)),false,node);
 if(root.children.length>410||entries.length>200)throw Error('S3 listing exceeds page limit');
 const truncated=text(root,'IsTruncated',S3_NS).trim();if(!['true','false'].includes(truncated))throw Error('Invalid S3 pagination');
 const next=truncated==='true'?text(root,'NextContinuationToken',S3_NS):'';
 if(truncated==='true'&&(!next||next.length>4096||/[\x00-\x1f\x7f]/.test(next)))throw Error('Missing S3 continuation token');return {entries,next};
}
function davUrl(raw,origin,base,folder){
 const url=new URL(raw,base);
 if(url.protocol!=='https:'||url.origin===origin||url.username||url.password||url.search||url.hash||folder&&!url.pathname.endsWith('/'))throw Error('Use an external HTTPS collection URL ending in /');
 // Canonicalize percent escapes without allowing encoded path separators.
 const parts=url.pathname.split('/');for(let i=1;i<parts.length;i++){if(i===parts.length-1&&!parts[i])continue;const s=decode(parts[i]);if(!safeSegment(s))throw Error('Unsupported WebDAV path');parts[i]=encodeURIComponent(s);}
 url.pathname=parts.join('/');return url;
}
export function parseDavList(xml,collection,origin,parseXml=defaultXml){
 const root=xmlRoot(xml,'multistatus',DAV_NS,parseXml),base=davUrl(collection,origin,undefined,true),entries=[],seen=new Set();let complete=true,scoped=0,hasSelf=false;
 const responses=children(root,'response',DAV_NS);if(responses.length>DAV_LIST_ROWS+1)throw Error('WebDAV folder exceeds 20000 entries; use a smaller folder');
 for(const response of responses){
  const href=text(response,'href',DAV_NS).trim();if(!href){complete=false;continue;}let url;
  try{url=davUrl(href,origin,base.href,false);}catch{continue;}
  if(url.origin!==base.origin)continue;
  const self=url.pathname===base.pathname||url.pathname+'/'===base.pathname;
  if(!self&&!url.pathname.startsWith(base.pathname))continue;
  const suffix=self?'':url.pathname.slice(base.pathname.length);scoped++;
  if(self){hasSelf=true;const status=text(response,'status',DAV_NS).trim();if(status&&!/^HTTP\/\S+ 2\d\d(?:\s|$)/.test(status))throw Error('WebDAV collection access denied: check permissions and collection URL');}
  const props=children(response,'propstat',DAV_NS).filter(p=>/^HTTP\/\S+ 200(?:\s|$)/.test(text(p,'status',DAV_NS).trim())).map(p=>child(p,'prop',DAV_NS)).filter(Boolean);
  const prop=name=>props.map(p=>child(p,name,DAV_NS)).find(Boolean);
  const type=prop('resourcetype');if(self){if(!type||!child(type,'collection',DAV_NS))throw Error('WebDAV collection resource type unavailable: check permissions and collection URL');continue;}if(!type){complete=false;continue;}
  const folder=!!child(type,'collection',DAV_NS),name=decode(folder?suffix.replace(/\/$/,''):suffix);
  if(!safeSegment(name))continue;
  if(folder&&!url.pathname.endsWith('/'))url.pathname+='/';
  if(!folder&&url.pathname.endsWith('/'))continue;
  if(seen.has(url.href))throw Error('Duplicate WebDAV listing path');seen.add(url.href);
  if(folder)entries.push({key:url.href,name,folder:true});else if(isDirectSource(name))entries.push({key:url.href,name,folder:false,size:sizeValue(prop('getcontentlength')?.textContent.trim()),etag:prop('getetag')?.textContent.trim()||''});
 }
 if(responses.length>DAV_LIST_ROWS+(hasSelf?1:0))throw Error('WebDAV folder exceeds 20000 entries; use a smaller folder');
 if(responses.length&&!scoped)throw Error('WebDAV listing paths do not match the HTTPS collection URL; check reverse proxy host and path configuration');
 return {entries,next:'',...(!complete?{complete:false}:{})};
}
function davHeaders({username='',password='',bearer=''}){
 if(typeof username!=='string'||typeof password!=='string'||typeof bearer!=='string'||username.length>1024||password.length>4096||username.includes(':')||bearer.length>4096||bearer&&(!/^[A-Za-z0-9._~+/-]+=*$/.test(bearer)||username||password))throw Error('Invalid storage credentials');
 const h=new Headers();if(bearer)h.set('Authorization','Bearer '+bearer);else if(username||password)h.set('Authorization','Basic '+btoa(Array.from(new TextEncoder().encode(username+':'+password),v=>String.fromCharCode(v)).join('')));return h;
}
export function createRemoteLibrary({provider,endpoint,prefix='',credentials={},origin,parseXml=defaultXml,identityScope='' },fetcher){
 const s3=provider==='s3';if(!s3&&provider!=='dav')throw Error('Unsupported remote library provider');
 const normalized=normalizeRemoteEndpoint(s3?'s3':'dav-basic',endpoint,origin);const base=s3?normalized:davUrl(normalized.href,origin,undefined,true);
 // Root is scoped to the user-selected collection or bucket prefix.
 if(s3)prefix=normalizeS3Prefix(prefix);
 if(!s3&&prefix)throw Error('WebDAV does not use an S3 prefix');
 if(typeof identityScope!=='string'||identityScope.length>128)throw Error('Invalid reading profile');
 const auth=s3?validateS3Credentials(credentials):davHeaders(credentials),rootKey=s3?prefix:base.href;
 const scope=identityScope||(!s3?credentials.username||'':'');
 // Durable checkpoints are limited to a named Basic principal; never persist
 // bearer tokens or use a caller-defined scope alone as account identity.
 const checkpointScope=!s3&&!credentials.bearer&&credentials.username?JSON.stringify(['download-v1',scope,credentials.username]):null;
 let closed=false,current=rootKey,cursor='',generation=0,entries=new Set(),folders=[rootKey],range=null;
 const davLife=new AbortController();
 // Keep the deadline and disconnect signal alive through body consumption.
 async function davOperation(signal,ms,fn){
  check(signal);
  const own=new AbortController(),abort=()=>own.abort(signal?.aborted?signal.reason:davLife.signal.reason);
  davLife.signal.addEventListener('abort',abort,{once:true});signal?.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(()=>own.abort(new DOMException('Remote storage request timed out','TimeoutError')),ms);
  try{check(signal);return await fn(own.signal);}finally{clearTimeout(timer);davLife.signal.removeEventListener('abort',abort);signal?.removeEventListener('abort',abort);}
 }
 const objectUrl=entry=>s3?base.href+s3KeyPath(entry.key):entry.key;
 function close(){if(closed)return;closed=true;davLife?.abort();generation++;entries.clear();folders=[];cursor='';range?.close();range=null;if(s3){auth.accessKey=auth.secretKey=auth.sessionToken='';}else auth.delete('authorization');}
 const check=signal=>{if(closed)throw Error('Remote library disconnected');signal?.throwIfAborted();};
 async function request(url,init,signal){check(signal);const response=await fetcher(url,{...options,...init,signal});try{check(signal);}catch(e){await response.body?.cancel().catch(()=>{});throw e;}return response;}
 async function requireStatus(response,status){if(response.status!==status){await response.body?.cancel().catch(()=>{});throw Error(`Remote library HTTP ${response.status}`);}return response;}
 function listInternal(args={},walk=null){return davOperation(args.signal,30000,signal=>listCore({...args,signal},walk));}
 async function listCore({folder=null,next=false,up=false,root:reset=false,signal}={},walk=null){
  check(signal);if(range)throw Error('Close remote reader before navigation');const gen=++generation;let trail=[...folders],target=current,pageCursor='';
  if([!!folder,!!next,!!up,!!reset].filter(Boolean).length>1)throw Error('Invalid navigation');
  if(reset){trail=[rootKey];target=rootKey;}else if(folder){const prior=walk?.get(folder);if(!(walk?prior:entries.has(folder))||!folder.folder)throw Error('Unknown remote folder');if(prior)trail=[...prior];target=folder.key;trail.push(target);}
  else if(up){if(trail.length>1)trail.pop();target=trail.at(-1);}
  else if(next){if(!cursor)throw Error('No further remote page');pageCursor=cursor;}
  let result;
  if(s3){const signed=await signS3List({bucket:base.href,prefix:target,cursor:pageCursor,credentials:auth,origin,signal});const r=await requireStatus(await request(signed.url,{method:'GET',headers:signed.headers},signal),200);result=parseS3List(await (await readBoundedBlob(r,maxListBytes,signal)).text(),target,parseXml);if(result.next&&result.next===pageCursor)throw Error('Repeated S3 page token');}
  else{const headers=new Headers(auth);headers.set('Depth','1');headers.set('Content-Type','application/xml; charset=utf-8');const body='<?xml version="1.0"?><propfind xmlns="DAV:"><prop><resourcetype/><getcontentlength/><getetag/></prop></propfind>';let response;try{response=await request(target,{method:'PROPFIND',headers,body},signal);}catch(error){if(!signal?.aborted&&error instanceof TypeError)throw new Error('WebDAV PROPFIND blocked: check CORS (OPTIONS, Authorization, Depth, Content-Type), HTTPS/TLS, redirects and network access',{cause:error});throw error;}const r=await requireStatus(response,207);let xml;try{xml=await (await readBoundedBlob(r,DAV_LIST_BYTES,signal)).text();}catch(e){if(!signal.aborted&&/exceeds transfer limit/.test(String(e?.message)))throw Error('WebDAV listing exceeds 32 MiB; use a smaller folder',{cause:e});throw e;}result=parseDavList(xml,target,origin,parseXml);}
  check(signal);if(gen!==generation)throw Error('Remote listing superseded');current=target;folders=trail;cursor=result.next;const rows=result.entries.map(e=>{const valid=!e.folder&&Number.isSafeInteger(e.size)&&e.size>0&&strongTag(e.etag),full=valid&&e.size<=sourceLimit(e.name),ranged=valid&&isRangeSource(e.name)&&e.size<=(s3?sourceLimit(e.name):remoteReadLimit(e.name));return Object.freeze({...e,readable:full||ranged,...(ranged&&!full?{fullReadable:false}:{})});});entries=new Set(rows);if(walk)for(const item of rows)if(item.folder)walk.set(item,[...trail]);
  return {entries:rows,hasNext:!!cursor,canUp:trail.length>1,path:s3?current:decode(new URL(current).pathname),trail:trail.slice(1),...(result.complete===false?{complete:false}:{})};
 }
 // A bounded scan can revisit only folder objects issued by this scan, never a saved route.
 function list(args){return listInternal(args);}
 function beginTraversal(){return createTraversal({check,generation:()=>generation,list:listInternal});}
 function read(entry,{signal}={}){return davOperation(signal,120000,active=>readCore(entry,{signal:active}));}
 async function readCore(entry,{signal}={}){
  check(signal);if(range||!entries.has(entry)||entry.folder||!entry.readable||entry.fullReadable===false)throw Error('Remote file cannot be read in full: size or strong ETag unavailable');const gen=generation;
  const url=objectUrl(entry);let headers=new Headers({'If-Match':entry.etag});
  if(s3)headers=await signS3({url,method:'GET',headers,credentials:auth,origin,signal});else for(const [k,v] of auth)headers.set(k,v);
  const response=await requireStatus(await request(url,{method:'GET',headers},signal),200);
  if(response.headers.get('etag')!==entry.etag){await response.body?.cancel().catch(()=>{});throw Error('Remote file changed or ETag not exposed; refresh the listing');}
  const blob=await readBoundedBlob(response,entry.size,signal);check(signal);if(gen!==generation||blob.size!==entry.size)throw Error('Remote file changed or listing superseded');return new File([blob],entry.name,{type:'application/octet-stream'});
 }
 // Full reads use a content hash for revision identity.
 // Keep the same cancellation/deadline across transfer, hash and token creation.
 function readStable(entry,{signal}={}){return davOperation(signal,120000,async active=>{
  const gen=generation,file=await readCore(entry,{signal:active}),hash=await hashBlob(file,active);check(active);const token=await remoteToken('snapshot',objectUrl(entry),hash,file.size,scope);check(active);if(gen!==generation||!entries.has(entry))throw Error('Remote listing superseded');return {file,token};
 });}
 // Disk transfer is intentionally separate from bounded in-memory reads.
 function diskEntry(entry,signal){check(signal);if(s3||range||!entries.has(entry)||entry.folder||!entry.readable||!isRangeSource(entry.name)||entry.size>remoteReadLimit(entry.name))throw Error('Remote disk transfer unavailable');}
 async function rangeIdentity(entry,{signal}={}){return davOperation(signal,60000,async active=>{
  diskEntry(entry,active);const gen=generation,url=objectUrl(entry),token=await remoteToken('range',url,entry.etag,entry.size,scope);
  const probe=createRangeReader({name:entry.name,size:entry.size,etag:entry.etag,token,cacheEnabled:false,request:async(start,end,s)=>{const headers=new Headers(auth);headers.set('If-Match',entry.etag);headers.set('Range',`bytes=${start}-${end-1}`);return request(url,{method:'GET',headers},s);}});
  try{await probe.readRange(0,1,active);diskEntry(entry,active);if(gen!==generation)throw Error('Remote listing superseded');return {token};}finally{probe.close();}
 });}
 async function checkpointIdentity(entry,{signal}={}){
  if(checkpointScope===null)throw Error('Persistent resume requires named WebDAV Basic authentication');
  await rangeIdentity(entry,{signal});diskEntry(entry,signal);
  return remoteToken('range',objectUrl(entry),entry.etag,entry.size,checkpointScope);
 }
 function streamTo(entry,write,{signal,onProgress=()=>{},startOffset=0}={}){return davOperation(signal,1800000,async active=>{
  diskEntry(entry,active);if(!Number.isSafeInteger(startOffset)||startOffset<0||startOffset>entry.size)throw Error('Invalid download offset');const gen=generation;let loaded=startOffset,retries=0;
  const ensureLive=()=>{diskEntry(entry,active);if(gen!==generation)throw Error('Remote listing superseded');};
  // Retry only a transport failure, never a failed write, integrity check,
  // cancelled operation, or clean EOF with the wrong length. The writer is
  // still open and loaded is the number of bytes actually committed to it.
  const retry=async error=>{ensureLive();if(!(error instanceof TypeError)||retries>=2||loaded===entry.size)throw error;const delay=250*2**retries++;await new Promise((resolve,reject)=>{const abort=()=>{clearTimeout(timer);reject(active.reason);};const timer=setTimeout(()=>{active.removeEventListener('abort',abort);resolve();},delay);active.addEventListener('abort',abort,{once:true});});ensureLive();};
  onProgress(loaded,entry.size);if(loaded===entry.size)return loaded;
  for(;;){ensureLive();const start=loaded,headers=new Headers(auth);headers.set('If-Match',entry.etag);if(start)headers.set('Range',`bytes=${start}-${entry.size-1}`);
   let response;try{response=await request(objectUrl(entry),{method:'GET',headers},active);}catch(error){await retry(error);continue;}
   await requireStatus(response,start?206:200);
   const length=response.headers.get('content-length'),encoding=response.headers.get('content-encoding'),rangeHeader=response.headers.get('content-range');
   if(response.headers.get('etag')!==entry.etag||length!==null&&Number(length)!==entry.size-start||encoding&&encoding.toLowerCase()!=='identity'||start&&rangeHeader!==`bytes ${start}-${entry.size-1}/${entry.size}`){await response.body?.cancel().catch(()=>{});throw Error('Remote file changed or encoded; refresh the listing');}
   const reader=response.body?.getReader();if(!reader)throw Error('Remote response body unavailable');
   const abort=()=>{void reader.cancel().catch(()=>{});};active.addEventListener('abort',abort,{once:true});let transportError;
   try{active.throwIfAborted();for(;;){let packet;try{packet=await reader.read();}catch(error){transportError=error;break;}ensureLive();const {done,value}=packet;if(done)break;if(loaded+value.byteLength>entry.size)throw Error('Remote file size changed');for(let at=0;at<value.byteLength;at+=1024**2){const part=value.subarray(at,at+1024**2);await write(part);ensureLive();loaded+=part.byteLength;onProgress(loaded,entry.size);}}}
   finally{active.removeEventListener('abort',abort);await reader.cancel().catch(()=>{});reader.releaseLock();}
   if(transportError){await retry(transportError);continue;}ensureLive();if(loaded!==entry.size)throw Error('Remote file size changed');return loaded;
  }
 });}
 async function openRange(entry,{signal}={}){
  check(signal);if(range||!entries.has(entry)||!entry.readable||!isRangeSource(entry.name))throw Error('Remote range source unavailable');
  const gen=generation,url=objectUrl(entry),token=await remoteToken('range',url,entry.etag,entry.size,scope);check(signal);if(gen!==generation||range)throw Error('Remote listing superseded');
  range=createRangeReader({name:entry.name,size:entry.size,etag:entry.etag,token,onClose:close,request:async(start,end,signal)=>{
   let headers=new Headers({'If-Match':entry.etag,'Range':`bytes=${start}-${end-1}`});
   if(s3)headers=await signS3({url,method:'GET',headers,credentials:auth,origin,signal});else for(const [k,v] of auth)headers.set(k,v);
   return request(url,{method:'GET',headers},signal);
  }});return range;
 }
 return Object.freeze({list,beginTraversal,read,readStable,openRange,close,supportsRange:true,...(!s3?{streamTo,rangeIdentity,...(checkpointScope!==null?{checkpointIdentity}:{})}:{})});
}
