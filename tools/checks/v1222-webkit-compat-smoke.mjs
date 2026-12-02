import assert from 'node:assert/strict';
import {capturePageContentCursor,resolvePageContentCursorScrollTop} from '../../public/scripts/rebuild/features/reader/paged-content-cursor.mjs';
import {localSaveError} from '../../public/scripts/rebuild/local/storage-capacity.mjs';
// The line box has a real gap before its first glyph. A cursor captured in
// that gap must restore the original offset rather than snapping to the glyph.
let scrollTop=12;
const node={length:3,textContent:'abc'},root={querySelectorAll:()=>[]};
const rect=(top,bottom)=>({top:top-scrollTop,bottom:bottom-scrollTop,height:bottom-top,width:100});
let from=0,to=3;
const doc={createTreeWalker(){let used=false;return{nextNode:()=>used?null:(used=true,node)};},createRange(){return{selectNodeContents(){from=0;to=3;},setStart(_n,i){from=i;},setEnd(_n,i){to=i;},getBoundingClientRect(){return rect(20,40);}};}};
const row={dataset:{virtualId:'1:b:0',fileCharExact:'1',fileCharStart:'0',fileCharEnd:'3'},ownerDocument:doc,querySelector:()=>root,querySelectorAll:()=>[],getBoundingClientRect:()=>rect(0,60)};
const content={querySelectorAll:()=>[row]},reader={get scrollTop(){return scrollTop;},getBoundingClientRect:()=>({top:0})};
for(const top of [2,12,19,20,25,39]){scrollTop=top;const cursor=capturePageContentCursor(content,reader);assert.equal(cursor.kind,'text-glyph');assert.equal(cursor.glyphOffsetY,top-20);assert.equal(resolvePageContentCursorScrollTop(content,reader,cursor),top);}
const original=new DOMException('fixture raw database failure','UnknownError'),wrapped=localSaveError(original,'book-commit');assert.equal(wrapped.cause,original);assert.equal(wrapped.storageStage,'book-commit');assert.equal(localSaveError(wrapped,'outer'),wrapped);assert.equal(wrapped.storageStage,'book-commit');assert.equal(localSaveError(new DOMException('cancel','AbortError'),'prepare-assets').name,'AbortError');
console.log(JSON.stringify({pass:'v1222-webkit-compat',signedGapRoundTrips:6,rawCausePreserved:true,phasePreserved:true,cancellationPreserved:true}));
