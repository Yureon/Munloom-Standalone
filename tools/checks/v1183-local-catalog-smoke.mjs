import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import {localCatalogBook,filterLocalCatalog,localFacets} from '../../public/scripts/rebuild/local/catalog.mjs';
import {LocalLibraryApi} from '../../public/scripts/rebuild/local/library-api.mjs';
const books=[{id:'a',title:'작품 2',folderPath:'판타지 > 연재',tags:['모험'],illustrationCount:2},{id:'b',title:'작품 10',folderPath:'판타지/완결',tags:['모험'],hasLocalMetadata:true},{id:'c',title:'다른 작품',folderPath:'기타',tags:['19세'],illustrationCount:0},{id:'d',title:'삭제',localDeletedAt:1}];
assert.equal(localCatalogBook(books[0]).hasIllustrations,true);
assert.equal(localCatalogBook(books[1]).hasIllustrations,false);
assert.equal(localCatalogBook(books[2]).hasIllustrations,false);
assert.equal(localCatalogBook(books[0]).categoryPath,'판타지 > 연재');
const state={favorites:['b'],recents:[{novelId:'b',ts:10}],novelUserTags:{a:['개인']}};
const query=(s,opt)=>filterLocalCatalog(books,new URLSearchParams(s),state,opt).map(b=>b.id);
assert.deepEqual(query('folder=판타지'),['a','b']);
assert.deepEqual(query('folder=판타지&excludeFolder=판타지/연재'),['b']);
assert.deepEqual(query('tag=개인'),['a']);
assert.deepEqual(query('scope=favorites'),['b']);
assert.deepEqual(query('scope=recent'),['b']);
assert.deepEqual(query('metadataStatus=applied'),['b']);
assert.deepEqual(query('folder=판타지&excludeTag=모험'),[]);
assert.deepEqual(query('q=다른',{showAdultWorks:false}),[]);
assert.equal(localFacets(books.slice(0,3),state).folders.find(x=>x.value==='판타지').count,2);
const page=Api=>Api.prototype.page.call({disposed:false,serial:0},books.slice(0,3),new URLSearchParams('limit=2'));
const expected=await page(LocalLibraryApi);assert.equal(expected.items[0].hasIllustrations,true);assert.equal(expected.hasMore,true);
let bundleParity=false;
if(process.env.TXT_READER_REQUIRE_BUNDLE_PARITY==='1'){
 const dir=fileURLToPath(new URL('../../public/scripts/rebuild/bundles/',import.meta.url));
 const files=fs.readdirSync(dir).filter(f=>f.endsWith('.mjs')).filter(f=>/export\s*\{[^}]*\bLocalLibraryApi\b[^}]*\}/.test(fs.readFileSync(path.join(dir,f),'utf8')));
 assert(files.length>0,'Bundled LocalLibraryApi export not found');
 for(const f of files){const mod=await import(pathToFileURL(path.join(dir,f)));assert.equal(typeof mod.LocalLibraryApi,'function');assert.deepEqual(await page(mod.LocalLibraryApi),expected,'Rebuild frontend: '+f);}
 bundleParity=true;
}
console.log(JSON.stringify({pass:'v1183-local-catalog',illustrationFlag:true,localFilters:true,pagination:true,bundleParity}));
