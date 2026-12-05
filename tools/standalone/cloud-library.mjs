import {validatePickedIds} from './google-oauth.mjs';
import {cloudRequestOptions,validCloudId as validId,validCloudToken} from './cloud-request-policy.mjs';
import {createCloudChanges} from './cloud-changes.mjs';
import {createTraversal} from './remote-traversal.mjs';
// Read-only cloud folder navigation with an explicitly supplied, memory-only
// OAuth access token. No file mutation, shortcuts, shared-drive traversal or login.
import {readBoundedBlob} from './remote-crypto.mjs';
import {isDirectSource,sourceLimit,hashBlob} from './source-store.mjs';
import {remoteToken} from './remote-range.mjs';
import {opaqueUrl} from './cloud-storage.mjs';
const GOOGLE='https://www.googleapis.com/drive/v3/files',GRAPH='https://graph.microsoft.com/v1.0';
const enc=v=>{if(!validId(v))throw Error('Invalid cloud ID');return encodeURIComponent(v);};
const options={...cloudRequestOptions,method:'GET'};
const gFields='id,name,mimeType,size,version,parents,trashed,sha256Checksum,capabilities(canDownload)';
const mFields='id,name,size,eTag,folder,file,parentReference,remoteItem,deleted';
export function createCloudLibrary({provider,credentials={},identityScope=''},fetcher){
 const google=provider==='google';if(!google&&provider!=='onedrive')throw Error('Invalid cloud provider');let token=credentials.bearer;const expiresAt=credentials.expiresAt??null;if(expiresAt!==null&&(!Number.isSafeInteger(expiresAt)||expiresAt<=0))throw Error('Invalid cloud token lifetime');
 if(!validCloudToken(token)||typeof identityScope!=='string'||identityScope.length>128)throw Error('Invalid cloud access token or profile');
 const picked=google&&credentials.pickedIds!==undefined?validatePickedIds(credentials.pickedIds):null;
 let closed=false,root='',drive='',trail=[],names=[],current='',cursor='',rows=new Set(),generation=0;
 const life=new AbortController();
 const check=signal=>{if(closed)throw Error('Remote library disconnected');signal?.throwIfAborted();};
 const authorizationExpired=()=>!token||(expiresAt!==null&&Date.now()>=expiresAt-15000);
 const requireAuthorization=()=>{if(authorizationExpired()){token='';throw Error('Cloud library HTTP 401 (authorization expired; sign in again)');}};
 async function operation(signal,ms,fn){
  check(signal);const own=new AbortController(),abort=()=>own.abort(signal?.aborted?signal.reason:life.signal.reason);
  life.signal.addEventListener('abort',abort,{once:true});signal?.addEventListener('abort',abort,{once:true});const timer=setTimeout(()=>own.abort(new DOMException('Cloud storage request timed out','TimeoutError')),ms);
  try{check(signal);return await fn(own.signal);}finally{clearTimeout(timer);life.signal.removeEventListener('abort',abort);signal?.removeEventListener('abort',abort);}
 }
 async function request(url,signal,auth=true){check(signal);if(auth)requireAuthorization();const response=await fetcher(url,{...options,signal,...(auth?{headers:{Authorization:'Bearer '+token}}:{})});try{check(signal);if(response.status!==200){if(auth&&response.status===401)token='';throw Error(`Cloud library HTTP ${response.status}`);}}catch(e){await response.body?.cancel().catch(()=>{});throw e;}return response;}
 async function json(url,signal){return JSON.parse(await (await readBoundedBlob(await request(url,signal),4*1024**2,signal)).text());}
 function query(url,values){const u=new URL(url);for(const [k,v] of Object.entries(values))u.searchParams.set(k,v);return u.href;}
 const itemUrl=id=>google?`${GOOGLE}/${enc(id)}`:`${GRAPH}/drives/${enc(drive)}/items/${enc(id)}`;
 async function init(signal){if(root)return;if(picked){const about=await json(query('https://www.googleapis.com/drive/v3/about',{fields:'user(permissionId)'}),signal);if(!validId(about?.user?.permissionId))throw Error('Google account identity unavailable');root=about.user.permissionId;current=root;return;}const r=await json(google?query(GOOGLE+'/root',{fields:gFields}):query(GRAPH+'/me/drive/root',{'$select':mFields}),signal);if(!validId(r.id)||(google?r.mimeType!=='application/vnd.google-apps.folder'||r.trashed:!r.folder||!validId(r.parentReference?.driveId)))throw Error('Cloud root unavailable');root=r.id;drive=google?'':r.parentReference.driveId;current=root;}
 function entry(r,parent){if(!validId(r?.id)||typeof r.name!=='string'||!r.name||r.name.length>512||/[\\/\x00-\x1f\x7f]/.test(r.name)||r.trashed||r.deleted||r.remoteItem)return null;
  if(google?(!picked&&(!Array.isArray(r.parents)||!r.parents.includes(parent))):r.parentReference?.id!==parent||r.parentReference?.driveId!==drive)return null;
  const folder=google?r.mimeType==='application/vnd.google-apps.folder':!!r.folder;
  if(folder)return picked?null:{key:r.id,name:r.name,folder:true};
  if(!isDirectSource(r.name)||(google?String(r.mimeType).startsWith('application/vnd.google-apps.')||r.capabilities?.canDownload===false:!r.file))return null;
  const size=typeof r.size==='string'&&/^\d{1,12}$/.test(r.size)?Number(r.size):r.size,revision=google?r.version:r.eTag;
  return {key:r.id,name:r.name,folder:false,size:Number.isSafeInteger(size)?size:null,revision,readable:Number.isSafeInteger(size)&&size>0&&size<=sourceLimit(r.name)&&typeof revision==='string'&&revision.length<=512&&!!revision&&(google?/^\d+$/.test(revision):/^"[\x21\x23-\x7e]{1,510}"$/.test(revision)),parent};
 }
 function listInternal(args={},walk=null){return operation(args.signal,30000,signal=>listCore({...args,signal},walk));}
 async function listCore({folder=null,next=false,up=false,root:reset=false,signal}={},walk=null){
  check(signal);const gen=++generation;await init(signal);
  if(picked){if(folder||next||up)throw Error('Select files in Google Picker instead of navigating folders');const entries=[];let skipped=0;// Up to four metadata requests in parallel; preserve Picker order and
   // never publish a partial listing after one request fails.
   for(let i=0;i<picked.length;i+=4){check(signal);const batch=picked.slice(i,i+4);const results=await Promise.allSettled(batch.map(async id=>{const r=await json(query(itemUrl(id),{fields:gFields}),signal);if(r.id!==id)throw Error('Google file ID mismatch');return entry(r,root);}));check(signal);const failure=results.find(r=>r.status==='rejected');if(failure)throw failure.reason;for(const {value:e} of results){if(e?.readable)entries.push(Object.freeze(e));else skipped++;}}check(signal);if(gen!==generation)throw Error('Cloud listing superseded');rows=new Set(entries);return {entries,hasNext:false,canUp:false,path:'Google Drive · selected files',trail:[],skipped};}
  if([!!folder,!!next,!!up,!!reset].filter(Boolean).length>1)throw Error('Invalid navigation');let target=current,stack=[...trail],labels=[...names],page='';
  if(reset){stack=[];labels=[];target=root;}else if(folder){const prior=walk?.get(folder);if(!(walk?prior:rows.has(folder))||!folder.folder)throw Error('Unknown cloud folder');if(prior){stack=[...prior.stack];labels=[...prior.labels];}target=folder.key;stack.push(target);labels.push(folder.name);}else if(up){stack.pop();labels.pop();target=stack.at(-1)||root;}else if(next){if(!cursor)throw Error('No further cloud page');page=cursor;}
  const endpoint=google?GOOGLE:itemUrl(target)+'/children';let url;
  if(google){url=query(endpoint,{q:`'${target}' in parents and trashed = false`,fields:`nextPageToken,incompleteSearch,files(${gFields})`,pageSize:'100',...(page?{pageToken:page}:{})});}
  else if(page){const u=new URL(page);if(u.origin!=='https://graph.microsoft.com'||u.pathname!==new URL(endpoint).pathname||u.username||u.password||u.hash||u.href.length>8192)throw Error('Unexpected Graph next page URL');url=u.href;}
  else url=query(endpoint,{'$select':mFields,'$top':'100'});
  const result=await json(url,signal),items=google?result.files:result.value,nextPage=(google?result.nextPageToken:result['@odata.nextLink'])||'';
  if(!Array.isArray(items)||items.length>200||typeof nextPage!=='string'||nextPage.length>8192||nextPage&&nextPage===page)throw Error('Invalid cloud listing');
  const entries=items.map(r=>entry(r,target)).filter(Boolean).map(Object.freeze);if(new Set(entries.map(e=>e.key)).size!==entries.length)throw Error('Duplicate cloud listing item');
  check(signal);if(gen!==generation)throw Error('Cloud listing superseded');current=target;trail=stack;names=labels;cursor=nextPage;rows=new Set(entries);if(walk)for(const item of entries)if(item.folder)walk.set(item,{stack:[...stack],labels:[...labels]});return {entries,hasNext:!!cursor,canUp:stack.length>0,path:labels.length?'/'+labels.join('/'):'/',trail:[...stack],...(google&&result.incompleteSearch===true?{complete:false}:{})};
 }
 // A bounded scan can revisit only folder objects issued by this scan, never a saved route.
 function list(args){return listInternal(args);}
 function beginTraversal(){return createTraversal({check,generation:()=>generation,list:listInternal});}
 function readStable(item,{signal}={}){return operation(signal,120000,active=>readCore(item,{signal:active}));}
 async function readCore(item,{signal}={}){
  check(signal);if(!rows.has(item)||item.folder||!item.readable)throw Error('Cloud file unavailable');const gen=generation,url=itemUrl(item.key),fields=google?gFields:mFields+',@microsoft.graph.downloadUrl';
  const metadata=()=>json(query(url,google?{fields}:{'$select':fields}),signal);
  const verify=r=>{const e=entry(r,item.parent);if(!e||e.folder||!e.readable||e.key!==item.key||e.name!==item.name||e.size!==item.size||e.revision!==item.revision)throw Error('Cloud file changed; refresh the listing');};
  const before=await metadata();verify(before);const data=await request(google?query(url,{alt:'media'}):opaqueUrl(before['@microsoft.graph.downloadUrl'],'onedrive'),signal,google);
  const blob=await readBoundedBlob(data,item.size,signal);if(blob.size!==item.size)throw Error('Cloud file size changed');const file=new File([blob],item.name),hash=await hashBlob(file,signal);const after=await metadata();verify(after);
  if(google&&before.sha256Checksum&&(before.sha256Checksum!==hash||after.sha256Checksum!==hash))throw Error('Cloud checksum mismatch');check(signal);if(gen!==generation||!rows.has(item))throw Error('Cloud listing superseded');
  const stable=await remoteToken('snapshot',url,hash,file.size,JSON.stringify([identityScope,root,drive]));check(signal);if(gen!==generation)throw Error('Cloud listing superseded');return {file,token:stable};
 }
 async function changes(signal){if(picked)throw Error('Google Picker does not provide whole-drive change tracking');check(signal);await init(signal);return createCloudChanges({provider,root,drive,json,signal});}
 return Object.freeze({list,beginTraversal,authorizationExpired,accountIdentity:()=>root&&!closed?JSON.stringify([provider,root,drive]):null,async captureChangeMarker(signal){return operation(signal,30000,async active=>(await changes(active)).capture());},async checkChangeMarker(marker,signal){return operation(signal,30000,async active=>(await changes(active)).check(marker));},readStable,async read(item,opts){return (await readStable(item,opts)).file;},supportsRange:false,close(){if(closed)return;closed=true;life.abort();generation++;token='';rows.clear();trail=[];cursor='';}});
}
