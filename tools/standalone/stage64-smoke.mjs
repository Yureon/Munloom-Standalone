import assert from 'node:assert/strict';
import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {planUnifiedWindow,UNIFIED_PAGE_SIZE,UNIFIED_WINDOW_PAGES}=await load('unified-window.mjs');
const {buildUnifiedIndex,searchUnifiedIndex,unifiedAnchorOffset}=await load('unified-search.mjs');
const {localCatalogQuery}=await load('scripts/rebuild/local/catalog.mjs');
const {captureShelfScrollView,restoreShelfScrollView}=await load('scripts/rebuild/features/library-shelf-scroll-view.mjs');
const total=12013,pageSize=UNIFIED_PAGE_SIZE,maxPages=UNIFIED_WINDOW_PAGES;
const books=Array.from({length:total},(_,i)=>({id:'local-'+(i+1).toString(16).padStart(64,'0'),title:'Book '+i,addedAt:1+i%97}));
const history={shelfRecent:{[books[4].id]:5000,[books[8].id]:4000},favorites:[books[4].id,books[8].id]};
const index=buildUnifiedIndex(books,[],undefined,history);
const query=(offset,options={})=>searchUnifiedIndex(index,'',{browse:true,limit:pageSize,offset,...options});
let start=0,end=pageSize,rows=query(0).rows,peak=rows.length,steps=0,visited=rows.map(r=>r.id);
function advance(direction){const plan=planUnifiedWindow({start,end,total},direction);if(!plan)return false;const page=query(plan.offset);assert.equal(page.offset,plan.offset);assert.equal(page.rows.length,plan.count);if(direction==='next'){visited.push(...page.rows.map(r=>r.id));rows=[...rows.slice(plan.dropStart),...page.rows];}else{rows=[...page.rows,...rows.slice(0,rows.length-plan.dropEnd)];}start=plan.start;end=plan.end;assert.equal(rows.length,end-start);assert.deepEqual(rows.map(r=>r.id),index.slice(start,end).map(r=>r.id));peak=Math.max(peak,rows.length);assert(peak<=pageSize*maxPages);steps++;return true;}
while(advance('next'));assert.equal(end,total);assert.equal(new Set(visited).size,total);assert.equal(visited.length,total);while(advance('previous'));assert.equal(start,0);assert.equal(peak,144);assert.equal(planUnifiedWindow({start:1,end:49,total},'next'),null);
const recent=query(0,{sort:'recent'}).rows;assert.deepEqual(recent.slice(0,2).map(r=>r.id),[books[4].id,books[8].id]);assert.equal(query(0,{scope:'recent'}).rows[0].id,books[4].id);assert.equal(query(0,{sort:'title',scope:'recent'}).rows[0].id,books[4].id);
const anchorRow=index[4321];query(0);assert.equal(unifiedAnchorOffset(index,{anchorId:JSON.stringify([anchorRow.kind,anchorRow.id])}),Math.floor(4321/pageSize)*pageSize);assert.equal(unifiedAnchorOffset(index,{anchorId:JSON.stringify(['linked',anchorRow.id])}),null);
const random=seed=>query(0,{sort:'random',randomSeed:seed}).rows.map(r=>r.id);assert.deepEqual(random('A'),random('A'));assert.notDeepEqual(random('A'),random('B'));const common=localCatalogQuery(new URLSearchParams({sort:'random',randomSeed:'A'}),{}, {standaloneProjection:true});assert.deepEqual(random('A'),index.slice().sort(common.compare).slice(0,pageSize).map(r=>r.id));
// Real common anchor functions with distinct namespaces for colliding IDs.
const selector='.standalone-unified-entry[data-unified-id]',identity=card=>JSON.stringify([card.dataset.unifiedKind,card.dataset.unifiedId]);let firstTop=20,secondTop=150;const a={dataset:{unifiedKind:'linked',unifiedId:'same'},getBoundingClientRect:()=>({top:firstTop,bottom:firstTop+100})},b={dataset:{unifiedKind:'opfs',unifiedId:'same'},getBoundingClientRect:()=>({top:secondTop,bottom:secondTop+100})};let mounted=[a,b];const box={scrollTop:300,clientHeight:500,scrollHeight:2000,getBoundingClientRect:()=>({top:0}),querySelectorAll:s=>{assert.equal(s,selector);return mounted;}};const options={cardSelector:selector,cardIdentity:identity,preferAnchor:true};const snapshot=captureShelfScrollView(box,[identity(a)],options);assert.equal(snapshot.anchorId,identity(b));mounted=[b];secondTop=50;assert(restoreShelfScrollView(box,snapshot,options));assert.equal(box.scrollTop,200);
console.log(JSON.stringify({pass:'standalone-stage64-bounded-card-window',total,steps,peakMounted:peak,pageSize,reverseRestored:true,sortParity:true,seedStable:true,sourceQualifiedAnchor:true,browser:false}));
