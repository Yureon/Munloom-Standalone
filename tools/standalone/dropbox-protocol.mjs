// Dropbox byte identity, shared by read-only library and explicit backup transport.
const digest=async bytes=>new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
const toHex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
// Dropbox content_hash is SHA-256 of the concatenated binary 4 MiB block digests.
export async function dropboxContentHash(blob,signal){const block=4*1024**2,hashes=new Uint8Array(Math.ceil(blob.size/block)*32);for(let i=0;i<hashes.length/32;i++){signal?.throwIfAborted();hashes.set(await digest(await blob.slice(i*block,(i+1)*block).arrayBuffer()),i*32);}signal?.throwIfAborted();return toHex(await digest(hashes));}

export const validDropboxId=v=>typeof v==='string'&&/^id:[A-Za-z0-9_-]{1,508}$(?![\s\S])/.test(v);
export const validDropboxHash=v=>typeof v==='string'&&/^[a-f0-9]{64}$(?![\s\S])/.test(v);
