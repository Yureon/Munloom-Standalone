import assert from 'node:assert/strict';
import {readVirtualAnchorOffsetPx,isReaderNearVirtualBottom,resolveEpisodeBottomAnchorThreshold,capturePositionCorrectionScope,isPositionCorrectionScopeCurrent} from '../../public/scripts/rebuild/features/reader/virtual-layout-anchor-utils.mjs';
let cases=0;
for(const height of [undefined,0,1,320,768,1920,8000])for(const chunk of [undefined,0,1,1000,12000,100000]){
 const v=Math.max(1,Number(height)||1),h=Math.max(1,Number(chunk)||1);
 assert.equal(resolveEpisodeBottomAnchorThreshold({clientHeight:height},{height:chunk}),Math.max(900,Math.min(4200,Math.max(900,v*2.2,h*.12))));cases++;
 for(const scrollTop of [0,1,100,10000]){assert.equal(isReaderNearVirtualBottom({scrollHeight:12000,scrollTop,clientHeight:height}),12000-scrollTop-v<Math.max(240,v*.5));cases++;}
}
for(const offsetPx of [undefined,NaN,Infinity,-100,-1,0,1,100,'5'])for(const bodyAnchorAdjusted of [true,false]){const n=Number(offsetPx);assert.equal(readVirtualAnchorOffsetPx({offsetPx,bodyAnchorAdjusted}),!Number.isFinite(n)?0:bodyAnchorAdjusted?n:Math.max(0,n));cases++;}
let scopeCases=0;
for(const field of ['current','session','chapter','input']){
 const chapter={},current={chapterView:chapter};const app={state:{current,readerSessionId:1,readerPositionInputVersion:2}};
 const scope=capturePositionCorrectionScope(app);assert(isPositionCorrectionScopeCurrent(app,scope));scopeCases++;
 if(field==='current')app.state.current={chapterView:chapter};
 if(field==='session')app.state.readerSessionId++;
 if(field==='chapter')current.chapterView={};
 if(field==='input')app.state.readerPositionInputVersion++;
 assert(!isPositionCorrectionScopeCurrent(app,scope));scopeCases++;
}
const blank={state:{current:null,readerSessionId:0}};assert(isPositionCorrectionScopeCurrent(blank,capturePositionCorrectionScope(blank)));scopeCases++;
console.log(JSON.stringify({pass:'v1222-anchor-geometry',cases,scopeCases,pureFunctions:5}));
