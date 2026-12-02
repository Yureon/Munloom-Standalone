import {validCloudId as idOK} from './cloud-request-policy.mjs';
// Bounded change-feed hints. Only complete, classifiable file and folder changes can
// trigger targeted authenticated folder refresh; ambiguous feeds fall back.
// Cursor metadata is not an OAuth credential or a file access capability.
const GOOGLE='https://www.googleapis.com/drive/v3',GRAPH='https://graph.microsoft.com/v1.0';
const tokenOK=v=>typeof v==='string'&&v.length>0&&v.length<=4096&&!/[\x00-\x1f\x7f]/.test(v);
const query=(url,params)=>{const u=new URL(url);for(const [k,v] of Object.entries(params))u.searchParams.set(k,v);return u.href;};
export function normalizeChangeMarker(value,provider){if(!['google','onedrive'].includes(provider)||value?.provider!==provider||typeof value.account!=='string'||!/^[a-f0-9]{64}$/.test(value.account)||!tokenOK(value.cursor))throw Error('Invalid cloud change checkpoint');return {provider,account:value.account,cursor:value.cursor};}
export function createCloudChanges({provider,root,drive,json,signal}){
 if(!idOK(root)||!['google','onedrive'].includes(provider)||provider==='onedrive'&&!idOK(drive))throw Error('Invalid cloud change root');
 const google=provider==='google',endpoint=google?GOOGLE+'/changes':`${GRAPH}/drives/${encodeURIComponent(drive)}/root/delta`;
 async function account(){signal?.throwIfAborted();const id=google?(await json(GOOGLE+'/about?fields=user(permissionId)',signal))?.user?.permissionId:drive;if(!idOK(id))throw Error('Cloud change account unavailable');const bytes=new TextEncoder().encode(JSON.stringify([provider,id,root,drive]));return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');}
 // Accept only the same HTTPS endpoint and one opaque token. Never follow
 // arbitrary next/delta URLs supplied by storage or an untrusted response.
 function graphCursor(link){const u=new URL(link),path=new URL(endpoint).pathname;if(u.origin!=='https://graph.microsoft.com'||u.username||u.password||u.hash||u.href.length>16384)throw Error('Unexpected cloud delta endpoint');let value;
  if(u.pathname===path){if([...u.searchParams].length===1&&u.searchParams.has('token'))value=u.searchParams.get('token');else{const match=/^\?\(token=(?:'|%27)(.*)(?:'|%27)\)$/.exec(u.search);if(match)value=decodeURIComponent(match[1]);}}
  else if(!u.search&&u.pathname.startsWith(path+'(token=')&&u.pathname.endsWith(')')){let part=u.pathname.slice(path.length+7,-1);if(/^('.*'|%27.*%27)$/.test(part))part=part.startsWith("'")?part.slice(1,-1):part.slice(3,-3);value=decodeURIComponent(part);}
  if(!tokenOK(value)||value==='latest')throw Error('Unexpected cloud delta token');return value;
 }
 async function capture(){const key=await account();let cursor;if(google){cursor=(await json(GOOGLE+'/changes/startPageToken',signal))?.startPageToken;}else{const r=await json(query(endpoint,{token:'latest'}),signal);if(!Array.isArray(r.value)||r.value.length||r['@odata.nextLink'])throw Error('Incomplete cloud delta checkpoint');cursor=graphCursor(r['@odata.deltaLink']);}signal?.throwIfAborted();return normalizeChangeMarker({provider,account:key,cursor},provider);}
 // Feed metadata only selects folders to re-list. It never creates a row
 // or grants access. Foreign drives, ambiguous/deleted IDs
 // and unsupported feed shapes are resolved by a full sweep instead.
 function hint(row){
  const id=google?row?.fileId:row?.id;if(!idOK(id))return null;
  if(google&&row.removed===true||!google&&row.deleted&&typeof row.deleted==='object')return {id,removed:true};
  if(google){const f=row.file;if(!f||f.id!==id||typeof f.mimeType!=='string'||(f.mimeType.startsWith('application/vnd.google-apps.')&&f.mimeType!=='application/vnd.google-apps.folder')||!Array.isArray(f.parents)||f.parents.length!==1||!idOK(f.parents[0])||f.trashed!==false)return null;return {id,parent:f.parents[0],...(f.mimeType==='application/vnd.google-apps.folder'?{folder:true}:{})};}
  if((!row.file&&!row.folder)||(row.file&&row.folder)||row.remoteItem||row.parentReference?.driveId!==drive||!idOK(row.parentReference.id))return null;return {id,parent:row.parentReference.id,...(row.folder?{folder:true}:{})};
 }
 async function check(marker){const m=normalizeChangeMarker(marker,provider),key=await account();if(key!==m.account)return null;
  let page=m.cursor;const seen=new Set(),changes=new Map();
  for(let i=0;i<8;i++){
   signal?.throwIfAborted();if(seen.has(page))return null;seen.add(page);
   const r=await json(google?query(endpoint,{pageToken:page,spaces:'drive',includeRemoved:'true',pageSize:'100',fields:'nextPageToken,newStartPageToken,changes(fileId,removed,file(id,mimeType,parents,trashed))'}):query(endpoint,{token:page}),signal);
   const rows=google?r.changes:r.value;if(!Array.isArray(rows)||rows.length>32)return null;
   for(const row of rows){const h=hint(row);if(!h||changes.has(h.id)||changes.size>=32)return null;changes.set(h.id,h);}
   const next=google?r.nextPageToken:r['@odata.nextLink'];if(next){if(google?r.newStartPageToken:r['@odata.deltaLink'])return null;page=google?next:graphCursor(next);if(!tokenOK(page))return null;continue;}
   const cursor=google?r.newStartPageToken:graphCursor(r['@odata.deltaLink']);
   signal?.throwIfAborted();const nextMarker=normalizeChangeMarker({provider,account:key,cursor},provider);
   return changes.size?{marker:nextMarker,root,changes:[...changes.values()]}:nextMarker;
  }return null;
 }
 return {capture,check};
}
