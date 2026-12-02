import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {packShelfCardBody,unpackShelfCardBody,SHELF_CARD_WIRE} from '../../public/scripts/rebuild/shared/shelf-card-wire.mjs';
import {verifiedShelfDisplayPatch,applyVerifiedShelfDisplayPatch} from '../../public/scripts/rebuild/features/library-shelf-display-patch.mjs';
import {libraryShelfQueryKey,libraryAccessSignature} from '../../public/scripts/rebuild/features/library-return-state.mjs';
import {ApiClient} from '../../public/scripts/rebuild/core/api.mjs';
const require=createRequire(import.meta.url);
const {createNovelsSerializers}=require('../../server/routes/novels-serializers');
const {buildShelfResponseCacheKey,prepareShelfJsonResponse,preserveShelfCompressionThreshold}=require('../../server/routes/novels-shelf-response');
const {epoch,shelfDisplayPatchProof}=require('../../server/routes/shelf-display-patch-proof');
const {stableHash,buildWeakEtag,sendConditionalPreparedJson}=require('../../server/utils/novels-route-http-utils');
const zlib=require('node:zlib');
const serial=createNovelsSerializers({LIBRARY_VARIANT_GROUPING_PASS:'fixture'});
const rows=Array.from({length:100},(_,i)=>serial.serializeShelfNovel({id:`id-${i}`,title:`작품 ${i} 📖`,singlePath:`장르/작품-${i}.txt`,category:['장르'],categoryPath:'장르',modifiedAt:123+i,
  ...(i%3===0?{author:'작가',synopsis:`한글 작품 ${i} "소개" `.repeat(24),description:`한글 작품 ${i} "소개" `.repeat(24),genres:['판타지'],tags:['모험','성장'],metadata:{recordId:`m-${i}`,providerId:'manual',sourceUrl:'',updatedAt:'now',fields:['title','synopsis']},publicationYear:2025,sourceLanguage:'ko'}:{}),
  ...(i%10===0?{progressAliases:[`id-${i}`,`copy-${i}`],variantCount:2,hiddenVariantCount:1,isVariantGroup:true,variants:[{id:`copy-${i}`,title:`작품 ${i}`,relativePath:`장르/복사본-${i}.txt`,similarity:{score:.99,breakdown:{title:1}}}]}:{}),
  ...(i%11===0?{isMultiFile:true,episodes:[{id:'e1',path:'장르/1.txt'},{id:'e2',path:'장르/2.txt'}],episodeGroupingKind:'folder'}:{}),
  ...(i%13===0?{description:'별개의 소개',synopsis:'다른 시놉시스'}:{}),
  ...(i%17===0?{tags:['성인'],singlePath:'장르/삽화.epub'}:{})}));
