import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {createRequire} from 'node:module';
import {zip} from '../test-fixtures/illustrated-zip.mjs';
import {normalize,validate,matchPreset,matchedSuffix,interpret} from '../../public/scripts/rebuild/shared/illustrated-preset-rules.mjs';
import {extractIllustratedZip} from '../../public/scripts/rebuild/local/illustrated-import.mjs';
const require=createRequire(import.meta.url),{createIllustratedBundleService}=require('../../server/services/illustrated-bundle-service'),{register}=require('../../server/routes/illustrated-preset-routes'),registryModule=require('../../server/services/illustrated-presets');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAEklEQVR4nGP8z4AdMOEQJ0MCAGSRAQfIidsoAAAAAElFTkSuQmCC','base64');
const rule=normalize({id:'extended',name:'Extended',suffix:'_art.zip',suffixAliases:'_pics.zip,_drawings.zip',textFile:'body.txt',manifestFile:'meta.json',arrayField:'data.pictures',offsetField:'pos.value',fileField:'image.path',widthField:'image.width',imageDir:'art/',mode:'utf16',base:0,encoding:'euc-kr'});
const raw=Buffer.from([0x41,0xb0,0xa1,0x42]),manifest={data:{pictures:[{pos:{value:2},image:{path:'x.png',width:8},id:'test'}]}};
const entries={'body.txt':raw,'meta.json':JSON.stringify(manifest),'art/x.png':png};
const bytes=zip(entries);
const file=(data,name='Story_pics.zip')=>new File([data],name,{type:'application/zip'});
assert.equal(matchPreset([rule],'Story_PICS.ZIP'),rule);assert.equal(matchedSuffix(rule,'Story_pics.zip'),'_pics.zip');
assert.throws(()=>validate([rule,{...rule,id:'overlap',suffix:'_pics.zip',suffixAliases:''}]),/Overlapping/);
assert.throws(()=>normalize({...rule,arrayField:'data.__proto__.x'}),/Invalid JSON field/);
assert.throws(()=>normalize({...rule,mode:'byte'}),/UTF-8/);
const local=await extractIllustratedZip(file(bytes),rule);assert.equal(local.name,'Story');assert.equal(local.text,'A가B');assert.deepEqual(local.illustrations,[{offset:2,index:0}]);
for(const encoding of ['utf-16le','utf-16be']){
 const data=Buffer.from('A가B','utf16le');if(encoding==='utf-16be')data.swap16();
 assert.equal((await extractIllustratedZip(file(zip({...entries,'body.txt':data})),{...rule,encoding})).text,'A가B');
}
const marker=normalize({...rule,encoding:'utf-8',mode:'marker-json',markerPrefix:'[IMG:',markerSuffix:']',markerIdField:'id'});
const marked=zip({...entries,'body.txt':'A[IMG:test]B[IMG:test]C'});
const m=await extractIllustratedZip(file(marked),marker);assert.equal(m.text,'ABC');assert.deepEqual(m.illustrations,[{offset:1,index:0},{offset:2,index:0}]);assert.equal(m.assets.length,1);
assert.throws(()=>interpret(marker,'[IMG:test]',{data:{pictures:[manifest.data.pictures[0],manifest.data.pictures[0]]}},new Set(['art/x.png'])),/duplicate/);
// Upgrade the ordinary ZIP's central directory and EOCD to ZIP64, with real
// CRCs and deflated local members, then corrupt the locator and size metadata.
function zip64(regular){
 const end=regular.length-22,at=regular.readUInt32LE(end+16),n=regular.readUInt16LE(end+10),records=[];
 for(let pos=at;pos<end;){
  const header=Buffer.from(regular.subarray(pos,pos+46)),nameLength=header.readUInt16LE(28),name=regular.subarray(pos+46,pos+46+nameLength);
  const extra=Buffer.alloc(28);extra.writeUInt16LE(1);extra.writeUInt16LE(24,2);
  extra.writeBigUInt64LE(BigInt(header.readUInt32LE(24)),4);extra.writeBigUInt64LE(BigInt(header.readUInt32LE(20)),12);extra.writeBigUInt64LE(BigInt(header.readUInt32LE(42)),20);
  header.writeUInt32LE(0xffffffff,20);header.writeUInt32LE(0xffffffff,24);header.writeUInt32LE(0xffffffff,42);header.writeUInt16LE(extra.length,30);header.writeUInt16LE(45,6);records.push(header,name,extra);pos+=46+nameLength;
 }
 const cd=Buffer.concat(records),record=Buffer.alloc(56),locator=Buffer.alloc(20),eocd=Buffer.from(regular.subarray(end));
 record.writeUInt32LE(0x06064b50);record.writeBigUInt64LE(44n,4);record.writeUInt16LE(45,12);record.writeUInt16LE(45,14);record.writeBigUInt64LE(BigInt(n),24);record.writeBigUInt64LE(BigInt(n),32);record.writeBigUInt64LE(BigInt(cd.length),40);record.writeBigUInt64LE(BigInt(at),48);
 locator.writeUInt32LE(0x07064b50);locator.writeBigUInt64LE(BigInt(at+cd.length),8);locator.writeUInt32LE(1,16);
 eocd.writeUInt16LE(0xffff,8);eocd.writeUInt16LE(0xffff,10);eocd.writeUInt32LE(0xffffffff,12);eocd.writeUInt32LE(0xffffffff,16);
 return Buffer.concat([regular.subarray(0,at),cd,record,locator,eocd]);
}
const large=zip64(bytes);assert.deepEqual((await extractIllustratedZip(file(large),rule)).illustrations,local.illustrations);
const broken=Buffer.from(large);broken.writeBigUInt64LE(2n**60n,broken.length-22-20+8);await assert.rejects(extractIllustratedZip(file(broken),rule));
// Actual 16x8 AVIF generated using FFmpeg/libaom, retained as a test fixture.
const avif=Buffer.from('AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAAD5bWV0YQAAAAAAAAAvaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAFBpY3R1cmVIYW5kbGVyAAAAAA5waXRtAAAAAAABAAAAHmlsb2MAAAAARAAAAQABAAAAAQAAASEAAAAbAAAAKGlpbmYAAAAAAAEAAAAaaW5mZQIAAAAAAQAAYXYwMUNvbG9yAAAAAGppcHJwAAAAS2lwY28AAAAUaXNwZQAAAAAAAAAQAAAACAAAABBwaXhpAAAAAAMICAgAAAAMYXYxQ4EADAAAAAATY29scm5jbHgAAgACAAIAAAAAF2lwbWEAAAAAAAAAAQABBAECgwQAAAAjbWRhdAoFGAy/tgEyEhgAAABQAAAAAMNezU2gPN7PoA==','base64');
const avifManifest={data:{pictures:[{pos:{value:2},image:{path:'x.avif'}}]}};
const avifZip=zip({'body.txt':raw,'meta.json':JSON.stringify(avifManifest),'art/x.avif':avif});
const avifResult=await extractIllustratedZip(file(avifZip),rule);assert.equal(avifResult.assets[0].type,'image/avif');
const {rasterSize}=await import('../../public/scripts/rebuild/shared/comic-source-types.mjs');
assert.deepEqual(rasterSize(avif,'image/avif'),[16,8]);
const invalidAvif=Buffer.from(avif);const ispe=invalidAvif.indexOf('ispe');invalidAvif.writeUInt32BE(100000,ispe+8);
assert.deepEqual(rasterSize(invalidAvif,'image/avif'),[]);
await assert.rejects(extractIllustratedZip(file(zip({'body.txt':raw,'meta.json':JSON.stringify(avifManifest),'art/x.avif':invalidAvif})),rule));
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'preset-extended-test-'));
let server;
try{
 const libraryPath=path.join(dir,'library');await fs.mkdir(libraryPath);
 await fs.writeFile(path.join(libraryPath,'Story_pics.zip'),bytes);
 await fs.writeFile(path.join(libraryPath,'Broken_art.zip'),Buffer.alloc(100));
 const registry=registryModule.openRegistry(path.join(dir,'registry.json'));registry.save([rule],registry.snapshot().revision);const active=registryModule.openRegistry(path.join(dir,'registry.json'));
 assert.equal(registryModule.stripSuffix('Story_pics.zip'),'Story');assert.equal(active.snapshot().activeSchema,2);assert.equal(JSON.parse(await fs.readFile(path.join(dir,'registry.json'),'utf8')).schema,2);
 const svc=createIllustratedBundleService({libraryPath,cacheDir:path.join(dir,'cache')});
 const loaded=await svc.load(path.join(libraryPath,'Story_pics.zip'));assert.equal(loaded.raw,'A가B');assert.equal(loaded.illustrations[0].offset,2);
 const found=await svc.discoverPreset(path.join(libraryPath,'Story_pics.zip'));assert.equal(found.jsonCandidates[0].arrayField,'data.pictures');assert.equal(found.jsonCandidates[0].fileField,'image.path');
 const routes=new Map(),app={};for(const method of ['get','post','put'])app[method]=(url,...handlers)=>routes.set(method+url,handlers);
 const owner=()=>{},origin=()=>{},csrf=()=>{};
 register({app,registry:active,illustratedBundleService:svc,libraryPath,libraryService:{getLibraryCachedForRequestAsync:async()=>[{singlePath:'Story_pics.zip',title:'Story'},{singlePath:'Broken_art.zip',title:'Broken'}]},requireOwnerOnly:owner,requireSameOrigin:origin,requireCsrf:csrf,setNoStore(){}});
 const url='/api/admin/illustrated-presets',upload=routes.get('post'+url+'/upload');assert.deepEqual(upload.slice(0,3),[owner,origin,csrf]);
 const auditRes={status(n){this.code=n;return this;},json(v){this.data=v;}};
 await routes.get('post'+url+'/audit').at(-1)({body:{}},auditRes);assert.deepEqual(auditRes.data.results.map(r=>r.ok),[true,false]);
 // Exercise actual request stream and disk staging; auth is registration-only.
 server=http.createServer((req,res)=>{req.get=k=>req.headers[k];res.status=n=>{res.statusCode=n;return res;};res.json=v=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(v));};void upload.at(-1)(req,res);});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const addr=`http://127.0.0.1:${server.address().port}`;
 const send=header=>fetch(addr,{method:'POST',headers:{'content-type':'application/zip',...header},body:bytes});
 let res=await send({});assert.equal(res.status,200);assert.equal((await res.json()).jsonCandidates[0].arrayField,'data.pictures');
 res=await send({'x-illustrated-preset':Buffer.from(JSON.stringify(rule)).toString('base64')});assert.equal(res.status,200);assert.equal((await res.json()).illustrations,1);
}finally{if(server)await new Promise(resolve=>server.close(resolve));await fs.rm(dir,{recursive:true,force:true});}
console.log(JSON.stringify({pass:'v1222-illustrated-preset-extensions',encodings:3,nestedFields:true,aliases:true,mixedMarkers:true,zip64:true,invalidZip64Rejected:true,avif:true,avifPixelLimit:true,nestedDiscovery:true,matchedCatalogAudit:true,uploadHttpStream:true,authRegistrationOnly:true}));
