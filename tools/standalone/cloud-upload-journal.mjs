import {validCloudId as validId} from './cloud-request-policy.mjs';
// One sealed, opt-in checkpoint for the currently uploading encrypted object.
// The session capability is encrypted under the user-supplied backup passphrase;
// the wire body is already an authenticated encrypted backup. No OAuth token,
// plaintext URL, passphrase or plaintext backup bytes enter this record.
import {encryptBackup,decryptBackup,ENCRYPTION_OVERHEAD} from './remote-crypto.mjs';
import {hashBlob} from './source-store.mjs';
import {opaqueUrl} from './cloud-storage.mjs';
const HEX=/^[a-f0-9]{64}$/,NAME=/^[a-f0-9]{64}(?:\.munloom-set|\.[0-9]{4}\.munloom-part)$/;
const encryptedWire=async wire=>(await wire.slice(0,20).text()).startsWith('MUNLOOM-ENCRYPTED/1\n');
export const UPLOAD_META_MAX=32768,UPLOAD_WIRE_MAX=128*1024**2+ENCRYPTION_OVERHEAD;
export function validUploadRecord(row){return !!row&&Object.keys(row).length===2&&row.sealed instanceof Blob&&row.sealed.size>ENCRYPTION_OVERHEAD&&row.sealed.size<=UPLOAD_META_MAX&&row.wire instanceof Blob&&row.wire.size>ENCRYPTION_OVERHEAD&&row.wire.size<=UPLOAD_WIRE_MAX;}
// Own the bytes before replacing/deleting a persisted upload record. In
// particular a WebKit IDB Blob may still refer to the record's backing file.
export async function ownUploadWire(wire,signal){
 if(!(wire instanceof Blob)||wire.size<=ENCRYPTION_OVERHEAD||wire.size>UPLOAD_WIRE_MAX)throw Error('Invalid encrypted upload wire');
 const parts=[];for(let start=0;start<wire.size;start+=1024*1024){
  signal?.throwIfAborted();const end=Math.min(wire.size,start+1024*1024),bytes=await wire.slice(start,end).arrayBuffer();
  signal?.throwIfAborted();if(bytes.byteLength!==end-start)throw Error('Encrypted upload wire length changed');parts.push(bytes);
 }
 return new Blob(parts,{type:wire.type});
}
export async function createCloudUploadJournal({storage,set,target,passphrase,provider,expected,signal}){
 if(!HEX.test(set)||!HEX.test(target)||!['google','onedrive'].includes(provider)||typeof passphrase!=='string'||passphrase.length<12||passphrase.length>1024||!(expected instanceof Map))throw Error('Invalid encrypted upload checkpoint binding');
 const matches=(name,rawHash,wire)=>{const e=expected.get(name);return NAME.test(name)&&name.startsWith(set+'.')&&HEX.test(rawHash)&&e?.rawHash===rawHash&&wire instanceof Blob&&wire.size===e.size+ENCRYPTION_OVERHEAD&&wire.size<=UPLOAD_WIRE_MAX;};
 let active=null;const saved=await storage.read();signal?.throwIfAborted();
 if(saved){
  if(!validUploadRecord(saved))throw Error('Invalid encrypted upload checkpoint');
  let meta;try{meta=JSON.parse(await (await decryptBackup(saved.sealed,passphrase,{maxBytes:UPLOAD_META_MAX,signal})).text());}catch(e){signal?.throwIfAborted();throw Error('Cannot unlock encrypted upload checkpoint');}
  if(meta?.version!==1||meta.set!==set||meta.target!==target||meta.provider!==provider||!matches(meta.name,meta.rawHash,saved.wire)||!HEX.test(meta.wireHash)||provider==='google'&&!validId(meta.id)||provider==='onedrive'&&meta.id!==null)throw Error('Encrypted upload checkpoint does not match this backup');
  let upload;try{upload=opaqueUrl(meta.upload,provider);}catch{throw Error('Invalid saved upload endpoint');}
  const wire=await ownUploadWire(saved.wire,signal);
  if(!await encryptedWire(wire)||await hashBlob(wire,signal)!==meta.wireHash)throw Error('Encrypted upload checkpoint does not match this backup');
  active=Object.freeze({name:meta.name,id:meta.id,upload,wire,rawHash:meta.rawHash,wireHash:meta.wireHash});
 }
 return {
  get current(){return active;},
  body(name,rawHash){return active?.name===name&&active.rawHash===rawHash?active.wire:null;},
  async save({name,id=null,upload,wire,rawHash}){
   signal?.throwIfAborted();if(active||!matches(name,rawHash,wire)||!await encryptedWire(wire)||provider==='google'&&!validId(id)||provider==='onedrive'&&id!==null)throw Error('Unverified or unfinished upload checkpoint');
   upload=opaqueUrl(upload,provider);const wireHash=await hashBlob(wire,signal),meta={version:1,set,target,provider,name,id,upload,rawHash,wireHash};
   const sealed=await encryptBackup(new Blob([JSON.stringify(meta)]),passphrase,{maxBytes:UPLOAD_META_MAX,signal});signal?.throwIfAborted();await storage.save({sealed,wire});active=Object.freeze({name,id,upload,wire,rawHash,wireHash});signal?.throwIfAborted();
  },
  get canReplace(){return typeof storage.replace==='function';},
  async replace(old,upload){
   signal?.throwIfAborted();if(!old||old!==active||typeof storage.replace!=='function')throw Error('Upload checkpoint changed or cannot be replaced');
   upload=opaqueUrl(upload,provider);if(upload===old.upload)throw Error('Replacement upload endpoint did not change');
   const {name,id,wire,rawHash,wireHash}=old;
   const meta={version:1,set,target,provider,name,id,upload,rawHash,wireHash};
   const sealed=await encryptBackup(new Blob([JSON.stringify(meta)]),passphrase,{maxBytes:UPLOAD_META_MAX,signal});signal?.throwIfAborted();
   // The caller holds the checkpoint Web Lock. Replace the sealed capability
   // in one transaction; a failed write must retain the previous record.
   if(active!==old)throw Error('Upload checkpoint changed');await storage.replace({sealed,wire});active=Object.freeze({name,id,upload,wire,rawHash,wireHash});signal?.throwIfAborted();
  },
  async verified(name){if(active?.name!==name)return;await storage.clear();active=null;}
 };
}
