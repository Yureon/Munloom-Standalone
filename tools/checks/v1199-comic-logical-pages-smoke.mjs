import assert from 'node:assert/strict';
import fs from 'node:fs';
import {LocalReaderApi} from '../../public/scripts/rebuild/local/reader-api.mjs';
import {openLocalComic,localComicContent} from '../../public/scripts/rebuild/local/cbz-import.mjs';
import {zip} from '../test-fixtures/illustrated-zip.mjs';
import {comicLogicalMode,comicLogicalLeaves,captureLogicalComicHalf,logicalComicRestoreTarget} from '../../public/scripts/rebuild/features/reader/comic-logical-pages.mjs';
import {renderVirtualBodyHtml} from '../../public/scripts/rebuild/features/reader/virtual-row-renderer.mjs';
import {buildVirtualRowDomSignature} from '../../public/scripts/rebuild/features/reader/virtual-row-signature.mjs';
import {comparePageContentCursor,resolvePageContentCursorScrollTop} from '../../public/scripts/rebuild/features/reader/paged-content-cursor.mjs';
const hash='a'.repeat(64),image={id:'cbz-page-1',src:'blob:https://reader.test/one',width:1600,height:1000,offset:0};
const row={id:'r1',type:'body',chunk:1,blockIndex:0,globalBlockIndex:0,globalBlockEstimated:false,fileCharStart:0,fileCharEnd:3,text:'■\n\n',illustrations:[image]};
let support=true;const reader={clientWidth:400,scrollTop:100,style:{getPropertyValue:()=>''},getBoundingClientRect:()=>({top:0,bottom:400,height:400}),ownerDocument:{defaultView:{CSS:{supports:()=>support},devicePixelRatio:1}}};
const app={state:{current:{novel:{id:'comic',isComic:true},contentHash:hash},prefs:{imageReaderControls:{imageSplit:true,readerReadingMode:'scroll'}},readerSessionId:1},els:{reader,content:{clientWidth:400}}};
const change=patch=>app.state.prefs.imageReaderControls={...app.state.prefs.imageReaderControls,...patch};
assert.equal(comicLogicalMode(app),'scroll');assert.deepEqual(comicLogicalLeaves(app,image).map(x=>x.side),['left','right']);
const original=structuredClone(image),html=renderVirtualBodyHtml(app,row);assert.equal((html.match(/<figure /g)||[]).length,2);assert.equal((html.match(/data-file-char="0"/g)||[]).length,2);assert.equal((html.match(/src="blob:https:\/\/reader.test\/one"/g)||[]).length,2);assert.deepEqual(image,original);assert(!html.includes(' style='));
const sig=()=>buildVirtualRowDomSignature({app,row});const firstSig=sig();change({imageDirection:'rtl'});assert.deepEqual(comicLogicalLeaves(app,image).map(x=>x.side),['right','left']);assert.notEqual(sig(),firstSig);change({readerReadingMode:'paged',readerPageCount:2});assert.equal(comicLogicalMode(app),'spread');assert.notEqual(sig(),firstSig);change({readerPageCount:1});assert.equal(comicLogicalLeaves(app,image).length,0);assert.equal((renderVirtualBodyHtml(app,row).match(/<figure /g)||[]).length,1);
change({readerPageCount:2});for(const invalid of [{...image,width:0},{...image,width:800},{...image,width:undefined},{...image,src:''},{...image,id:'epub-1'}])assert.equal(comicLogicalLeaves(app,invalid).length,0);support=false;assert.equal(comicLogicalLeaves(app,image).length,0);support=true;
const rowEl={dataset:{chunk:'1',block:'0',virtualId:'r1',fileCharExact:'1',fileCharStart:'0',fileCharEnd:'3'},querySelectorAll:()=>figures};
const figures=['right','left'].map((side,index)=>({dataset:{illustrationId:image.id,comicLogicalSide:side,fileChar:'0',illustrationOrder:String(index)},closest:()=>rowEl,getBoundingClientRect:()=>({top:index*400-100,bottom:index*400+300,height:400,width:200})}));
app.els.content.querySelectorAll=selector=>selector.includes('reader-vrow-body')?[rowEl]:figures;
const address={chunk:1,blockIndex:0};assert.deepEqual(captureLogicalComicHalf(app,address),{id:image.id,contentHash:hash,side:'right'});assert.equal(captureLogicalComicHalf(app,{...address,blockIndex:1}),null);
assert.equal(logicalComicRestoreTarget(app,{id:image.id,contentHash:hash,side:'left'}),400);assert.equal(logicalComicRestoreTarget(app,{id:image.id,contentHash:'b'.repeat(64),side:'left'}),null);
const cursor={rowId:'r1',fileChar:0,illustrationId:image.id,imageOrder:1,phase:0,kind:'illustration-before'};assert.equal(resolvePageContentCursorScrollTop(app.els.content,reader,cursor),400);assert.equal(comparePageContentCursor(cursor,{...cursor,imageOrder:0,phase:2}),1);
// Actual local CBZ descriptor materialization, then two logical display leaves.
globalThis.location={origin:'https://reader.test'};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAEklEQVR4nGP8z4AdMOEQJ0MCAGSRAQfIidsoAAAAAElFTkSuQmCC','base64');
const archiveFile=new File([zip({'page-1.png':png})],'wide.cbz'),comic=await openLocalComic(archiveFile),book={id:'local-'+hash,title:'comic',isComic:true,contentHash:hash,chars:3};
const archive=localComicContent(book,comic.count);let reads=0;const wrapped={count:comic.count,async readPage(...args){reads++;return comic.readPage(...args);}};
class LocalFixture extends LocalReaderApi{async book(){return {book,comic:wrapped,...archive};}}
const api=new LocalFixture({deviceId:'test'});const payload=await api.request(`/api/novels/${book.id}/content?chunk=1`);assert.equal(reads,0);const lease=await api.prepareComicPayload(payload);assert.equal(reads,1);const prepared=lease.data.illustrations[0];assert.equal(prepared.width,8);assert.equal(prepared.height,4);const preparedHtml=renderVirtualBodyHtml(app,{...row,illustrations:[prepared]});assert.equal((preparedHtml.match(/<figure /g)||[]).length,2);assert.equal(preparedHtml.split(`src="${prepared.src}"`).length-1,2);assert.equal(api.comicImageDiagnostics().urls,1);lease.release();api.dispose();assert.equal(api.comicImageDiagnostics().urls,0);
if(process.env.TXT_READER_REQUIRE_BUNDLE_PARITY==='1'){const dir='public/scripts/rebuild/bundles',chunks=fs.readdirSync(dir).filter(x=>x.endsWith('.mjs')).map(x=>fs.readFileSync(`${dir}/${x}`,'utf8'));for(const marker of ['comicLogicalSide','data-comic-logical-side','--reader-logical-ratio'])assert(chunks.some(x=>x.includes(marker)),`Missing compiled ${marker}`);}
console.log(JSON.stringify({pass:'v1199-comic-logical-pages',samePhysicalOffset:true,sameResource:true,rtl:true,rowPoolIdentity:true,unknownDimensionsFallback:true,revisionGuard:true,sourceCursorOrder:true,actualArchiveReads:reads,sharedBlobCount:1}));
