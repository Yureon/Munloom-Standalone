'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const path=require('node:path');
const {performance}=require('node:perf_hooks');
const {createNovelsSerializers}=require('../../server/routes/novels-serializers');
const {createNovelsShelfQueryHelpers}=require('../../server/routes/novels-shelf-query');
const {buildContextualShelfFacets}=require('../../server/routes/novels-shelf-contextual-facets');
const {createLibraryShelfSearchIndex}=require('../../server/services/library-shelf-search-index');
const {createShelfFacetIndex}=require('../../server/services/library-shelf-facet-index');
const {createInvertedIndex}=require('../../server/services/library-shelf-inverted-index');
const bitmap=require('../../server/services/library-shelf-bitmap');
if(process.env.TXT_READER_REQUIRE_RUST_BITMAP==='1')assert.equal(bitmap.kernelStatus(),'rust-wasm','release gate: compiled Rust bitmap WASM required');
const {metadataProviderMatchesFilter,metadataProviderIdFromApplied}=require('../../server/services/metadata-filter-service');
const {folderFacetPrefixesWith}=require('../../server/routes/novels-shelf-query-normalization');
const prev=process.env.TXT_READER_QA_PREVIOUS_ROOT;
const oldQuery=prev?require(path.resolve(prev,'server/routes/novels-shelf-query.js')).createNovelsShelfQueryHelpers:createNovelsShelfQueryHelpers;
const oldSearch=prev?require(path.resolve(prev,'server/services/library-shelf-search-index.js')).createLibraryShelfSearchIndex:createLibraryShelfSearchIndex;
const oldContext=prev?require(path.resolve(prev,'server/routes/novels-shelf-contextual-facets.js')).buildContextualShelfFacets:buildContextualShelfFacets;
const serializers=createNovelsSerializers({});
const aliases=n=>[n.id,...(n.progressAliases||[])];
const hash=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const makeRows=count=>Array.from({length:count},(_,i)=>({
  id:`work-${String(i).padStart(6,'0')}`,title:i%317===0?`희귀키 ${i} 특별작품`:`일반 작품 ${i}`,author:['Kim','kim','Lee','작가',''][i%5],
  categoryPath:['Shelf A','Shelf A > Sub','Shelf B','Archive/2025/Korean',''][i%5],category:[['판타지'],['미스터리','액션'],['로맨스'],['판타지','액션'],[]][i%5],
  tags:[['alpha','ALPHA'],['beta','gamma'],['gamma','판타지'],['gamma','delta'],['alpha','delta']][i%5],genres:i%11===0?['genre']:[],userTags:i%17===0?['Static']:[],
  publicationStatus:i%3===0?'완결':'연재',hasIllustrations:i%7===0,variants:i%13===0?[{relativePath:'demo_TXT+일러스트.zip'}]:[],
  metadata:i%4?{providerId:i%2?'novelpia':'series'}:null,collection:{failed:i%17===0,review:i%11===0},
  isMultiFile:i%9===0,isVirtualEpisodeGroup:i%8===0,isVariantGroup:i%12===0,modifiedAt:(i*17)%10001,
  progressAliases:i%41===0?['shared-alias']:[`alt-${i}`],description:i%499===0?`설명전용검색어 ${i} RareNeedle-${i}`:`일반 설명 ${i}`,
  synopsis:i%711===0?`다른 희귀 시놉시스 ${i} ${'가'.repeat(600)}late-target-${i}`:'소개문',
}));
const context={definitions:new Map([['alpha','ALPHA'],['private','PrivateTag'],['mine','mine']]),assignments:{'shared-alias':['alpha','private'],'alt-7':['mine'],'work-000002':['alpha'],'missing-acl':['private']}};
const noTags={definitions:new Map(),assignments:{}};
const userTags=(ctx,n)=>{const out=[],seen=new Set();for(const id of aliases(n))for(const raw of ctx.assignments[id]||[]){const key=String(raw).toLowerCase(),tag=ctx.definitions.get(key);if(tag&&!seen.has(key)){seen.add(key);out.push(tag);if(out.length===20)return out;}}return out;};
function helper(indexed,rows) {
  const membership={favoriteIds:new Set(rows.filter((x,i)=>i%4===0).map(x=>x.id)),recentOrder:new Map(rows.filter((x,i)=>i%3===0).map((x,i)=>[x.id,i])),favoriteCount:Math.ceil(rows.length/4),recentCount:Math.ceil(rows.length/3)};
  const create=indexed?createNovelsShelfQueryHelpers:oldQuery;
  return create({...serializers,indexedFacets:indexed,metadataProviderMatchesFilter,variantIdsForNovel:aliases,userTagsForNovel:userTags,createUserTagContext:()=>noTags,getSharedStateForAuth:()=>({}),buildShelfStateRevisions:()=>({}),
    getMetadataCollectionState:n=>n.collection,getMetadataCollectionRevision:()=> 'collection-rev',shelfSearchIndex:(indexed?createLibraryShelfSearchIndex:oldSearch)({getAliases:aliases,invertedEnabled:indexed}),
    getShelfSelectionMembership:()=>membership,stableHash:hash,getShelfSelectionSnapshotCache:()=>null,setShelfSelectionSnapshotCache:()=>{}});
}
const rows=makeRows(2400),old=helper(false,rows),next=helper(true,rows);
let seed=12345678;const rand=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)/4294967296;};const pick=a=>a[Math.floor(rand()*a.length)];
const choices={publicationStatuses:[[],['complete'],['ongoing'],['illustrated'],['complete','illustrated']],excludedPublicationStatuses:[[],['ongoing'],['illustrated']],authors:[[],['Kim'],['kim'],['작가']],categories:[[],['판타지'],['미스터리','액션']],tags:[[],['gamma'],['alpha'],['ALPHA'],['PrivateTag'],['mine','delta']],excludedTags:[[],['alpha'],['ALPHA'],['PrivateTag']],folders:[[],['Shelf A'],['Shelf A > Sub'],['Archive/2025']],excludedFolders:[[],['Shelf A'],['Shelf A > Sub']],groupKinds:[[],['variants'],['single','series']],metadataStatuses:[[],['applied'],['missing'],['failed'],['applied','review']],metadataProviderIds:[[],['novelpia'],['series'],['nonexistent']]};
const queries=[{}, {sort:'recent'},{tags:['ALPHA']},{excludedTags:['alpha']},{tags:['PrivateTag']},{search:'privatetag'},{search:'희귀키'},{search:'설명전용검색어'},{search:'late-target-0'},{search:'일반'},{search:'소개문'},...Object.entries(choices).flatMap(([key,values])=>values.map(v=>({[key]:v})))];
for(let i=0;i<350;i++){const q={scope:pick(['all','favorites','recent']),sort:pick(['title','recent','random']),randomSeed:'parity',search:pick(['','','일반','희귀키','gamma','privatetag','설명전용검색어'])};for(const [key,values] of Object.entries(choices))if(rand()<0.4)q[key]=pick(values);queries.push(q);}
let cases=0;const compare=(list,q,ctx,revision)=>{const options={titleCatalog:list,userTagContext:ctx,searchRevision:revision};const a=old.selectShelfNovels(list,{},q,options),b=next.selectShelfNovels(list,{},q,options);assert.deepEqual(b.items.map(x=>x.id),a.items.map(x=>x.id),JSON.stringify({q,revision}));assert.equal(b.focusIndex,a.focusIndex);cases++;};
for(const q of queries)compare(rows,q,context,'1');
for(const q of queries.slice(0,90))compare(rows,q,noTags,'1');
// ACL view changes and metadata revision changes; never index rows outside the
// supplied presentation, even if an assignment names a hidden alias.
const allowed=rows.filter((x,i)=>i%5===0),other=rows.filter((x,i)=>i%5===1);
for(const list of [allowed,other,rows])for(const q of queries.slice(0,35))compare(list,q,context,'1');
rows[0].tags=['new-tag'];rows[0].title='revised search title';rows[0].modifiedAt=999999;rows[0].metadata={providerId:'series'};
for(const q of [{tags:['new-tag']},{sort:'recent'},{search:'revised search title'},{metadataProviderIds:['series']}])compare(rows,q,context,'2');
// Contextual counts must preserve alternative choices, display spelling and
// per-work case-insensitive count deduplication.
let contextualCases=0;
for(const q of [{tags:['ALPHA'],folders:['Shelf A'],publicationStatuses:['complete','illustrated']},{excludedTags:['PrivateTag'],excludedFolders:['Shelf A > Sub']},{tags:['mine','gamma'],publicationStatuses:['ongoing']},{folders:['Archive/2025'],excludedPublicationStatuses:['illustrated']}]){
 const query=next.normalizeShelfQuery(q);
 const deps={normalize:next.normalizeShelfQuery,prepare:next.prepareShelfFacetQuery,matches:next.matchesShelfFacets,describe:serializers.deriveShelfFacets,userTags:n=>userTags(context,n),folderPrefixes:n=>folderFacetPrefixesWith(serializers.normalizeFacetText,n),providerId:metadataProviderIdFromApplied,text:serializers.normalizeFacetText,sorted:m=>Array.from(m,([value,count])=>({value,count})).sort((a,b)=>b.count-a.count||a.value.localeCompare(b.value)),summarize:()=>({}),illustrated:n=>n.hasIllustrations===true||!!n.variants?.some(v=>/_TXT\+일러스트\.zip$/iu.test(v.relativePath))};
 const a=oldContext(rows,query,deps),b=buildContextualShelfFacets(rows,query,{...deps,groupMembership:x=>next.getIndexedFacetMembership(rows,x,context,'2')});assert.deepEqual(a,b);contextualCases++;
}
const oldS=oldSearch({invertedEnabled:false}),newS=createLibraryShelfSearchIndex({invertedOptions:{stepChars:15000}});
const unusual=[...rows,{id:'unicode',title:'A😀B\u0000각ᄀ 𐐀',description:'AbC   DeF '+ '나'.repeat(3000)+'tail-needle',synopsis:'İ ß 𐐨',tags:['ㅊㅅ']}];
const searchQueries=['희귀키','설명전용검색어','일반 설명','tail-needle','abc def','😀b','각ᄀ ','𐐨','ㅊㅅ','late-target-0','희귀 시놉시스','zz-no-match','a😀b','일반 작품 2333','소개문','설명','i̇','ß','일반 작품','revised search title'];
for(const q of searchQueries)assert.deepEqual(newS.filterBase(unusual,q,{revision:'unicode'}).map(x=>x.id),oldS.filterBase(unusual,q,{revision:'unicode'}).map(x=>x.id),q);
assert(newS.getStatus().metrics.invertedQueries>0);
assert(newS.getStatus().metrics.invertedIndexedItems>0);
assert(next.getShelfFacetIndexStatus().correctedRows>0);
assert(next.getShelfFacetIndexStatus().sortHits>0);
const budgetIndex=createShelfFacetIndex(()=>['x'],{maxBytes:1});assert.equal(budgetIndex.buildMask(rows,'x',[{name:'x',values:['x']}]),null);assert.equal(createInvertedIndex(80000,{maxBytes:1}),null);
for(const size of [1,31,32,33,4097,80000])for(const op of [0,1,2]){const a=bitmap.full(size),b=bitmap.empty(size);for(let i=0;i<size;i+=3)bitmap.set(b,i);const result=a.slice();bitmap.combine(result,b,op);for(let i=0;i<size;i++)assert.equal(bitmap.has(result,i),op===0?i%3===0:op===1?true:i%3!==0);}
console.log(JSON.stringify({pass:'v1172-shelf-index-parity',cases,contextualCases,searchCases:searchQueries.length,previousSourceCompared:!!prev,kernel:bitmap.kernelStatus(),facet:next.getShelfFacetIndexStatus(),search:newS.getStatus().metrics}));
if(process.argv.includes('--benchmark')){
 const big=makeRows(80000),a=helper(false,big),b=helper(true,big),opts={titleCatalog:big,userTagContext:context,searchRevision:'bench'};
 const measure=fn=>{const t=performance.now();const result=fn();return {ms:performance.now()-t,result};};
 const median=arr=>arr.slice().sort((x,y)=>x-y)[arr.length>>1];
 const q={tags:['gamma','PrivateTag'],excludedTags:['delta'],publicationStatuses:['complete'],folders:['Shelf A','Shelf B'],sort:'recent'};
 const ac=measure(()=>a.selectShelfNovels(big,{},q,opts).items),bc=measure(()=>b.selectShelfNovels(big,{},q,opts).items);assert.deepEqual(ac.result.map(n=>n.id),bc.result.map(n=>n.id));
 const oldTimes=[],newTimes=[];for(let i=0;i<5;i++){for(const [helper,times] of (i%2?[[b,newTimes],[a,oldTimes]]:[[a,oldTimes],[b,newTimes]])){const m=measure(()=>helper.selectShelfNovels(big,{},q,opts).items);assert.equal(m.result.length,ac.result.length);times.push(m.ms);}}
 const as=oldSearch({invertedEnabled:false}),bs=createLibraryShelfSearchIndex();const searchOptions={revision:'bench'};
 const coldOld=measure(()=>as.filterBase(big,'희귀키',searchOptions)),coldNew=measure(()=>bs.filterBase(big,'희귀키',searchOptions));assert.equal(coldOld.result.length,coldNew.result.length);
 let warm=0;while(bs.getStatus().metrics.invertedIndexedItems<big.length&&warm<100){const q=`warmup-${warm++}`;bs.filterBase(big,q,searchOptions);}
 assert.equal(bs.getStatus().metrics.invertedIndexedItems,big.length);
 const legacy=[],indexed=[];const before=bs.getStatus().metrics.scannedItems;
 for(let i=0;i<9;i++){const query=`설명전용검색어 ${499*(i+10)}`;let left,right;for(const [engine,times] of (i%2?[[bs,indexed],[as,legacy]]:[[as,legacy],[bs,indexed]])){const m=measure(()=>engine.filterBase(big,query,searchOptions));times.push(m.ms);if(engine===as)left=m.result;else right=m.result;}assert.deepEqual(left.map(n=>n.id),right.map(n=>n.id));}
 console.log(JSON.stringify({pass:'v1172-shelf-index-benchmark',rows:big.length,filter:{matched:ac.result.length,coldLegacyMs:ac.ms,coldIndexedMs:bc.ms,legacyMs:median(oldTimes),indexedMs:median(newTimes),metrics:b.getShelfFacetIndexStatus()},search:{coldLegacyMs:coldOld.ms,coldIndexedMs:coldNew.ms,warmupQueries:warm,legacyMs:median(legacy),indexedMs:median(indexed),indexedScans:bs.getStatus().metrics.scannedItems-before,legacyScans:9*big.length,bytes:bs.getStatus().metrics.invertedBytes,buildMsTotal:bs.getStatus().metrics.invertedBuildMsTotal,buildMsMax:bs.getStatus().metrics.invertedBuildMsMax}}));
}
