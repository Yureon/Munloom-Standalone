import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {allowUnifiedRow,buildUnifiedIndex,searchUnifiedIndex}=await load('unified-search.mjs');
const {filterLocalCatalog}=await load('scripts/rebuild/local/catalog.mjs');
const books=[{id:'normal',title:'Normal'}, {id:'adult',title:'Adult',tags:['19세']},{id:'tagged',title:'Tagged'}, {id:'hidden',title:'Hidden',localHiddenAt:1}];
const state={novelUserTags:{tagged:['19세']}};
const sources=[{token:'1'.repeat(64),name:'Linked.txt',kind:'linked'},{token:'2'.repeat(64),name:'Vault.txt',kind:'opfs'},{token:'3'.repeat(64),name:'Folder',kind:'folder'}];
const remote={profiles:[{id:'p',label:'NAS'}],recent:[{profileId:'p',key:'r',mode:'full',name:'Recent remote.txt'}],indexes:[{profileId:'p',at:1,rows:[{name:'Indexed remote.txt',key:'i',trail:[],path:'/'}]}]};
const build=showAdultWorks=>{const preference={showAdultWorks,skipSort:true};return buildUnifiedIndex(filterLocalCatalog(books,new URLSearchParams(),state,preference),sources,remote).filter(row=>allowUnifiedRow(row,preference));};
const all=build(true),safe=build(false);assert.equal(all.length,7);assert.deepEqual(safe.map(r=>r.id),['normal']);assert.equal(searchUnifiedIndex(all,'',{browse:true,kind:'remote-all'}).total,2);assert.equal(searchUnifiedIndex(all,'indexed',{browse:true,kind:'remote-all'}).rows[0].kind,'remote-index');assert.equal(searchUnifiedIndex(all,'remote',{browse:true,kind:'ordinary'}).total,0);
for(const kind of ['linked','opfs','remote','remote-index']){assert(!allowUnifiedRow({kind},undefined));assert(!allowUnifiedRow({kind},{showAdultWorks:false}));assert(allowUnifiedRow({kind},{showAdultWorks:true}));}
const large=buildUnifiedIndex(Array.from({length:10050},(_,i)=>({id:'b'+i,title:'Book '+i})),sources,remote);assert.equal(searchUnifiedIndex(large,'',{browse:true}).total,10054);assert.equal(searchUnifiedIndex(large,'',{browse:true,offset:10000}).rows.length,54);
console.log(JSON.stringify({pass:'standalone-stage55-main-source-shelf',mixedRows:all.length,adultHiddenRows:safe.length,remoteScope:2,largeRows:large.length,realLocalCatalogPolicy:true,unknownClassificationHidden:true,browser:false}));
