#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import {applyViewportFit} from '../../public/scripts/rebuild/features/ui/viewport-fit.mjs';
const require = createRequire(import.meta.url);
const {createMetadataCandidateShardStore} = require('../../server/services/metadata-candidate-shard-store.js');

const vars=new Map(), rootData={}, bodyClasses=new Set();
let writes=0, dispatches=0, measures=0;
const root={clientWidth:400,clientHeight:800,dataset:rootData,style:{
  setProperty:(k,v)=>{writes++;vars.set(k,v)},getPropertyValue:k=>vars.get(k)||''
}};
const body={classList:{contains:()=>false,toggle:(k,v)=>{if(v)bodyClasses.add(k);else bodyClasses.delete(k)}}};
const box={width:360,height:40,left:0,right:360,top:0,bottom:40};
const safeBar={dataset:{},getBoundingClientRect(){measures++;return box}};
const slot=rect=>({getBoundingClientRect:()=>rect});
const app={state:{prefs:{}},isMobileProfile:true,els:{safeAreaBar:safeBar,
  safeClock:slot({left:0,right:30,top:0,bottom:20,width:30,height:20}),
  toolbarNetworkMode:slot({left:40,right:90,top:0,bottom:20,width:50,height:20}),
  safeProgress:slot({left:100,right:180,top:0,bottom:20,width:80,height:20})}};
globalThis.window={innerWidth:400,innerHeight:800,visualViewport:{width:400,height:800,offsetTop:0,offsetLeft:0},
  matchMedia:()=>({matches:false}),dispatchEvent:()=>{dispatches++},navigator:{}};
Object.defineProperty(globalThis,'navigator',{value:{userAgent:'Chrome'},configurable:true});
globalThis.document={documentElement:root,body,hidden:false,getElementById:()=>null,fullscreenElement:null};
globalThis.CustomEvent=class {constructor(type,options){this.type=type;this.detail=options.detail}};
const first=applyViewportFit(app,'install');
assert.equal(first.visualHeight,800);
assert.equal(writes,10,'initial CSS variables must be written');
const baseMeasures=measures;
for(let i=0;i<20;i++)applyViewportFit(app,'visual-viewport-scroll');
assert.equal(writes,10,'identical passive events must not rewrite CSS');
assert.equal(measures,baseMeasures,'identical passive events must skip collision measurement');
assert.equal(dispatches,1,'duplicate viewport events should not propagate');
assert.equal(app.state.viewportFitNoopEvents,20);
window.visualViewport.offsetTop=24;
applyViewportFit(app,'visual-viewport-scroll');
assert.equal(vars.get('--viewport-offset-top'),'24px');
assert.equal(dispatches,2);
assert(measures>baseMeasures,'real geometry change must refit');
const changed=measures;
applyViewportFit(app,'settings-changed');
assert(measures>changed,'explicit refresh must recheck unchanged geometry');
const styleWrites=writes;
applyViewportFit(app,'settings-changed');
assert.equal(writes,styleWrites,'repeated explicit refresh should preserve existing CSS values');
app.state.prefs.safeBottomInsetExtra=30;
applyViewportFit(app,'visual-viewport-resize');
assert.equal(vars.get('--safe-browser-bottom-extra'),'30px','safe settings change must bypass no-op even for passive event');
assert.equal(dispatches,5);

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'v1060-candidates-'));
try {
  const manifest={version:1,shardCount:8,revisions:[1,0,0,0,0,0,0,0]};
  const content={schemaVersion:1,shardIndex:0,candidateRevision:1,candidates:{
    'candidate-1':{id:'candidate-1',workKey:'novel-one',updatedAt:'2026-01-01T00:00:00Z'}
  }};
  const file=path.join(dir,'shard-00.json.gz');
  fs.writeFileSync(file,zlib.gzipSync(JSON.stringify(content)));
  const get=()=>createMetadataCandidateShardStore({baseDir:dir,shardCount:8});
  const inline=get().loadBoundedIsolated(manifest,{}, {maxCandidates:10,protectedIds:new Set(['candidate-1'])});
  assert.equal(inline.source,'candidate-shards-bounded-inline');
  assert(inline.startupLoadMs>=0);
  assert.equal(inline.retained,1);
  assert.equal(inline.candidates['candidate-1'].id,'candidate-1');
  const isolated=get().loadBoundedIsolated(manifest,{}, {maxCandidates:10,maxInlineShardBytes:0});
  assert.equal(isolated.source,'candidate-shards-bounded-isolated');
  assert.deepEqual(inline.candidates,isolated.candidates,'inline and isolated outputs must agree');
  const stale={...manifest,revisions:[2,0,0,0,0,0,0,0]};
  assert.throws(()=>get().loadBoundedIsolated(stale,{},{}),/revision 2 is unavailable/);
  // A newer uncommitted primary must not replace the exact committed backup.
  fs.copyFileSync(file,file+'.bak');
  fs.writeFileSync(file,zlib.gzipSync(JSON.stringify({...content,candidateRevision:2,candidates:{'newer':{id:'newer'}}})));
  const recovered=get().loadBoundedIsolated(manifest,{},{});
  assert.equal(recovered.candidates['candidate-1'].id,'candidate-1');
  assert.equal(recovered.candidates.newer,undefined);
  console.log(JSON.stringify({pass:'v1060-viewport-candidate-startup-smoke',passiveNoops:20,initialCssWrites:10,cssWrites:writes,collisionMeasurements:measures,inline: inline.source,isolated:isolated.source,revisionFallback:true}));
} finally {fs.rmSync(dir,{recursive:true,force:true})}
