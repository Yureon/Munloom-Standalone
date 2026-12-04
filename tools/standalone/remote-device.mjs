import {validateS3Credentials} from './s3-storage.mjs';
import {normalizeProfile} from './remote-profiles.mjs';
const DB='munloom-remote-device-v1',enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const supported=new Set(['dav-basic','dav-bearer','s3']);
export const supportsDeviceCredential=kind=>supported.has(kind);
export function profileBinding(p,origin,base){const n=normalizeProfile(p,origin);return JSON.stringify([origin,base,n.id,n.provider,n.endpoint,n.prefix,n.region,n.scope]);}
function credentialsFor(p,c){
 if(!supported.has(p.provider)||!c||typeof c!=='object')throw Error('Device credential type unavailable');
 const field=(v,max)=>{if(typeof v!=='string'||v.length>max||/[\x00-\x1f\x7f]/.test(v))throw Error('Invalid device credential');return v;};
 if(p.provider==='s3'){if(c.sessionToken)throw Error('Temporary S3 session credentials cannot be remembered');const accessKey=field(c.accessKey,1024),secretKey=field(c.secretKey,4096);if(!accessKey||!secretKey||c.region!==p.region)throw Error('Invalid S3 credential');return validateS3Credentials({region:p.region,accessKey,secretKey,sessionToken:''});}
 if(p.provider==='dav-bearer'){const bearer=field(c.bearer,4096);if(!/^[A-Za-z0-9._~+/-]+=*$/.test(bearer))throw Error('Invalid bearer credential');return {bearer};}
 const username=field(c.username??'',1024),password=field(c.password??'',4096);if(username.includes(':'))throw Error('Invalid Basic credential');return {username,password};
}
// One record per deployment path. CryptoKey is non-extractable but an active
// same-origin script can still decrypt; this is NOT an OS credential vault.
async function database(){return new Promise((resolve,reject)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>r.result.createObjectStore('device');r.onerror=()=>reject(Error('Device credential storage unavailable'));r.onblocked=()=>reject(Error('Device credential storage blocked'));r.onsuccess=()=>resolve(r.result);});}
async function io(key,mode,operation){const db=await database();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('device',mode),req=operation(tx.objectStore('device'),key);tx.oncomplete=()=>resolve(req.result);tx.onabort=tx.onerror=()=>reject(Error('Device credential storage failed'));});}finally{db.close();}}
function retiredCredential(record,origin,base){
 if(record?.version!==1||typeof record.binding!=='string')return false;
 try{const binding=JSON.parse(record.binding);return Array.isArray(binding)&&binding.length===8&&binding[0]===origin&&binding[1]===base&&binding[2]===record.id&&binding[3]==='dav-gateway';}catch{return false;}
}
async function removeMatching(key,match){const db=await database();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('device','readwrite'),s=tx.objectStore('device'),r=s.get(key);let removed=false;r.onsuccess=()=>{if(match(r.result)){s.delete(key);removed=true;}};tx.oncomplete=()=>resolve(removed);tx.onabort=tx.onerror=()=>reject(Error('Device credential cleanup failed'));});}finally{db.close();}}
export function createDeviceCredentials({origin=location.origin,base=new URL('.',location.href).pathname,backend={get:k=>io(k,'readonly',(s,k)=>s.get(k)),put:(k,v)=>io(k,'readwrite',(s,k)=>s.put(v,k)),remove:k=>io(k,'readwrite',(s,k)=>s.delete(k)),removeMatching}}={}){
 const slot=JSON.stringify([origin,base]);
 return {
  async purgeRetired(){return typeof backend.removeMatching==='function'?backend.removeMatching(slot,r=>retiredCredential(r,origin,base)):false;},
  async peek(){const r=await backend.get(slot);return r?.version===1&&typeof r.id==='string'?r.id:null;},
  async save(p,c,{signal}={}){const binding=profileBinding(p,origin,base),plain=enc.encode(JSON.stringify(credentialsFor(p,c)));try{signal?.throwIfAborted();const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']),iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(binding)},key,plain);signal?.throwIfAborted();await backend.put(slot,{version:1,id:p.id,binding,key,iv,cipher});}finally{plain.fill(0);}},
  async load(p,{signal}={}){const r=await backend.get(slot),binding=profileBinding(p,origin,base);if(!r||r.version!==1||r.id!==p.id||r.binding!==binding||!supportsDeviceCredential(p.provider))return null;if(r.key?.extractable!==false||r.key?.algorithm?.name!=='AES-GCM'||r.iv?.byteLength!==12||!(r.cipher instanceof ArrayBuffer)||r.cipher.byteLength>32768)throw Error('Invalid encrypted device credential');signal?.throwIfAborted();let plain;try{plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:r.iv,additionalData:enc.encode(binding)},r.key,r.cipher));signal?.throwIfAborted();return credentialsFor(p,JSON.parse(dec.decode(plain)));}finally{plain?.fill(0);}},
  async forget(id){if(id&&typeof backend.removeMatching==='function'){await backend.removeMatching(slot,r=>r?.id===id);return;}if(id&&(await backend.get(slot))?.id!==id)return;await backend.remove(slot);}
 };
}
export function localEndpoint(value){try{const h=new URL(value).hostname.toLowerCase();if(h==='localhost'||h.endsWith('.localhost')||h.endsWith('.local')||h==='[::1]')return true;if(/^\[(?:f[cd]|fe[89ab])/i.test(h))return true;const a=h.split('.');if(a.length!==4||!a.every(x=>/^\d+$/.test(x)))return false;const [x,y]=a.map(Number);return x===10||x===127||x===192&&y===168||x===172&&y>=16&&y<=31||x===169&&y===254||x===100&&y>=64&&y<=127;}catch{return false;}}
export async function localPermission(permissions=globalThis.navigator?.permissions,endpoint=''){if(!permissions?.query)return 'unknown';const host=endpoint?new URL(endpoint).hostname:'';const loopback=host==='localhost'||host.endsWith('.localhost')||host==='[::1]'||host.startsWith('127.');for(const name of [loopback?'loopback-network':'local-network','local-network-access'])try{const state=(await permissions.query({name})).state;if(['granted','denied','prompt'].includes(state))return state;}catch{}return 'unknown';}
// Only retry an initial, idempotent listing after an explicit transient HTTP
// failure. No automatic retries for denied permissions, credentials or files.
export async function initialListing(fn,signal,{delay=350}={}){try{return await fn();}catch(e){if(signal?.aborted||!/^.*HTTP (502|503|504)(?:\b|$)/.test(String(e?.message)))throw e;await new Promise((resolve,reject)=>{const abort=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(signal.reason);};const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},delay);signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();});signal?.throwIfAborted();return fn();}}
