import assert from 'node:assert/strict';
import fs from 'node:fs';
import {comicZoomPreviewUrl,readComicZoomPreview} from '../../public/scripts/rebuild/features/reader/illustration-viewer.mjs';
import {setComicPinchPreview} from '../../public/scripts/rebuild/features/reader/control-prefs.mjs';
const base='https://reader.test/',src=base+'api/novels/comic/illustrations/0?rev='+'a'.repeat(64)+'&w=1200&format=comic-preview';
const select=(d,n=1200,s=src)=>comicZoomPreviewUrl(s,base,n,d);
assert.equal(select(1300),'');assert.equal(new URL(select(1400)).searchParams.get('w'),'2048');assert.equal(new URL(select(3000)).searchParams.get('w'),'4096');assert.equal(select(3000,600),'');assert.equal(select(5000,4096,src.replace('1200','4096')),'');
for(const s of [src.replace('reader.test','evil.test'),src.replace('comic-preview','display'),src.replace('a'.repeat(64),'bad'),src.replace('1200','original'),'blob:https://reader.test/foo'])assert.equal(select(3000,1200,s),'');
let cancelled=0;const headers={'Content-Type':'image/webp','X-Reader-Illustration-Variant':'comic-preview'};
function response(chunks,extra={}){return new Response(new ReadableStream({pull(c){if(chunks.length)c.enqueue(new Uint8Array(chunks.shift()));else c.close();},cancel(){cancelled++;}}),{headers:{...headers,...extra}});}
const blob=await readComicZoomPreview(response([[1,2],[3]]),null,8);assert.equal(blob.type,'image/webp');assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())],[1,2,3]);
assert.equal(await readComicZoomPreview(response([[1]],{'X-Reader-Illustration-Variant':'original'}),null,8),null);assert.equal(await readComicZoomPreview(response([[1]],{'Content-Length':'100'}),null,8),null);assert.equal(await readComicZoomPreview(response([[1,2,3],[4,5,6],[7,8,9]]),null,5),null);assert(cancelled>=2);
const abort=new AbortController();abort.abort();assert.equal(await readComicZoomPreview(response([[1]]),abort.signal,8),null);
const classes=()=>{const set=new Set();return {add:n=>set.add(n),remove:n=>set.delete(n),contains:n=>set.has(n)};};const props=new Map(),figure={classList:classes()},image={classList:classes(),closest:()=>figure,style:{setProperty:(k,v)=>props.set(k,v),removeProperty:k=>props.delete(k)}};
setComicPinchPreview(image,8,-10,110);assert.equal(props.get('--reader-pinch-scale'),'4');assert.equal(props.get('--reader-pinch-origin'),'0% 100%');assert(image.classList.contains('reader-comic-pinch-preview'));assert(figure.classList.contains('reader-comic-pinch-frame'));setComicPinchPreview(image,1);assert.equal(props.size,0);assert(!image.classList.contains('reader-comic-pinch-preview'));assert(!figure.classList.contains('reader-comic-pinch-frame'));
// Actual build must contain new client functions, not only edited source.
if(process.env.TXT_READER_REQUIRE_BUNDLE_PARITY==='1'){
 const dir='public/scripts/rebuild/bundles',chunks=fs.readdirSync(dir).filter(x=>x.endsWith('.mjs')).map(x=>fs.readFileSync(`${dir}/${x}`,'utf8'));
 for(const marker of ['reader-comic-pinch-preview','--reader-pinch-origin','comicAutoRefit','X-Reader-Illustration-Variant'])assert(chunks.some(x=>x.includes(marker)),`Missing compiled ${marker}`);
}
console.log(JSON.stringify({pass:'v1193-comic-integration',adaptiveBucket:true,revisionAndOrigin:true,originalFallbackRejected:true,byteBudget:true,abort:true,pinchCleanup:true}));
