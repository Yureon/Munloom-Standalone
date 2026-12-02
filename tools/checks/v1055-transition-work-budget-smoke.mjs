#!/usr/bin/env node
import assert from 'node:assert/strict';
import {createReaderPageSurface, PAGE_ANIMATION_MAX_SOURCE_ELEMENTS, PAGE_ANIMATION_MAX_SOURCE_CHARS}
  from '../../public/scripts/rebuild/features/reader/paged-page-surface.mjs';

const element = (kind='div') => ({kind,style:{},dataset:{},children:[],childNodes:[],hidden:false,
  setAttribute(){},removeAttribute(){},
  appendChild(n){this.children.push(n);this.childNodes=this.children;return n;},
  insertBefore(n){return this.appendChild(n);},
  replaceChildren(...nodes){this.children=nodes;this.childNodes=this.children;},
  remove(){},querySelectorAll(){return[];},cloneNode(){return element(kind);}
});
let imported=0,queryCount=0;
let descendants=[],text='small paragraph';
const row={
  get textContent(){return text;},
  querySelectorAll(sel){assert.equal(sel,'*');queryCount++;return descendants;},
  getBoundingClientRect(){return{left:10,top:20,bottom:2000,width:350,height:1980};}
};
const content=element('content');
content.querySelectorAll=sel=>{assert.equal(sel,'.reader-vrow');return[row];};
content.getBoundingClientRect=()=>({left:10,width:350});
const ownerDocument={
  createElement:()=>element(),
  implementation:{createHTMLDocument:()=>({importNode(){imported++;return element('clone');}})},
  defaultView:{getComputedStyle:()=>({fontFamily:'sans-serif',fontSize:'18px',lineHeight:'28px',letterSpacing:'0px',color:'#222',textAlign:'left'})}
};
const reader=element('reader');reader.ownerDocument=ownerDocument;reader.clientWidth=800;reader.clientHeight=800;
reader.getBoundingClientRect=()=>({left:0,top:0,bottom:800});
const surface=createReaderPageSurface(reader,content);
const args={count:1,offset:500,firstClip:0,secondClip:0,insetTop:0,insetBottom:0,
  maxSourceElements:PAGE_ANIMATION_MAX_SOURCE_ELEMENTS,maxSourceChars:PAGE_ANIMATION_MAX_SOURCE_CHARS};

descendants=Array.from({length:PAGE_ANIMATION_MAX_SOURCE_ELEMENTS+1},()=>({tagName:'SPAN'}));
assert.equal(surface.snapshot(args),null,'huge DOM must skip animation snapshots');
assert.equal(imported,0,'preflight must stop before deep import');
const scans=queryCount;
assert.equal(surface.snapshot(args),null,'repeated skipped transition must be cheap');
assert.equal(queryCount,scans,'source-node budget is cached within a revision');
assert.equal(imported,0);

// This cap affects only animation; an explicit reader-capture snapshot remains
// available and the canonical page is never removed.
const direct=surface.snapshot({...args,maxSourceElements:Infinity,maxSourceChars:Infinity});
assert(direct,'unbudgeted capture must still create the complete snapshot');
assert(imported>0);direct.remove();

// A lone enormous text node also requires limiting even when few elements
// are present. The source coordinate must not be shortened or resegmented.
text='가'.repeat(PAGE_ANIMATION_MAX_SOURCE_CHARS+1);
descendants=[{tagName:'SPAN'}];surface.invalidate();
const beforeTextImports=imported;
assert.equal(surface.snapshot(args),null,'huge one-node text should skip animation');
assert.equal(imported,beforeTextImports);

// Once content is changed, invalidation must allow the animation to return.
text='정상 페이지';descendants=[{tagName:'SPAN'}];surface.invalidate();
const after=surface.snapshot(args);
assert(after,'affordable snapshot must be accepted after a real source change');
after.remove();

// A two-page spread may duplicate the same long virtual row twice: count the
// work on each leaf rather than deduplicating it by DOM identity.
descendants=Array.from({length:900},()=>({tagName:'SPAN'}));surface.invalidate();
assert.equal(surface.snapshot({...args,count:2}),null,'two leaves must count both copies');
const stats=surface.getDiagnostics();
assert(stats.animationSnapshotSkips>=4);
assert.equal(stats.lastAnimationWork.reason,'element-budget');
const success=surface.snapshot({...args,count:2,maxSourceElements:3000});
assert(success,'the budget must not alter the rendered source when sufficient');
success.remove();
surface.dispose();
console.log(JSON.stringify({pass:'v1055-transition-work-budget',stats:surface.getDiagnostics(),imported,queryCount,
  keptCanonicalSource:true,browserMeasurement:false}));

// Exercise the real controller with an oversized illustrated-reader-style
// source row: page movement must commit even when the animation is skipped.
const {fixture} = await import('../test-fixtures/reader-page-dom.mjs');
const f=fixture(390,844,{length:36000,pageCount:2});
const mounted=f.app.els.content.querySelectorAll('.reader-vrow')[0];
mounted.textContent='가'.repeat(PAGE_ANIMATION_MAX_SOURCE_CHARS+1);
const originalQuery=f.app.els.content.querySelectorAll.bind(f.app.els.content);
let illustrationScans=0;
f.app.els.content.querySelectorAll=selector=>{
  if (selector==='.reader-illustration') illustrationScans++;
  return originalQuery(selector);
};
f.controller.refresh({layout:true});f.frame();
illustrationScans=0;
const moving=f.controller.turn(1,'v1055-large-text');
for(let i=0;i<24;i++){await Promise.resolve();f.frame();}
assert.equal(await moving,true,'skipped animation must never block the fileChar turn');
assert.equal(f.metrics.moves,1,'one successful logical movement');
assert.equal(f.metrics.animations.length,0,'large text row must not request an animation');
assert(f.controller.getContentCursorDiagnostics().projection.animationSnapshotSkips>0,
  'skipped work should be observable in diagnostics');
assert(illustrationScans<=4,'settle-only frames should not repeatedly scan figures');
f.controller.dispose();
console.log(JSON.stringify({pass:'v1055-controller-large-row',moves:f.metrics.moves,illustrationScans,
  logicalCursorMoved:true,animationSkipped:true}));
