// Immutable named split objects in a user-selected existing cloud folder.
// The synthetic directory is an internal addressing convention, never fetched.
import {opaqueUrl} from './cloud-storage.mjs';
import {readBoundedBlob,ENCRYPTION_OVERHEAD} from './remote-crypto.mjs';
export const CLOUD_SPLIT_DIRECTORY='https://munloom-cloud-split.invalid/';
const G='https://www.googleapis.com',M='https://graph.microsoft.com/v1.0';
const idOK=x=>typeof x==='string'&&x!=='.'&&x!=='..'&&/^[A-Za-z0-9_!.\-]{1,512}$(?![\s\S])/.test(x);
const tokenOK=x=>typeof x==='string'&&x.length<=8192&&/^[A-Za-z0-9._~+/-]+=*$(?![\s\S])/.test(x);
const nameOK=x=>/^[a-f0-9]{64}(?:\.munloom-set|\.[0-9]{4}\.munloom-part)$(?![\s\S])/.test(x);
const maxSize=name=>(name.endsWith('.munloom-set')?2:128)*1024**2+ENCRYPTION_OVERHEAD;
const options={mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'};
const close=async r=>{await r.body?.cancel().catch(()=>{});};
const httpError=status=>Object.assign(Error(`Cloud split storage HTTP ${status}`),{status});
const enc=encodeURIComponent;
export function createCloudSplitAdapter({provider,folderId,token},fetcher){
 if(!['google','onedrive'].includes(provider)||!idOK(folderId)||folderId==='root'||!tokenOK(token)||typeof fetcher!=='function')throw Error('Invalid cloud split credentials or folder ID');
 const auth={Authorization:'Bearer '+token},allocated=new Map();let verifiedFolder=false,busy=false;
 const req=(url,init,signal)=>{signal?.throwIfAborted();return fetcher(url,{...options,...init,signal});};
 async function expect(response,allowed){if(!allowed.includes(response.status)){await close(response);throw httpError(response.status);}return response;}
 async function json(r,signal){return JSON.parse(await (await readBoundedBlob(r,1024**2,signal)).text());}
 async function getJson(url,signal,{missing=false}={}){const r=await req(url,{method:'GET',headers:auth},signal);if(missing&&r.status===404){await close(r);return null;}return json(await expect(r,[200]),signal);}
 async function folder(signal){if(verifiedFolder)return;const row=await getJson(provider==='google'?`${G}/drive/v3/files/${enc(folderId)}?fields=id,mimeType,trashed`:`${M}/me/drive/items/${enc(folderId)}?$select=id,folder`,signal);if(row?.id!==folderId||(provider==='google'?row.mimeType!=='application/vnd.google-apps.folder'||row.trashed!==false:!row.folder))throw Error('Select an existing cloud folder ID');verifiedFolder=true;}
 function googleFile(row,name){if(!idOK(row?.id)||row.name!==name||row.trashed!==false||row.mimeType!=='application/octet-stream'||!Array.isArray(row.parents)||row.parents.length!==1||row.parents[0]!==folderId||typeof row.size!=='string'||!/^\d+$/.test(row.size)||!Number.isSafeInteger(Number(row.size))||Number(row.size)<1||Number(row.size)>maxSize(name))throw Error('Invalid cloud split file metadata');return row;}
 async function lookup(name,signal){
  if(provider==='onedrive'){
   const row=await getJson(`${M}/me/drive/items/${enc(folderId)}:/${enc(name)}?$select=id,name,size,file,parentReference,@microsoft.graph.downloadUrl`,signal,{missing:true});if(!row)return null;
   if(!idOK(row.id)||row.name!==name||!row.file||row.parentReference?.id!==folderId||!Number.isSafeInteger(row.size)||row.size<1||row.size>maxSize(name))throw Error('Invalid cloud split file metadata');return row;
  }
  const fields='id,name,size,mimeType,parents,trashed',query=new URLSearchParams({q:`'${folderId}' in parents and name = '${name}' and trashed = false`,fields:`nextPageToken,incompleteSearch,files(${fields})`,pageSize:'100',corpora:'user',spaces:'drive'});
  let found=null;const seen=new Set();for(let i=0;i<8;i++){
   const r=await getJson(`${G}/drive/v3/files?${query}`,signal);if(!Array.isArray(r?.files)||r.incompleteSearch===true)throw Error('Incomplete Google split file lookup');
   for(const row of r.files){if(found)throw Error('Duplicate Google split object name; resolve manually');found=googleFile(row,name);}
   if(!r.nextPageToken){
    // A successful create may not be visible in name search yet. Check the
    // reserved ID too, so a response loss cannot allocate another file ID.
    const reserved=allocated.get(name);if(reserved&&(!found||found.id!==reserved)){const own=await getJson(`${G}/drive/v3/files/${enc(reserved)}?fields=${fields}`,signal,{missing:true});if(own){if(found)throw Error('Duplicate Google split object name; resolve manually');found=googleFile(own,name);}}
    return found;
   }
   if(typeof r.nextPageToken!=='string'||r.nextPageToken.length>8192||seen.has(r.nextPageToken))throw Error('Invalid Google split file pagination');seen.add(r.nextPageToken);query.set('pageToken',r.nextPageToken);
  }throw Error('Google split file lookup exceeds page limit');
 }
 async function create(name,body,signal){
  if(provider==='google'){
   let id=allocated.get(name);if(!id){if(allocated.size>=2049)throw Error('Cloud split allocation limit reached');const result=await getJson(`${G}/drive/v3/files/generateIds?count=1&space=drive&type=files`,signal);if(!Array.isArray(result?.ids)||result.ids.length!==1||!idOK(result.ids[0]))throw Error('Invalid Google generated file ID');id=result.ids[0];allocated.set(name,id);}
   const start=await req(`${G}/upload/drive/v3/files?uploadType=resumable&fields=id`,{method:'POST',headers:{...auth,'Content-Type':'application/json','X-Upload-Content-Type':'application/octet-stream','X-Upload-Content-Length':String(body.size)},body:JSON.stringify({id,name,parents:[folderId],mimeType:'application/octet-stream'})},signal);
   if(start.status===409||start.status===412){await close(start);return 412;}await expect(start,[200,201]);let upload;try{upload=opaqueUrl(start.headers.get('location'),'google');}finally{await close(start);}
   const r=await req(upload,{method:'PUT',headers:{...auth,'Content-Type':'application/octet-stream','Content-Range':`bytes 0-${body.size-1}/${body.size}`},body},signal);
   if(r.status===409||r.status===412){await close(r);return 412;}const result=await json(await expect(r,[200,201]),signal);if(result.id!==id)throw Error('Unexpected Google created file ID');return 201;
  }
  const start=await req(`${M}/me/drive/items/${enc(folderId)}:/${enc(name)}:/createUploadSession`,{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({item:{'@microsoft.graph.conflictBehavior':'fail',name}})},signal);
  if([409,412].includes(start.status)){await close(start);return 412;}const session=await json(await expect(start,[200,201]),signal);const upload=opaqueUrl(session.uploadUrl,'onedrive'),chunk=10*1024**2;
  for(let offset=0;offset<body.size;offset+=chunk){const end=Math.min(offset+chunk,body.size),last=end===body.size;const r=await req(upload,{method:'PUT',headers:{'Content-Type':'application/octet-stream','Content-Range':`bytes ${offset}-${end-1}/${body.size}`},body:body.slice(offset,end)},signal);
   if([409,412].includes(r.status)){await close(r);return 412;}const result=await json(await expect(r,last?[200,201]:[202]),signal);if(last){if(!idOK(result.id)||result.name!==name||result.size!==body.size)throw Error('Invalid OneDrive created file metadata');return 201;}if(!Array.isArray(result.nextExpectedRanges)||result.nextExpectedRanges.length!==1||result.nextExpectedRanges[0]!==`${end}-`)throw Error('Unexpected OneDrive upload range');
  }throw Error('Incomplete OneDrive split upload');
 }
 return async function transfer({url,method,body,signal}){
  const name=typeof url==='string'&&url.startsWith(CLOUD_SPLIT_DIRECTORY)?url.slice(CLOUD_SPLIT_DIRECTORY.length):'';
  if(!nameOK(name)||!['GET','PUT'].includes(method)||(method==='GET'?body!=null:!(body instanceof Blob)||body.size<1||body.size>maxSize(name)))throw Error('Invalid cloud split request');
  if(busy)throw Error('Cloud split request already active');busy=true;try{
  await folder(signal);const row=await lookup(name,signal);
  if(method==='GET'){
   if(!row)return new Response(null,{status:404});
   const result=await req(provider==='google'?`${G}/drive/v3/files/${enc(row.id)}?alt=media`:opaqueUrl(row['@microsoft.graph.downloadUrl'],'onedrive'),provider==='google'?{method:'GET',headers:auth}:{method:'GET'},signal);
   // A disappearance after metadata lookup is not the same as a confirmed
   // absent name. Fail rather than automatically creating on a stale lookup.
   return expect(result,[200]);
  }
  if(row)return new Response(null,{status:412});const status=await create(name,body,signal);return new Response(null,{status});
  }finally{busy=false;}
 };
}
