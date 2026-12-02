import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {ApiClient} from '../../public/scripts/rebuild/core/api.mjs';
import {withPreviewDeadline} from '../../public/scripts/rebuild/features/reader/jump-panel.mjs';
import {zip} from '../test-fixtures/illustrated-zip.mjs';
const require=createRequire(import.meta.url);
const {createNovelsShelfRuntime}=require('../../server/routes/novels-shelf-runtime');
const {createMetadataProviderCollectionCoordinator}=require('../../server/services/metadata-provider-collection-coordinator');
const {createIllustratedBundleService}=require('../../server/services/illustrated-bundle-service');
const tick=()=>new Promise(r=>setImmediate(r));
const epoch='txt-reader.offline-epoch.v1',pointer='txt-reader.offline-account.v1:fixture';
const values=new Map();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)}});
const seed=()=>{values.clear();values.set(epoch,'fixture');values.set(pointer,'reader');};
const response=(status,data,identity='a')=>new Response(JSON.stringify(data),{status,headers:{'X-Txt-Reader-Session':identity}});
const originalFetch=globalThis.fetch;
try {
 seed();const api=new ApiClient({deviceId:'fixture'});api.sessionIdentity='a';
 globalThis.fetch=async()=>response(403,{error:'full_search_permission_denied'});
 await assert.rejects(api.get('/api/novels/book/content?searchScan=1',{noRedirect:true}),{status:403});assert.equal(values.get(epoch),'fixture');assert.equal(values.get(pointer),'reader');
 api.csrfToken='old';let requests=0;
 globalThis.fetch=async(url,init)=>{if(url==='/api/csrf')return response(200,{csrfToken:'new'});requests++;return init.headers.get('X-CSRF-Token')==='new'?response(200,{ok:true}):response(403,{error:'csrf blocked'});};
 assert.deepEqual(await api.post('/api/novels/book/variant-merge',{}, {noRedirect:true}),{ok:true});assert.equal(requests,2);assert.equal(values.get(epoch),'fixture');assert.equal(values.get(pointer),'reader');
 const headers=[];globalThis.fetch=async(_,init)=>{headers.push(init.headers.get('X-Reader-Prefetch'));return response(200,{ok:true});};
 await api.content({novelId:'book'},{prefetch:true});await api.content({novelId:'book'});assert.deepEqual(headers,['1',null]);
 globalThis.fetch=async()=>response(403,{error:'other_denial'});
 await assert.rejects(api.get('/api/novels/book/content',{noRedirect:true}),{status:403});assert.notEqual(values.get(epoch),'fixture');assert(!values.has(pointer));
 seed();globalThis.fetch=async()=>response(403,{error:'full_search_permission_denied'},'b');
 await assert.rejects(api.get('/api/novels/book/content',{noRedirect:true}),{code:'account_context_changed'});assert.notEqual(values.get(epoch),'fixture');assert(!values.has(pointer));
}finally{globalThis.fetch=originalFetch;delete globalThis.localStorage;}
{
 const runtime=createNovelsShelfRuntime({presentationConcurrency:1});let ran=0;const a=new AbortController();const p=runtime.runLibraryPresentationTask('cancel',()=>++ran,{signal:a.signal});const rejected=assert.rejects(p,{name:'AbortError'});a.abort();await rejected;await tick();await tick();assert.equal(ran,0);
 const b=new AbortController(),c=new AbortController();const p1=runtime.runLibraryPresentationTask('shared',()=>++ran,{signal:b.signal}),p2=runtime.runLibraryPresentationTask('shared',()=>{throw Error('duplicate');},{signal:c.signal});const r=assert.rejects(p1,{name:'AbortError'});b.abort();await r;assert.equal(await p2,1);
}
{
 const provider={id:'p',name:'P',browserProfileSupported:true,adapter:{requestProfile:'html'}};let browser=0;const a=new AbortController();let abort=true;
 const service=createMetadataProviderCollectionCoordinator({store:{},coverService:{},transport:{async fetchProvider(){if(abort)a.abort();throw Error('transport error');}},playwrightService:{canFetch:()=>true,async fetchProvider(){browser++;return {body:'fallback'};}},effectiveProviderSettings:()=>({requestIntervalMs:1}),getEnabledProvider:()=>provider});
 await assert.rejects(service.providerFetch(provider,{url:'https://example.test/abort'},'request',{signal:a.signal}));assert.equal(browser,0);abort=false;
 assert.equal((await service.providerFetch(provider,{url:'https://example.test/normal'},'request',{})).body,'fallback');assert.equal(browser,1);
}
{
 let signal;await assert.rejects(withPreviewDeadline(null,s=>{signal=s;return new Promise(()=>{});},15),/Preview timeout/);assert(signal.aborted);assert.equal(await withPreviewDeadline(null,()=>7,100),7);
 const a=new AbortController();let ran=0;a.abort();await assert.rejects(withPreviewDeadline(a.signal,()=>++ran,100),{name:'AbortError'});assert.equal(ran,0);
}
{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'reader-request-life-'));try{
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3F8AAAAASUVORK5CYII=','base64');
 const file=path.join(dir,'comic.cbz');fs.writeFileSync(file,zip({'1.png':png,'2.png':png,'3.png':png}));const service=createIllustratedBundleService({cacheDir:path.join(dir,'cache'),libraryPath:dir});const comic=await service.loadComic(file);
 const a=new AbortController(),b=new AbortController();const p=service.comicPagesForChunk(comic,{start:0,end:3},'',{signal:a.signal,priority:0});const q=service.comicPagesForChunk(comic,{start:0,end:3},'',{signal:b.signal,priority:2});const rejected=assert.rejects(p,{name:'AbortError'});a.abort();await rejected;const pages=await q;assert.equal(pages[0].width,1);assert.equal(pages[0].height,1);assert.equal(comic.dimensionJobs.size,0);
 const c=new AbortController(),d=new AbortController();const i1=service.image(file,1,'original',{revision:comic.imageRevision,signal:c.signal}),i2=service.image(file,1,'original',{revision:comic.imageRevision,signal:d.signal});const rejectedImage=assert.rejects(i1,{name:'AbortError'});c.abort();await rejectedImage;assert((await i2).data.equals(png));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log(JSON.stringify({pass:'v1222-request-lifecycle',featureDenialKeepsGrant:true,csrfRetryKeepsGrant:true,unknownDenialAndIdentityFailClosed:true,prefetchHeader:true,shelfPreDispatchCancellation:true,sharedShelfWaiter:true,metadataCancelNoFallback:true,normalFallback:true,previewDeadline:true,sharedComicDimensionAndImage:true}));
