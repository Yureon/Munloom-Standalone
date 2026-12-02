import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {SHA256Stream} from '../../public/scripts/rebuild/local/sha256-stream.mjs';
import {decodeAndHashLocalFile,decodeLocalText} from '../../public/scripts/rebuild/local/library-store.mjs';
import {localSaveError,localStorageCapacity,requestLocalPersistence} from '../../public/scripts/rebuild/local/storage-capacity.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const read=rel=>fs.readFileSync(path.join(root,rel),'utf8');
const [major,minor]=JSON.parse(read('package.json')).version.split('.').map(Number);
assert.ok(major*100+minor>=1073,'v1073 upload contract must remain supported in newer releases');
for(const count of [0,1,3,55,56,63,64,65,256,1024*1024+7]){
 const bytes=randomBytes(count),hasher=new SHA256Stream();
 for(let i=0;i<count;){const end=Math.min(count,i+(i%401+1));hasher.update(bytes.subarray(i,end));i=end;}
 assert.equal(hasher.digestHex(),createHash('sha256').update(bytes).digest('hex'),`SHA256 length ${count}`);
}
const inputs=[
 ['한글\r\n문장 😀\r끝', 'utf-8'],
 ['\ufeff첫 줄\r\n둘째 줄\r','utf-8'],
 ['a'.repeat(256*1024-1)+'\r\n다음 줄','utf-8'],
 ['🍣'.repeat(150000)+'\r마지막','utf-8']
];
for(const [text,encoding] of inputs){
 const blob=new Blob([new TextEncoder().encode(text)]);
 const got=await decodeAndHashLocalFile(blob,encoding);
 const normalized=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
 assert.equal(got.text,normalized);
 assert.equal(got.hash,createHash('sha256').update(normalized).digest('hex'));
 assert.equal(got.text,decodeLocalText(await blob.arrayBuffer(),encoding).text);
}
const cp949=new Blob([new Uint8Array([0xb0,0xa1,0x0d,0x0a,0xb3,0xaa])]);
assert.equal((await decodeAndHashLocalFile(cp949,'auto')).text,'가\n나');
const utf16=new Blob([new Uint8Array([0xff,0xfe,0x00,0xac,0x0d,0,0x0a,0])]);
assert.equal((await decodeAndHashLocalFile(utf16,'auto')).text,'가\n');
await assert.rejects(()=>decodeAndHashLocalFile(new Blob([new Uint8Array([0,1,2])]),'utf-8'),/텍스트로 읽을 수 없는/);
// Former per-file limit was 50 MiB. Incremental import must accept bigger TXT
// without allocating another complete raw/encoded duplicate in memory.
const large=new Blob([new Uint8Array(51*1024*1024).fill(97)]);
const decoded=await decodeAndHashLocalFile(large,'utf-8');
assert.equal(decoded.text.length,large.size);
assert.equal(decoded.hash,createHash('sha256').update(decoded.text).digest('hex'));
const store=read('public/scripts/rebuild/local/library-store.mjs');
assert.doesNotMatch(store,/LOCAL_FILE_LIMIT|MAX_BOOKS|MAX_BYTES|\.getAll\(\);list\.onsuccess/);
assert.match(store,/const existing=books\.get\(id\)/,'Imports should not scan entire library');
const old=Object.getOwnPropertyDescriptor(globalThis,'navigator');
try{
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{storage:{estimate:async()=>({usage:120000,quota:500000}),persisted:async()=>false,persist:async()=>true}}});
 const capacity=await localStorageCapacity();
 assert.deepEqual(capacity,{usage:120000,quota:500000,available:380000,persistent:false,canRequestPersistence:true});
 assert.deepEqual(await requestLocalPersistence(),{supported:true,granted:true});
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{storage:{estimate:async()=>{throw Error('blocked')},persist:async()=>false}}});
 assert.deepEqual(await localStorageCapacity(),{usage:null,quota:null,available:null,persistent:null,canRequestPersistence:true});
 assert.deepEqual(await requestLocalPersistence(),{supported:true,granted:false});
}finally{if(old)Object.defineProperty(globalThis,'navigator',old);else delete globalThis.navigator;}
assert.match(localSaveError({name:'QuotaExceededError'}).message,/저장 공간이 부족/);
const html=read('public/local-library.html'),dialog=read('public/scripts/rebuild/local/import-dialog.mjs');
for(const name of ['local-quota','local-persist'])assert.ok(dialog.includes(`id:'${name}'`));
assert.doesNotMatch(html,/파일당 50 MB|전체 512 MB \/ 1,000권/);
const manifest=JSON.parse(read('public/local-offline-assets.json'));
for(const asset of ['sha256-stream.mjs','storage-capacity.mjs'])assert.ok(manifest.files.some(file=>file.endsWith('/local/'+asset)));
console.log(JSON.stringify({pass:'v1073-local-capacity-smoke',SHA256:true,legacyDuplicateHashes:true,overOld50MiBLimit:true,browserQuotaAndPersistence:true,uiTargets:true}));
