import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createLocalChapterParser as originalParser} from '../../public/scripts/rebuild/local/chapter-parser.mjs';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {createLocalChapterParser}=await load('scripts/rebuild/local/chapter-parser.mjs');
const {splitContentBlocks}=await load('scripts/rebuild/features/reader/text-blocks.mjs');
const {createCommittedChunkPublisher}=await load('provisional-reader.mjs');
const {createProvisionalSnapshot}=await load('provisional-session.mjs');
const {LocalReaderApi}=await load('scripts/rebuild/local/reader-api.mjs');
const reference=(text,pattern='')=>{const p=originalParser(pattern);p.append(text);return p.finish();};
const cases=[['EP. 1: Intro\n문장😀\nEP. 2: Half Title\n<EP.3: End>\n',''],['2026\n1\n2\nbody\n3\n4\n','{number}'],['Part 1: First\nPart 2: Second\nPart 3: Last','Part {number}: {title}'],['START\nbody\nSTART\n','START'],['x'.repeat(520)+'\nEP. 1\nEP. 2','']];
let forks=0;
for(const [text,pattern] of cases){for(const cut of Array.from({length:text.length+1},(_,i)=>i)){
 const p=createLocalChapterParser(pattern);p.append(text.slice(0,cut));assert.deepEqual(p.fork().finish(),reference(text.slice(0,cut),pattern));
 const a=p.fork();a.append(text.slice(cut));assert.deepEqual(a.finish(),reference(text,pattern));
 assert.deepEqual(p.fork().finish(),reference(text.slice(0,cut),pattern));forks++;
}}
// A final line in the old prefix can become a different heading later;
// prior end-of-input must not be committed as a newline or stale chapter end.
const parts=['EP. 1: Intro\n'+('body😀\n'.repeat(2500))+'EP. 2: Half',' Title\n'+('body\n'.repeat(3500))+'3화\n','4화\n<EP.5: End>\n'+('tail\n'.repeat(3500))];
const text=parts.join(''),chunks=[];let chars=0,blocks=0,reads=0,live=true,seq=0;
const add=part=>{const count=splitContentBlocks(part).length;chunks.push({chunk:chunks.length+1,charStart:chars,charEnd:chars+part.length,blockStart:blocks,blockCount:count});chars+=part.length;blocks+=count;};
const publisher=createCommittedChunkPublisher(chunks,(a,b)=>{reads+=b-a;return text.slice(a,b);},()=>live);
const options=(more={})=>({token:String(++seq).padStart(64,'0'),name:'Novel.txt',encoding:'utf-8',...more});
const base=JSON.parse(fs.readFileSync(path.join(root,'standalone-assets.json'),'utf8')).base;
function apiFor(snapshot){const w={};globalThis.window=w;globalThis.parent={__munloomProvisionalSource:(caller,t)=>caller===w&&t===snapshot.book.id.slice(6)?snapshot:null};globalThis.location=new URL('https://app.invalid'+base+'local-reader.html?standaloneSource=provisional&sourceToken='+snapshot.book.id.slice(6));return new LocalReaderApi({deviceId:'test'});}
const request=(api,snap,pattern='',rebuild=false,signal)=>api.request('/api/novels/'+snap.book.id+'/chapters?chapterPattern='+encodeURIComponent(pattern)+(rebuild?'&rebuild=1':''),{signal});
function parity(index,text,pattern=''){const expected=reference(text,pattern);assert.deepEqual(index.chapters,expected.chapters);assert.equal(index.totalChars,expected.totalChars);assert.equal(index.truncated,expected.truncated);}
add(parts[0]);const early=publisher();const old=await createProvisionalSnapshot(early,options());const a=apiFor(old);reads=0;
const first=await request(a,old);parity(first,parts[0]);assert.equal(reads,parts[0].length);assert.equal(first.chapters.at(-1).title,'Half');
// Two normalized pattern checkpoints; user-requested rebuild still reads all.
const custom='EP. {number}: {title}';parity(await request(a,old,custom),parts[0],custom);
add(parts[1]);add(parts[2]);const last=publisher(true),next=await createProvisionalSnapshot(last,options({previous:old}));a.dispose();const b=apiFor(next);reads=0;
const full=await request(b,next);const refreshReads=reads;parity(full,text);assert.equal(full.novelId,next.book.id);assert.equal(full.contentHash,next.book.contentHash);assert.equal(full.chapters.find(x=>x.number===2).title,'Half Title');assert.equal(refreshReads,text.length-parts[0].length);
reads=0;parity(await request(b,next,custom),text,custom);assert.equal(reads,refreshReads);
reads=0;parity(await request(b,next,'',true),text);assert.equal(reads,text.length);
// Evict the default checkpoint and verify a missing pattern reads all text.
await next.chapterIndex('{number}');await next.chapterIndex('START');reads=0;parity(await next.chapterIndex(''),text);assert.equal(reads,text.length);
// Unrelated capability must scan everything even if the old prefix matches.
const unrelated=createCommittedChunkPublisher(chunks,(a,b)=>{reads+=b-a;return text.slice(a,b);},()=>live)();const foreign=await createProvisionalSnapshot(unrelated,options({previous:next}));reads=0;parity(await foreign.chapterIndex(''),text);assert.equal(reads,text.length);
// Cancellation during scanning must not publish a partial checkpoint.
const cancelSnap=await createProvisionalSnapshot(last,options());let calls=0;await assert.rejects(cancelSnap.chapterIndex('',{check:()=>{if(++calls===3)throw new DOMException('Cancelled','AbortError');}}),{name:'AbortError'});reads=0;parity(await cancelSnap.chapterIndex(''),text);assert.equal(reads,text.length);
// Returned chapter objects cannot poison the retained parser.
const changed=await next.chapterIndex('');changed.chapters[0].title='changed';reads=0;parity(await next.chapterIndex(''),text);assert.equal(reads,0);
live=false;await assert.rejects(next.chapterIndex(''),/expired/);b.dispose();
console.log(JSON.stringify({pass:'standalone-stage48-incremental-chapter-parser',forks,prefixChars:parts[0].length,totalChars:text.length,refreshReadChars:refreshReads,avoidedReadChars:parts[0].length,actualReaderApi:true,customPattern:true,rebuildFullScan:true,eviction:true,cancelledCheckpointRejected:true,revocation:true,browser:false}));
