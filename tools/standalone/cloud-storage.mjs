// Explicit, manual create-new and read-by-ID cloud adapters. No update/delete.
import {readBoundedBlob} from './remote-crypto.mjs';
export const CLOUD_MAX_BYTES=64*1024**2;
const options={mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'};
const google='https://www.googleapis.com',graph='https://graph.microsoft.com/v1.0';
const validId=id=>typeof id==='string'&&id!=='.'&&id!=='..'&&/^[A-Za-z0-9_!.\-]{1,512}$/.test(id);
function validToken(token){return typeof token==='string'&&token.length<=8192&&/^[A-Za-z0-9._~+/-]+=*$/.test(token);}
function checkedId(id){if(!validId(id))throw Error('Invalid cloud file ID');return encodeURIComponent(id);}
export function opaqueUrl(value,provider){
 const url=new URL(value);const allowed=provider==='google'?url.origin===google&&url.pathname==='/upload/drive/v3/files'&&url.searchParams.has('upload_id'):['1drv.com','onedrive.com','sharepoint.com','sharepoint-df.com','storage.live.com'].some(domain=>url.hostname===domain||url.hostname.endsWith('.'+domain));
 if(url.protocol!=='https:'||url.port||url.username||url.password||url.hash||!allowed)throw Error('Unexpected cloud session or download endpoint');return url.href;
}
async function json(response,signal){return JSON.parse(await (await readBoundedBlob(response,1024**2,signal)).text());}
async function expect(response,statuses){if(!statuses.includes(response.status)){await response.body?.cancel().catch(()=>{});throw Error(`Cloud storage HTTP ${response.status}`);}return response;}
function fileId(result){if(!validId(result?.id))throw Error('Cloud storage returned no valid file ID');return result.id;}
export async function cloudTransfer({provider,method,token,id='',body,signal},fetcher){
 if(!['google','onedrive'].includes(provider)||!['GET','PUT'].includes(method)||!validToken(token)||method==='GET'&&(body||!validId(id))||method==='PUT'&&(id||!(body instanceof Blob)||body.size<=0||body.size>CLOUD_MAX_BYTES))throw Error('Invalid cloud backup request');
 const request=(url,init)=>{signal?.throwIfAborted();return fetcher(url,{...options,...init,signal});};
 const auth={Authorization:'Bearer '+token};
 if(method==='GET'){
  if(provider==='google')return expect(await request(`${google}/drive/v3/files/${checkedId(id)}?alt=media`,{method:'GET',headers:auth}),[200]);
  const meta=await json(await expect(await request(`${graph}/me/drive/items/${checkedId(id)}?$select=id,size,@microsoft.graph.downloadUrl`,{method:'GET',headers:auth}),[200]),signal);
  if(meta.id!==id||!Number.isSafeInteger(meta.size)||meta.size<=0||meta.size>CLOUD_MAX_BYTES)throw Error('Invalid or oversized OneDrive backup');
  // Preauthenticated URL: never attach the OAuth token to the data host.
  return expect(await request(opaqueUrl(meta['@microsoft.graph.downloadUrl'],'onedrive'),{method:'GET'}),[200]);
 }
 const name=`munloom-${new Date().toISOString().slice(0,10)}-${crypto.randomUUID()}.munloom-portable`;
 if(provider==='google'){
  const start=await expect(await request(`${google}/upload/drive/v3/files?uploadType=resumable&fields=id`,{method:'POST',headers:{...auth,'Content-Type':'application/json','X-Upload-Content-Type':'application/octet-stream','X-Upload-Content-Length':String(body.size)},body:JSON.stringify({name,mimeType:'application/octet-stream'})}),[200,201]);
  const upload=opaqueUrl(start.headers.get('location'),'google');await start.body?.cancel().catch(()=>{});
  // This is a create session, not files.update; existing files are not replaced.
  return fileId(await json(await expect(await request(upload,{method:'PUT',headers:{...auth,'Content-Type':'application/octet-stream','Content-Range':`bytes 0-${body.size-1}/${body.size}`},body}),[200,201]),signal));
 }
 const start=await json(await expect(await request(`${graph}/me/drive/root:/${encodeURIComponent(name)}:/createUploadSession`,{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({item:{'@microsoft.graph.conflictBehavior':'fail',name}})}),[200,201]),signal);
 const upload=opaqueUrl(start.uploadUrl,'onedrive'),chunk=10*1024**2; // multiple of 320 KiB
 for(let offset=0;offset<body.size;offset+=chunk){const end=Math.min(offset+chunk,body.size),last=end===body.size;
  const response=await expect(await request(upload,{method:'PUT',headers:{'Content-Type':'application/octet-stream','Content-Range':`bytes ${offset}-${end-1}/${body.size}`},body:body.slice(offset,end)}),last?[200,201]:[202]);
  const result=await json(response,signal);if(last)return fileId(result);if(!Array.isArray(result.nextExpectedRanges)||result.nextExpectedRanges.length!==1||result.nextExpectedRanges[0]!==`${end}-`)throw Error('Unexpected cloud upload range; create a new backup rather than retrying blindly');
 }
 throw Error('Incomplete cloud upload');
}
