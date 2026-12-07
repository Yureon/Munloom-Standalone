import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const load=n=>import(pathToFileURL(resolve(process.argv[2],n)).href);
const {registeredCopyFile}=await load('remote-library-ui.mjs');
const {importOrigin,recordImportOrigin,verifiedCopyResume}=await load('shelf-origin.mjs');
const {createProfileStore}=await load('remote-profiles.mjs');
const {unifiedActionItems}=await load('unified-actions.mjs');
const token='a'.repeat(64),hash='b'.repeat(64),id='10500000-0000-4000-8000-000000000000';
for(const [provider,origin] of [['google','google'],['onedrive','onedrive'],['dav-basic','webdav'],['dav-bearer','webdav'],['s3','s3']]){
 let raw=null;const store=createProfileStore({origin:'https://app.invalid',base:'/fixture/',storage:{getItem:()=>raw,setItem:(_,v)=>raw=v,removeItem:()=>raw=null}});
 const p=store.save({id,provider,label:'Fixture',scope:'',endpoint:provider.startsWith('dav')?'https://dav.invalid/books/':provider==='s3'?'https://s3.invalid/bucket/':'',prefix:'',region:provider==='s3'?'us-east-1':''});
 const r=store.register({profileId:id,token,key:provider.startsWith('dav')?'https://dav.invalid/books/book.txt':'book',name:'Fixture.txt',trail:[],mode:'full'});
 const before=raw,file=new File(['12345678'],'Fixture.txt');const result={file,token};
 assert.equal(registeredCopyFile(p,r,result,{store}),file);assert.equal(importOrigin(file),origin);assert.equal(raw,before,'copy proof must not touch reference or reading history');
 let book={id:'local-'+hash,contentHash:hash,fileName:file.name,chars:8};await recordImportOrigin(book,file,{mutate:async(_ids,fn)=>{book=fn(book)||book;}});assert.deepEqual(book.importRemoteAliases,[token]);assert.deepEqual(book.importOrigins,[origin]);
 const manifest={novelId:book.id,contentHash:hash,sourceType:'single',totalChars:8,chunks:[{charStart:0,charEnd:8}]},snapshot={novelId:'local-'+token,ts:10,fileCharIndex:5,chapterAnchor:{contentHash:hash,preprocessSignature:'local-raw-ep-v1'}};
 assert.equal(verifiedCopyResume(book,manifest,{lastRead:snapshot}).charIndex,5);assert.equal(verifiedCopyResume(book,manifest,{lastRead:{...snapshot,novelId:book.id}}),null);
 assert.throws(()=>registeredCopyFile(p,r,{file,token:hash},{store}),/revision/);assert.throws(()=>registeredCopyFile(p,{...r,registered:false},result,{store}),/revision/);assert.throws(()=>registeredCopyFile(p,{...r,mode:'range'},result,{store}),/revision/);
 assert.throws(()=>registeredCopyFile(p,r,{file:{size:128*1024**2+1},token},{store}),/revision/);
 const ac=new AbortController();ac.abort();assert.throws(()=>registeredCopyFile(p,r,result,{store,signal:ac.signal}),{name:'AbortError'});
 store.forget(r);assert.throws(()=>registeredCopyFile(p,r,result,{store}),/changed during copy/);
}
assert.deepEqual(unifiedActionItems({kind:'remote'},{copy:()=>{}}).map(x=>x.key),['copy']);
console.log('Stage105 PASS: full copy proof, source tags, unchanged registration, TXT position guard, stale/invalid/cancelled/oversize rejection across providers');
