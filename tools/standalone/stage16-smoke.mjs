import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import vm from 'node:vm';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]);const load=name=>import(pathToFileURL(path.join(root,name)).href);
const {buildRecentReadingRows,recentCandidateIds,RECENT_BOOK_LOOKUP_LIMIT}=await load('unified-search.mjs');
const token=n=>n.toString(16).padStart(64,'0'),id=n=>'local-'+token(n);
const books=[{id:id(1),title:'Ordinary'},{id:id(2),title:'Hidden',localHiddenAt:1},{id:id(3),title:'Deleted',localDeletedAt:1},{id:id(4),title:'Unread'}];
const sources=[{kind:'linked',token:token(5),name:'Linked.txt'},{kind:'opfs',token:token(6),name:'OPFS.epub'},{kind:'folder',token:token(7),name:'Folder'},{kind:'opfs',token:token(8),name:'Unread source'}];
const remote={profiles:[{id:'p',label:'NAS'},{id:'q',label:'NAS2'}],recent:[{profileId:'p',name:'Old route',key:'old',mode:'range',token:token(9),at:30},{profileId:'q',name:'New route',key:'new',mode:'range',token:token(9),at:50},{profileId:'p',name:'Remote opened',key:'opened',mode:'full',token:token(10),at:70},{profileId:'gone',name:'Orphan',key:'orphan',mode:'full',token:token(11),at:100}]};
const snap=(n,ts)=>({novelId:id(n),ts,chunk:1,globalBlockIndex:0});
const history={progress:[{byNovel:{[id(5)]:snap(5,80),[id(6)]:snap(6,60),[id(9)]:snap(9,90),[id(7)]:snap(7,150),[id(12)]:snap(12,200),[id(4)]:snap(99,250)}},{lastRead:snap(1,40)}],recents:[[{novelId:id(1),ts:45},{novelId:id(2),ts:110},{novelId:id(3),ts:120}]],shelfRecent:{[id(1)]:20}};
const rows=buildRecentReadingRows(books,sources,remote,history);assert.deepEqual(rows.map(r=>r.title),['New route','Linked.txt','Remote opened','OPFS.epub','Ordinary']);assert.deepEqual(rows.map(r=>r.hasPosition),[true,true,false,true,true]);assert.deepEqual(rows.map(r=>r.at),[90,80,70,60,45]);assert.equal(buildRecentReadingRows(books,sources,remote,history,2).length,2);assert.equal(recentCandidateIds(history)[0],id(12));assert(!recentCandidateIds(history).includes(id(4)));
const big={shelfRecent:Object.fromEntries(Array.from({length:10000},(_,i)=>[id(i),i+1]))};const candidates=recentCandidateIds(big);assert.equal(candidates.length,RECENT_BOOK_LOOKUP_LIMIT);assert.equal(candidates[0],id(9999));assert.equal(candidates.at(-1),id(9800));
// Only the generated Standalone store has the sparse lookup adapter. Exercise
// the empty path without a browser, then qualify real IDB in browser-smoke.
const {readRecentBookRecords}=await load('scripts/rebuild/local/library-store.mjs');assert.deepEqual(await readRecentBookRecords(['invalid']),[]);
// A static module graph, not a browser timing claim. Archive code must remain
// in the offline manifest but be absent from the shelf's eager closure.
const seen=new Set(),ctx=vm.createContext({});let bytes=0;
function walk(name){if(seen.has(name))return;seen.add(name);const text=fs.readFileSync(path.join(root,name),'utf8');bytes+=Buffer.byteLength(text);for(const dep of new vm.SourceTextModule(text,{context:ctx}).dependencySpecifiers)walk(path.posix.normalize(path.posix.join(path.posix.dirname(name),dep)));}
walk('standalone-library.mjs');const files=JSON.parse(fs.readFileSync(path.join(root,'standalone-assets.json'),'utf8')).files;
for(const name of ['cbz-import','epub-import','illustrated-import']){const module='scripts/rebuild/local/'+name+'.mjs';assert(files[module]);assert(!seen.has(module),module);}
console.log(JSON.stringify({pass:'standalone-stage16-recent-and-lazy-parsers',recentRows:rows.length,excludedUnknown:true,revisionDedup:true,historyCandidates:candidates.length,candidateFixture:10000,eagerModules:seen.size,eagerBytes:bytes,archiveOfflineAssets:true}));
