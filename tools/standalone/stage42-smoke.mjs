import assert from 'node:assert/strict';
import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {fitTextLeaf,measureTextSpread,previousTextStart,previousTextSpread,validTextBoundary}=await load('provisional-layout.mjs');
const text='가나다😀\n\n한글 문장. '.repeat(1200),fits=s=>Array.from(s).length<=57;
assert.equal(validTextBoundary('a😀b',2),false);assert.equal(fitTextLeaf('a😀b',2,4,fits),null);
assert.deepEqual(fitTextLeaf('😀a',0,3,s=>s.length<=2),{start:0,end:2});
assert.equal(fitTextLeaf('😀',0,2,()=>false),null);
for(const n of [1,2]){let at=0,total='',pages=0;while(at<text.length){const result=measureTextSpread(text,at,n,fits);assert(result);assert.equal(result.start,at);assert(result.end>at);for(const leaf of result.leaves){assert(validTextBoundary(text,leaf.start));assert(validTextBoundary(text,leaf.end));assert(fits(text.slice(leaf.start,leaf.end)));total+=text.slice(leaf.start,leaf.end);}at=result.end;pages++;}assert.equal(total,text);assert(pages>1);}
const first=measureTextSpread(text,0,2,fits),second=measureTextSpread(text,first.end,2,fits);assert.equal(previousTextStart(text,second.end,2,fits),second.start);assert.equal(previousTextStart(text,first.end,2,fits),0);
const reverse=previousTextSpread(text,second.end,2,fits);assert.equal(reverse.start,second.start);assert.equal(reverse.end,second.end);assert.equal(reverse.leaves.map(x=>text.slice(x.start,x.end)).join(''),text.slice(second.start,second.end));
const reflow=measureTextSpread(text,second.start,1,s=>s.length<=30);assert.equal(reflow.start,second.start);assert(reflow.end<second.end);
// The displayed leaf end is also a hard limit on canonical handoff, including
// a paragraph separator where the next renderable block is beyond the leaf.
const {parseDirect}=await load('source-store.mjs'),{resumePreview}=await load('preview-resume.mjs');
const id='local-'+'a'.repeat(64),canonical=await parseDirect(new File(['First paragraph.\n\nSecond paragraph.'],'Novel.txt'),id.slice(6)),snapshot={...canonical,readTextRange:(a,b)=>canonical.text.slice(a,b)};
const hash=canonical.book.contentHash;let calls=0;
const app={state:{current:{novel:{id},contentHash:hash},readerSessionId:1,readerPositionInputVersion:0,loadedChunks:new Map()},api:{book:async()=>snapshot},reader:{goPosition:async a=>{calls++;app.state.loadedChunks.set(a.chunk,{});}}};
const gap=canonical.text.indexOf('\n');assert.equal(await resumePreview(app,id,canonical.text,gap,()=>true,0,null,gap+1),null);assert.equal(calls,0);
assert(await resumePreview(app,id,canonical.text,gap,()=>true,0,null,canonical.text.length));assert.equal(calls,1);
console.log(JSON.stringify({pass:'standalone-stage42-measured-provisional-leaves',unicode:true,completeForwardCoverage:true,previousBoundary:true,reflowAnchor:true,handoffVisibleRange:true,browser:false}));