const json=o=>JSON.parse(JSON.stringify(o));
const stats=[];
function response(){return{headers:{},statusCode:200,setHeader(k,v){this.headers[k.toLowerCase()]=v},getHeader(k){return this.headers[k.toLowerCase()]},status(n){this.statusCode=n;return this},end(b){this.body=b;return this},send(b){return this.end(b)}}}
for(const size of [1,12,24,48,100]){
 const body={ok:true,items:rows.slice(0,size),snapshotRevision:'same',metadataRevision:4,counts:{all:80000}};
 const wire=packShelfCardBody({...body,cardRevisionEpoch:epoch});assert.equal(wire.cardWire,SHELF_CARD_WIRE);
 const decoded=unpackShelfCardBody(json(wire));const {cardRevisionEpoch,...rest}=decoded;assert.equal(cardRevisionEpoch,epoch);assert.deepEqual(rest,json(body));
 if(size>2)assert.notStrictEqual(decoded.items[1].variants,decoded.items[2].variants);
 const old=prepareShelfJsonResponse(body,buildWeakEtag(body));const next=preserveShelfCompressionThreshold(prepareShelfJsonResponse(wire,buildWeakEtag(wire)),body,wire);
 assert.notEqual(old.etag,next.etag);assert(next.raw.length<old.raw.length);assert.equal(!!next.compressionThresholdBytes,old.raw.length>=32768&&next.raw.length<32768&&next.raw.length>=1024);
 const stat={size,legacyRaw:old.raw.length,compactRaw:next.raw.length};
 for(const encoding of ['identity','gzip','br']){
   const req={headers:{'accept-encoding':encoding}},a=response(),b=response();await sendConditionalPreparedJson(req,a,old);await sendConditionalPreparedJson(req,b,next);
   const decompress=r=>r.headers['content-encoding']==='br'?zlib.brotliDecompressSync(r.body):r.headers['content-encoding']==='gzip'?zlib.gunzipSync(r.body):r.body;
   assert.deepEqual(JSON.parse(decompress(a)),json(body));assert.deepEqual(JSON.parse(decompress(b)),json(wire));stat[encoding]=[a.body.length,b.body.length];
   const notModified=response();await sendConditionalPreparedJson({headers:{'if-none-match':next.etag,'accept-encoding':encoding}},notModified,next);assert.equal(notModified.statusCode,304);
 }
 stats.push(stat);
}
assert.equal(packShelfCardBody({items:[{id:'unknown-contract'}]}).cardWire,undefined);
const legacy={items:[{id:'legacy'}]};assert.strictEqual(unpackShelfCardBody(legacy),legacy);
const options={stableHash,authScope:'account-a',librarySignature:'sig',normalizedQuery:{scope:'all'}};
assert.notEqual(buildShelfResponseCacheKey(options),buildShelfResponseCacheKey({...options,cardWire:SHELF_CARD_WIRE}));
assert.equal(buildShelfResponseCacheKey(options),buildShelfResponseCacheKey({...options,cardWire:'unknown'}));
assert.notEqual(buildShelfResponseCacheKey({...options,cardWire:SHELF_CARD_WIRE}),buildShelfResponseCacheKey({...options,authScope:'account-b',cardWire:SHELF_CARD_WIRE}));
const api=new ApiClient({deviceId:'fixture'});let url;api.get=async path=>{url=path;return json(packShelfCardBody({items:rows.slice(0,2)}))};assert.deepEqual((await api.novelShelf()).items,json(rows.slice(0,2)));assert(new URL(url,'https://fixture.invalid').searchParams.get('cardWire')===SHELF_CARD_WIRE);
api.get=async()=>legacy;assert.strictEqual(await api.novelShelf(),legacy);
const change={novelIds:['n'],changedFields:['publicationYear','sourceLanguage'],groupingSensitive:false,groupLocal:false,presenceChanged:false};
const delta={complete:true,fromRevision:4,toRevision:5,changes:[change]};let journal=delta;
const service={getPresentationRevision:()=>5,getPresentationChangesSince:()=>journal};
const proof=shelfDisplayPatchProof(service,'n');assert.equal(proof.epoch,epoch);assert.deepEqual(proof.fields,change.changedFields);
for(const c of [{...change,groupingSensitive:true},{...change,groupLocal:true},{...change,presenceChanged:true},{...change,changedFields:['$metadata']},{...change,novelIds:['n','alias']},{...change,novelIds:['other']},{...change,changedFields:['title']}]){journal={...delta,changes:[c]};assert.equal(shelfDisplayPatchProof(service,'n'),null);}
journal={...delta,complete:false};assert.equal(shelfDisplayPatchProof(service,'n'),null);
const metadata={recordId:'m',providerId:'manual',sourceUrl:'',fields:['publicationYear','sourceLanguage'],updatedAt:'old'};
const row={id:'n',title:'title',progressAliases:['n'],variantCount:1,metadata,publicationYear:2024,sourceLanguage:'ko'};
const state={userId:'a',userAccessSnapshot:{userId:'a',accessSignature:'access',libraryAccess:{mode:'all'}},libraryViewMode:'shelf',libraryShelfItems:[row],novels:[row],novelById:new Map([['n',row]]),libraryShelfCardRevision:`${epoch}:4`};state.libraryShelfLoadedKey=libraryShelfQueryKey(state);state.libraryShelfAccessSignature=libraryAccessSignature(state);
const patch={id:'n',progressAliases:['n'],metadata:{...metadata,updatedAt:'new'},publicationYear:2026,sourceLanguage:'ja',shelfDisplayProof:proof};
assert(verifiedShelfDisplayPatch(state,patch));
for(const extra of [{libraryShelfCardRevision:'another:4'},{libraryShelfCardRevision:`${epoch}:3`},{libraryShelfLoading:true},{libraryReturnPreview:true},{libraryShowAdultWorks:false},{libraryBulkSelectionMode:true},{libraryShelfAccessSignature:'other'},{libraryShelfFilters:{tags:['a']}},{libraryShelfRebasePending:true},{libraryFullCatalogLoaded:true}])assert.equal(verifiedShelfDisplayPatch({...state,...extra},patch),null);
assert.equal(verifiedShelfDisplayPatch({...state,libraryShelfItems:[{...row,variantCount:2}]},patch),null);
assert.equal(verifiedShelfDisplayPatch(state,{...patch,metadata:{...metadata,providerId:'other'}}),null);
assert.equal(verifiedShelfDisplayPatch(state,{...patch,progressAliases:['n','other']}),null);
assert.equal(applyVerifiedShelfDisplayPatch(state,verifiedShelfDisplayPatch(state,patch)).updated,1);assert.equal(row.publicationYear,2026);assert.equal(row.sourceLanguage,'ja');assert.equal(row.title,'title');assert.equal(state.libraryShelfCardRevision,`${epoch}:5`);assert.equal(verifiedShelfDisplayPatch(state,patch),null);
// Verify the proof against the durable metadata journal, not only a mock.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createMetadataStoreService}=require('../../server/services/metadata-store-service');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'v1222-display-proof-'));
const store=createMetadataStoreService({storePath:path.join(dir,'m.json'),compressedStorePath:path.join(dir,'m.json.gz'),appliedStorePath:path.join(dir,'a.json.gz'),logger:{warn(){}}});
try {
 const novel={id:'n',title:'fixture',progressAliases:['n']};
 await store.saveManualMetadataDurably(novel,{fields:['publicationYear','sourceLanguage'],publicationYear:2024,sourceLanguage:'ko'});
 const previous=store.getAppliedRevision();
 const applied=await store.saveManualMetadataDurably(novel,{fields:['publicationYear','sourceLanguage'],publicationYear:2025,sourceLanguage:'ja'});
 assert.deepEqual(applied.aliases,['n']);
 const actual=shelfDisplayPatchProof({getPresentationRevision:()=>store.getAppliedRevision(),getPresentationChangesSince:r=>store.getAppliedPresentationChangesSince(r)},'n');
 assert.equal(actual.fromRevision,previous);assert.equal(actual.toRevision,previous+1);assert.deepEqual(actual.fields,['publicationYear','sourceLanguage']);
} finally {await store.close();fs.rmSync(dir,{recursive:true,force:true});}
console.log(JSON.stringify({pass:'v1222-shelf-card-wire',stats,legacyCompatibility:true,codecParity:true,etagIsolation:true,proofGuards:true,durableJournal:true,clientApi:true}));
