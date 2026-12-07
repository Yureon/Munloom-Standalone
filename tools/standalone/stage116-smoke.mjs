import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import path from 'node:path';import {pathToFileURL} from 'node:url';
const load=n=>import(pathToFileURL(path.resolve(process.argv[2],n)).href);
const {parseDirect,hashComicImport}=await load('source-store.mjs'),{writeStoredZip}=await load('scripts/rebuild/local/txt-zip.mjs'),{recordImportOrigin,markRemoteImport,markImportOrigin,verifiedArchiveCopyResume}=await load('shelf-origin.mjs'),{openLocalComic,localComicContent}=await load('scripts/rebuild/local/cbz-import.mjs'),{canOfferStoredCopy,sameRegisteredReopen}=await load('remote-library-ui.mjs');
const sha=x=>createHash('sha256').update(x).digest('hex'),token='9'.repeat(64),token2='8'.repeat(64);
function element(localName,attrs={},...children){const n={localName,nodeType:1,children:children.filter(c=>c.nodeType===1),getAttribute:k=>attrs[k]??null,getAttributeNS:(_ns,k)=>attrs[k]??null,hasAttribute:k=>Object.hasOwn(attrs,k),getElementsByTagNameNS:(_ns,k)=>children.flatMap(c=>[...(c.localName===k?[c]:[]),...(c.getElementsByTagNameNS?.(_ns,k)||[])]),get textContent(){return children.map(c=>c.textContent).join('');},firstChild:children[0]||null};children.forEach((c,i)=>{c.parentNode=n;c.nextSibling=children[i+1]||null;});return n;}
const text=data=>({nodeType:3,data,textContent:data}),doc=root=>({documentElement:root,getElementsByTagNameNS:(ns,k)=>[...(root.localName===k?[root]:[]),...root.getElementsByTagNameNS(ns,k)]});
const docs={'<container/>':()=>doc(element('container',{},element('rootfile',{'media-type':'application/oebps-package+xml','full-path':'book.opf'}))),'<package/>':()=>doc(element('package',{},element('metadata',{},element('title',{},text('Range EPUB'))),element('manifest',{},element('item',{id:'b',href:'body.xhtml','media-type':'application/xhtml+xml'}),element('item',{id:'img',href:'one.png','media-type':'image/png'})),element('spine',{},element('itemref',{idref:'b'})))),'<plain/>':()=>doc(element('html',{},element('body',{},element('h1',{},text('Stage 109')),element('p',{},text('한글😀 plain text repeated. '.repeat(100)))))),'<html/>':()=>doc(element('html',{},element('body',{},element('h1',{},text('Chapter')),element('p',{},text('한글😀 text')),element('img',{src:'one.png'}))))};globalThis.DOMParser=class{parseFromString(s){assert(docs[s],s);return docs[s]();}};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=','base64');
async function zip(name,entries){const parts=[];await writeStoredZip(Object.entries(entries).map(([name,buffer])=>({name,buffer:Buffer.from(buffer)})),v=>parts.push(v));return new File(parts,name);}
async function epub(body){return zip('Proof.epub',{'mimetype':'application/epub+zip','META-INF/container.xml':'<container/>','book.opf':'<package/>','body.xhtml':body,'one.png':png});}
const {illustrationLayoutHash,readStoredIllustrationHash,validateIllustratedArchiveIntent,normalizeArchiveProofs,matchesStoredCopy}=await load('shelf-origin.mjs');
const file=await epub('<html/>'),parsed=await parseDirect(file,token),proof=parsed.book.archiveResumeProof;
assert.equal(proof.version,2);assert.equal(proof.rawHash,sha(Buffer.from(await file.arrayBuffer())));assert.equal(proof.illustrationCount,1);
let book={id:'local-'+proof.coordinateHash,contentHash:proof.coordinateHash,chars:parsed.text.length,isLocal:true,fileName:'Proof.txt',illustrationCount:1,segmentPrefix:'stage-116',segmentCount:1,addedAt:5};
let manifest={...parsed.manifest,novelId:book.id,contentHash:book.contentHash},asset=await parsed.assetSource.read(0),reads=0,changeDuringRead=false;
const storage={getLocalBookRecord:async()=>({...book}),getLocalManifest:async()=>structuredClone(manifest),localIllustrationRevision:b=>JSON.stringify([b.id,b.segmentPrefix,b.illustrationCount]),readLocalIllustration:async(id,i,rev)=>{assert.equal(id,book.id);assert.equal(i,0);assert.equal(rev,storage.localIllustrationRevision(book));reads++;if(changeDuringRead)book={...book,segmentPrefix:'changed'};return asset;}};
const actual=await readStoredIllustrationHash(book,manifest,{storage});assert.equal(actual,proof.illustrationHash);
const mark=async(alias=token)=>recordImportOrigin(book,markImportOrigin(markRemoteImport(file,alias),'google'),{illustrationStorage:storage,mutate:async(ids,fn)=>{assert.deepEqual(ids,[book.id]);book=fn(book)||book;}});
// A duplicate with identical text but different image bytes must not acquire a proof.
const original=asset;asset=new Blob(['different bytes']);await mark();assert.equal(book.importArchiveProofs,undefined);asset=original;await mark();assert.equal(book.importArchiveProofs.length,1);assert.equal(book.importArchiveProofs[0].illustrationHash,actual);
assert(matchesStoredCopy(book,token));assert(!matchesStoredCopy({...book,illustrationCount:0},token));
const snap={novelId:'local-'+token,ts:100,chunk:1,fileCharIndex:0,chapterAnchor:{contentHash:proof.rawHash,preprocessSignature:'local-raw-ep-v1'},archiveResumeProof:proof};
const check=(s=snap,hash=actual,b=book,m=manifest,extra={})=>verifiedArchiveCopyResume(b,m,{lastRead:s,...extra},{illustrationHash:hash});
const intent=check();assert.deepEqual(intent,{chunk:1,charIndex:0,ratio:0,align:'start',archiveCopyResume:true,archiveIllustrationHash:actual});assert(await validateIllustratedArchiveIntent(book,intent,{storage}));
for(const bad of [{...snap,archiveResumeProof:{...proof,version:1}},{...snap,archiveResumeProof:{...proof,illustrationHash:token2}},{...snap,chapterAnchor:{...snap.chapterAnchor,illustration:{id:'epub-0',ratio:.5}}},{...snap,fileCharIndex:manifest.illustrations[0].offset}])assert.equal(check(bad),null);
assert.equal(check(snap,token2),null);assert.equal(check(snap,actual,book,manifest,{byNovel:{[book.id]:{novelId:book.id}}}),null);
assert.equal(normalizeArchiveProofs([{...book.importArchiveProofs[0],illustrationCount:129}]).length,0);
assert.equal(await illustrationLayoutHash(book.chars,[{offset:-1,index:0}],1,()=>asset),null);
assert.equal(await illustrationLayoutHash(book.chars,[{offset:0,index:1}],1,()=>asset),null);
const before=manifest;manifest={...manifest,illustrations:manifest.illustrations.map(p=>({...p,offset:p.offset-1}))};assert.notEqual(await readStoredIllustrationHash(book,manifest,{storage}),actual);assert(!await validateIllustratedArchiveIntent(book,intent,{storage}));manifest=before;
asset=new Blob(['other']);assert(!await validateIllustratedArchiveIntent(book,intent,{storage}));asset=original;
changeDuringRead=true;assert.equal(await readStoredIllustrationHash(book,manifest,{storage}),null);changeDuringRead=false;
const {stageReaderOpenIntent,readReaderOpenIntent}=await load('scripts/rebuild/features/reader-route-intent.mjs'),mem=new Map(),ss={setItem:(k,v)=>mem.set(k,v),getItem:k=>mem.get(k)};assert.deepEqual(readReaderOpenIntent(book.id,stageReaderOpenIntent(book.id,intent,ss),ss),intent);
// Repeat actual API/gate creation and close; keep deliberately running tasks
// alive until after dispose, then prove no queued callback executes.
const {LocalReaderApi}=await load('scripts/rebuild/local/reader-api.mjs');let starts=0,queued=0;
for(let i=0;i<50;i++){
 const api=new LocalReaderApi({deviceId:'qa'});let release;const hold=new Promise(r=>release=r);const running=api.comicRead(async()=>{starts++;await hold;},()=>true);await new Promise(r=>setImmediate(r));
 const waiting=Array.from({length:20},()=>api.comicRead(()=>{queued++;},()=>true));api.dispose();assert.deepEqual(await Promise.all(waiting),Array(20).fill(false));release();await running;assert.equal(await api.comicRead(()=>{queued++;},()=>true),false);
}
assert.equal(starts,50);assert.equal(queued,0);
console.log(JSON.stringify({pass:'stage116',illustratedTextResume:true,duplicateImageMismatchRejected:true,changedPlacementRejected:true,changedGenerationRejected:true,bootRevalidation:true,readerCycles:50,queuedCancelled:1000,queuedStarted:queued,browser:false}));
