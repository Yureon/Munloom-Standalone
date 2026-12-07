import assert from 'node:assert/strict';import path from 'node:path';import {pathToFileURL} from 'node:url';
const load=n=>import(pathToFileURL(path.resolve(process.argv[2],n)).href);
const {createRemoteLibrary,parseDavList,DAV_LIST_BYTES,DAV_LIST_ROWS}=await load('remote-library.mjs');
const {rangeSourceLimit,sourceLimit,parseRemoteComic}=await load('source-store.mjs');
const {remoteEntryActions,remoteBatchSize,sortRemoteRows,filterRemoteRows,remoteViewPage,REMOTE_VIEW_PAGE_SIZE}=await load('remote-library-ui.mjs');
const {writeStoredZip}=await load('scripts/rebuild/local/txt-zip.mjs');
const MiB=1024**2,root='https://store.invalid/novels/',origin='https://app.invalid',D='DAV:';
const node=(name,...kids)=>({localName:name,namespaceURI:D,children:kids.filter(k=>typeof k==='object'),textContent:kids.map(k=>typeof k==='object'?k.textContent:k).join('')});
const row=(name,size,etag='"v1"',folder=false)=>node('response',node('href',root+name),node('propstat',node('status','HTTP/1.1 200 OK'),node('prop',node('resourcetype',...(folder?[node('collection')]:[])),node('getcontentlength',String(size)),node('getetag',etag))));
const self=row('',0,'',true),large=256*MiB;
let xmlRoot=node('multistatus',self,...Array.from({length:12510},(_,i)=>row(`book${i}.txt`,128)),row('folder/',0,'',true));
const parseXml=()=>({documentElement:xmlRoot});
const results=parseDavList('listing',root,origin,parseXml);assert.equal(results.entries.length,12511);assert.equal(DAV_LIST_ROWS,20000);assert.equal(DAV_LIST_BYTES,32*MiB);
const sorted=sortRemoteRows(results.entries);assert(sorted[0].folder);const all=[];for(let i=0;i<Math.ceil(sorted.length/REMOTE_VIEW_PAGE_SIZE);i++){const p=remoteViewPage(sorted,i);assert(p.rows.length<=160);all.push(...p.rows);}assert.deepEqual(all,sorted);assert.equal(remoteViewPage(sorted,1e10).index,78);assert.equal(filterRemoteRows(sorted,'ＢＯＯＫ１２５０９').length,1);assert.equal(filterRemoteRows(sorted,'no matches').length,0);
xmlRoot=node('multistatus',self,...Array.from({length:DAV_LIST_ROWS+1},(_,i)=>row(`${i}.txt`,1)));assert.throws(()=>parseDavList('listing',root,origin,parseXml),/20000/);
// Create a real one-page ZIP, insert a virtual gap before its central directory,
// adjust the end record, and serve only requested slices. No 256 MiB allocation.
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=','base64');
const chunks=[];await writeStoredZip([{name:'01.png',buffer:png}],v=>chunks.push(v));const zip=Buffer.from(await new Blob(chunks).arrayBuffer());const eocd=zip.length-22;assert.equal(zip.readUInt32LE(eocd),0x06054b50);const dir=zip.readUInt32LE(eocd+16),gap=large-zip.length;const head=zip.subarray(0,dir),tail=Buffer.from(zip.subarray(dir));tail.writeUInt32LE(dir+gap,tail.length-6); // EOCD directory offset is 6 bytes before end
function slice(start,end){const out=Buffer.alloc(end-start);for(const [at,bytes] of [[0,head],[dir+gap,tail]]){const a=Math.max(start,at),b=Math.min(end,at+bytes.length);if(a<b)bytes.copy(out,a-start,a-at,b-at);}return out;}
xmlRoot=node('multistatus',self,row('large.cbz',large),row('large.epub',large),row('huge.cbz',1024*MiB+1),row('weak.cbz',large,'W/"v1"'),row('large.txt',32*MiB+1),row('small.cbz',128*MiB));
let wholeGets=0,ranges=0,bytes=0,failRange=false,largeListing=false;
const fetcher=async(url,init)=>{if(init.method==='PROPFIND')return new Response('listing',{status:207,headers:largeListing?{'content-length':String(DAV_LIST_BYTES+1)}:{}});const range=init.headers.get('range');if(!range){wholeGets++;return new Response('unexpected');}assert.equal(init.headers.get('if-match'),'"v1"');const [,a,b]=/^bytes=(\d+)-(\d+)$/.exec(range).map(Number);assert(b-a+1<=24*MiB);ranges++;bytes+=b-a+1;return new Response(slice(a,b+1),{status:failRange?200:206,headers:{etag:'"v1"','content-range':`bytes ${a}-${b}/${large}`}});};
const session=createRemoteLibrary({provider:'dav',endpoint:root,origin,parseXml,credentials:{username:'fixture',password:'fixture'}},fetcher);
let view=await session.list();const [comic,epub,huge,weak,txt,small]=view.entries;assert.equal(comic.fullReadable,false);assert.equal(epub.fullReadable,false);assert(comic.readable&&epub.readable&&!huge.readable&&!weak.readable&&!txt.readable&&small.readable);assert.equal(sourceLimit(comic.name),128*MiB);assert.equal(rangeSourceLimit(comic.name),1024*MiB);assert.equal(rangeSourceLimit(txt.name),32*MiB);
const noop=()=>{};assert.deepEqual(remoteEntryActions(comic,true,{full:noop,range:noop,copy:noop,register:noop}).map(x=>x.key),['range']);assert.equal(remoteBatchSize([comic]),null);await assert.rejects(session.readStable(comic),/cannot be read/);await assert.rejects(session.openRange({...comic}),/unavailable/);assert.equal(wholeGets,0);
const resource=await session.openRange(comic);const parsed=await parseRemoteComic(resource,resource.token);assert.equal(parsed.book.pageCount,1);const image=await parsed.comic.readPage(0);assert(image);assert(ranges>0&&bytes<MiB);assert.equal(wholeGets,0);resource.close();
const again=createRemoteLibrary({provider:'dav',endpoint:root,origin,parseXml},fetcher);view=await again.list();failRange=true;const wrong=await again.openRange(view.entries[0]);await assert.rejects(wrong.readRange(0,4),/Range|range|HTTP/);wrong.close();
const oversize=createRemoteLibrary({provider:'dav',endpoint:root,origin,parseXml},fetcher);largeListing=true;await assert.rejects(oversize.list(),/32 MiB/);oversize.close();
console.log(JSON.stringify({pass:'stage118',folderRows:12511,pageSize:160,listingCap:DAV_LIST_ROWS,archiveBytes:large,readBytes:bytes,ranges,wholeGets,largeFileFullReadBlocked:true,weakEtagBlocked:true,rangeFallbackBlocked:true}));
