// Versioned authenticated envelope; PBKDF2-SHA256 600k, AES-256-GCM.
// The entire bounded snapshot is encrypted before any network transmission.
const magic=new TextEncoder().encode('MUNLOOM-ENCRYPTED/1\n');
const headerSize=magic.length+16+12,tagSize=16;
export const ENCRYPTION_OVERHEAD=headerSize+tagSize;
const iterations=600000;
function passBytes(passphrase){if(typeof passphrase!=='string'||passphrase.length<12||passphrase.length>1024)throw Error('Use an encryption passphrase of 12–1024 characters');return new TextEncoder().encode(passphrase);}
async function derive(passphrase,salt){const bytes=passBytes(passphrase);try{const material=await crypto.subtle.importKey('raw',bytes,'PBKDF2',false,['deriveKey']);return await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}finally{bytes.fill(0);}}
export async function encryptBackup(blob,passphrase,{maxBytes,signal}={}){
 if(!(blob instanceof Blob)||!Number.isSafeInteger(maxBytes)||blob.size<=0||blob.size+ENCRYPTION_OVERHEAD>maxBytes)throw Error('Encrypted backup exceeds transfer limit');
 signal?.throwIfAborted();const header=new Uint8Array(headerSize);header.set(magic);header.set(crypto.getRandomValues(new Uint8Array(28)),magic.length);const salt=header.slice(magic.length,magic.length+16),iv=header.slice(-12),key=await derive(passphrase,salt);signal?.throwIfAborted();
 const plain=new Uint8Array(await blob.arrayBuffer());try{const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:header,tagLength:128},key,plain);signal?.throwIfAborted();return new Blob([header,cipher],{type:'application/octet-stream'});}finally{plain.fill(0);}
}
export async function decryptBackup(blob,passphrase,{maxBytes,signal}={}){
 if(!(blob instanceof Blob)||!Number.isSafeInteger(maxBytes)||blob.size<=ENCRYPTION_OVERHEAD||blob.size>maxBytes)throw Error('Invalid encrypted backup size');
 signal?.throwIfAborted();const header=new Uint8Array(await blob.slice(0,headerSize).arrayBuffer());if(!magic.every((v,i)=>header[i]===v))throw Error('Encrypted backup expected; plaintext fallback refused');
 const key=await derive(passphrase,header.slice(magic.length,magic.length+16));signal?.throwIfAborted();let plain;try{plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:header.slice(-12),additionalData:header,tagLength:128},key,await blob.slice(headerSize).arrayBuffer());}catch{throw Error('Encrypted backup authentication failed');}signal?.throwIfAborted();return new Blob([plain]);
}
export async function readBoundedBlob(response,maxBytes,signal){
 const reader=response.body?.getReader();if(!reader)throw Error('Remote response body unavailable');const parts=[];let size=0;
 try{if(Number(response.headers.get('content-length'))>maxBytes)throw Error('Remote backup exceeds transfer limit');for(;;){signal?.throwIfAborted();const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes)throw Error('Remote backup exceeds transfer limit');parts.push(value);}return new Blob(parts);}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export function encryptedTransport(transfer,passphrase,maxBytes){
 if(!passphrase)return transfer;passBytes(passphrase);
 return async args=>{
  const {method,body,signal}=args;const result=await transfer({...args,body:method==='PUT'?await encryptBackup(body,passphrase,{maxBytes,signal}):body});
  if(method!=='GET'||result.status!==200)return result;
  const decrypted=await decryptBackup(await readBoundedBlob(result,maxBytes,signal),passphrase,{maxBytes,signal}),headers=new Headers(result.headers);headers.set('content-length',String(decrypted.size));headers.delete('content-encoding');return new Response(decrypted,{status:200,headers});
 };
}
