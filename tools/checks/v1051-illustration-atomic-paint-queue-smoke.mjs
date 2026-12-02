import assert from 'node:assert/strict';
import {classifyPageIllustration,classifyPageIllustrationBox,createCanonicalIllustrationGate}
  from '../../public/scripts/rebuild/features/reader/paged-illustration-visibility.mjs';
import {fixture} from '../test-fixtures/reader-page-dom.mjs';
import {createReaderPageController} from '../../public/scripts/rebuild/features/reader/paged-mode.mjs';
let checks=0;
const image=(top,bottom)=>({top,bottom});
for(const [rect,start,end,result] of [
  [image(720,1200),0,900,'partial'], // captured screenshot's lower-edge slice
  [image(0,800),0,900,'full'],
  [image(1000,1480),0,900,'absent'],
  [image(-60,240),0,900,'partial'],
  [image(100,500),0,900,'full'],
  [image(0,900),0,900,'full']]) {
  assert.equal(classifyPageIllustration(rect,start,end),result);checks++;
}
assert.equal(classifyPageIllustrationBox(720,1200,0,900),'partial');checks++;
let scroll=0,styleWrites=0;
const style={_value:'',get visibility(){return this._value;},set visibility(value){this._value=value;styleWrites++;}};
const element={style,getBoundingClientRect(){return {top:720-scroll,bottom:1200-scroll};}};
const reader={clientHeight:900,getBoundingClientRect(){return {top:0,bottom:900};}};
const content={querySelectorAll(){return [element];}};
const gate=createCanonicalIllustrationGate(reader,content);
assert.equal(gate.update(),1);checks++;
assert.equal(style.visibility,'hidden');checks++;
assert.equal(gate.update(),1);assert.equal(styleWrites,1);checks++;
scroll=720;gate.update();assert.equal(style.visibility,'');checks++;
scroll=0;gate.update();gate.dispose();assert.equal(style.visibility,'');checks++;
// A missing source cursor causes an unresolved turn. Four queued taps should
// not trigger four more layout-settling transactions at that same position.
const f=fixture(390,844,{length:14000,pageCount:2,createController:(app,options)=>{
  const content=app.els.content;const oldQuery=content.querySelectorAll.bind(content);
  content.querySelectorAll=selector=> {
    if(selector==='.reader-vrow-body[data-virtual-id]')return []; // no authoritative source cursor
    return oldQuery(selector);
  };
  return createReaderPageController(app,options);
}});
const pending=[f.controller.turn(1,'tap'),f.controller.turn(1,'tap'),f.controller.turn(1,'tap'),f.controller.turn(1,'tap')];
for(let i=0;i<60;i++){await Promise.resolve();f.frame();}
assert.deepEqual(await Promise.all(pending),[false,false,false,false]);checks++;
assert.equal(f.metrics.moves,0);checks++;
const previous=f.metrics.extensions;
const again=f.controller.turn(1,'tap');for(let i=0;i<24;i++){await Promise.resolve();f.frame();}
assert.equal(await again,false);checks++;
assert(f.metrics.extensions<=previous+1,'repeated tap must not create an unbounded extension storm');checks++;
f.controller.dispose();
console.log(JSON.stringify({pass:'v1051-atomic-illustration-and-failure-queue',checks,styleWrites,extensions:f.metrics.extensions}));
