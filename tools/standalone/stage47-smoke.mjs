import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {SHA256Stream}=await load('scripts/rebuild/local/sha256-stream.mjs');
const {scanRangeText}=await load('range-text.mjs');
const {createProvisionalSnapshot}=await load('provisional-session.mjs');
const {splitContentBlocks}=await load('scripts/rebuild/features/reader/text-blocks.mjs');
const sha=s=>createHash('sha256').update(s).digest('hex'),enc=new TextEncoder();
// Check the unfinalized state, including the partial compression block.
for(const length of [0,1,55,56,63,64,65,127,128,129,1023]){
 const input=enc.encode('a'.repeat(length)),digest=new SHA256Stream().update(input),fork=digest.fork();
 assert.equal(fork.digestHex(),sha(input));assert.throws(()=>fork.fork());
 const left=digest.fork().update(enc.encode('left')),right=digest.fork().update(enc.encode('right'));
 assert.equal(left.digestHex(),sha('a'.repeat(length)+'left'));assert.equal(right.digestHex(),sha('a'.repeat(length)+'right'));
 assert.equal(digest.digestHex(),sha(input));
}
let seq=0;const options=(extra={})=>({token:(++seq).toString(16).padStart(64,'0'),name:'Novel.txt',encoding:'utf-8',...extra});
const text='a'.repeat(23999)+'😀\n\n'+'EP.1: Test\n\n문장😀 and text\n\n'.repeat(50000);
const body=new File([text],'Novel.txt'),file={size:body.size,closed:false,readRange:async(a,b)=>body.slice(a,b)};
const readers=[];const scan=await scanRangeText(file,'local-'+'a'.repeat(64),{progressive:true,onProgress:e=>{if(e.committedReader?.count)readers.push(e.committedReader);}});
const early=readers[0],last=readers.at(-1);assert(early.count<last.count);assert(early.extendsPrefix(last));assert(!last.extendsPrefix(early));
const before=await createProvisionalSnapshot(early,options());
assert.equal(before.book.contentHash,sha(text.slice(0,before.manifest.totalChars)));
let bytes=0;const update=SHA256Stream.prototype.update;
SHA256Stream.prototype.update=function(input){bytes+=input.byteLength;return update.call(this,input);};
let next;
try{next=await createProvisionalSnapshot(last,options({previous:before,at:early.get(2).charStart}));}finally{SHA256Stream.prototype.update=update;}
const fullBytes=enc.encode(text).byteLength,addedBytes=enc.encode(text.slice(before.manifest.totalChars)).byteLength;
assert.equal(bytes,addedBytes);assert.equal(next.book.contentHash,sha(text));assert.equal(next.book.contentHash,scan.hash);assert.deepEqual(next.manifest.chunks,scan.manifest.chunks);
assert.equal(next.manifest.chunks[0],before.manifest.chunks[0]);assert.equal(next.entry.fileCharIndex,early.get(2).charStart);
// A spread/copy of the real capability cannot prove lineage; a different
// scan with identical bytes must also use the complete validation path.
const copied={...last,extendsPrefix:()=>true};assert(!early.extendsPrefix(copied));
let checked=0;SHA256Stream.prototype.update=function(input){checked+=input.byteLength;return update.call(this,input);};
try{assert.equal((await createProvisionalSnapshot(copied,options({previous:before}))).book.contentHash,sha(text));}finally{SHA256Stream.prototype.update=update;}
assert.equal(checked,fullBytes);
// Regression: both old and new generic readers expose the same changed data.
// Comparing the two current strings alone is not sufficient.
let mutable='First paragraph.\n\n';const generic={count:1,locate:()=>1,get:()=>({chunk:1,charStart:0,charEnd:mutable.length,blockStart:0,blockCount:splitContentBlocks(mutable).length,text:mutable})};
const prior=await createProvisionalSnapshot(generic,options());mutable='Worst paragraph.\n\n';
assert.equal(prior.readTextRange(0,mutable.length),mutable);
await assert.rejects(createProvisionalSnapshot(generic,options({previous:prior})),/prefix changed/);
// A failed decode pass, a fresh file and a revoked lease must never prove
// continuity even if their prefix is byte-for-byte identical.
let foreign;await scanRangeText({size:body.size,readRange:async(a,b)=>body.slice(a,b)},'local-'+'b'.repeat(64),{progressive:true,onProgress:e=>{if(e.committedReader?.count)foreign=e.committedReader;}});assert(!early.extendsPrefix(foreign));
file.closed=true;assert(!early.extendsPrefix(last));await assert.rejects(createProvisionalSnapshot(last,options({previous:before})),/expired/);
console.log(JSON.stringify({pass:'standalone-stage47-append-only-prefix-digest',firstChunks:early.count,finalChunks:last.count,fullBytes,hashedRefreshBytes:bytes,avoidedBytes:fullBytes-bytes,untrustedRefreshBytes:checked,hashParity:true,mutablePrefixRejected:true,foreignLeaseRejected:true,browser:false}));
