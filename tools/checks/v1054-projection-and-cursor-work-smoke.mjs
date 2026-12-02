#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  capturePageContentCursor,resolvePageContentCursorScrollTop,createPageCursorMeasurementContext,
} from '../../public/scripts/rebuild/features/reader/paged-content-cursor.mjs';
import {createReaderPageSurface} from '../../public/scripts/rebuild/features/reader/paged-page-surface.mjs';

// Real string-to-source mapping, mocked synchronous DOM geometry. A shared
// cursor context must save work without changing any captured fileChar.
let listReads=0, rectReads=0, treeWalkers=0;
const textNode={length:16,textContent:'abcdefghijklmnop'};
const textRoot={querySelectorAll:()=>[]};
const ownerDocument={
  createTreeWalker(root){assert.equal(root,textRoot);treeWalkers++;let used=false;return{nextNode(){if(used)return null;used=true;return textNode;}};},
  createRange(){let start=0,end=16;return{
    selectNodeContents(){start=0;end=16;},setStart(_node,offset){start=offset;},setEnd(_node,offset){end=offset;},
    getBoundingClientRect(){const last=Math.max(start,end-1);const top=last<6?200:last<12?260:320;return{top,bottom:top+24,height:24};}
  };}
};
let rowTop=150;
const row={ownerDocument,dataset:{virtualId:'chapter:1',fileCharExact:'1',fileCharStart:'100',fileCharEnd:'116'},
  querySelectorAll(sel){assert.equal(sel,'.reader-illustration[data-file-char]');return [];},
  querySelector(sel){assert.equal(sel,'.reader-block-text');return textRoot;},
  getBoundingClientRect(){rectReads++;return{top:rowTop,bottom:rowTop+240,width:350,height:240};}
};
const content={querySelectorAll(sel){assert.equal(sel,'.reader-vrow-body[data-virtual-id]');listReads++;return[row];}};
const reader={scrollTop:0,getBoundingClientRect:()=>({top:0})};
const offsets=[220,250,280,250,220];
const direct=offsets.map(y=>capturePageContentCursor(content,reader,y));
const directCost={listReads,rectReads,treeWalkers};
listReads=rectReads=treeWalkers=0;
const context=createPageCursorMeasurementContext(content,reader);
const cached=offsets.map(y=>capturePageContentCursor(content,reader,y,context));
assert.deepEqual(cached,direct,'cache must preserve exact UTF-16 cursor identities');
assert.equal(listReads,1,'read mounted rows once per calculation');
assert.equal(rectReads,1,'reuse one source geometry per calculation');
assert.equal(treeWalkers,1,'build source-run mapping once per calculation');
assert.equal(resolvePageContentCursorScrollTop(content,reader,cached[1],0,context),
  resolvePageContentCursorScrollTop(content,reader,cached[1]),'restoration matches uncached cursor');
// A new synchronous layout calculation must not reuse an old rectangle.
rowTop=400;const newContext=createPageCursorMeasurementContext(content,reader);
assert.notDeepEqual(capturePageContentCursor(content,reader,250,newContext),cached[1],
  'new layout calculation must see changed virtual row geometry');
assert.equal(newContext.rows?.length,1);

// Model the page surface's actual row projection contract and check that a
// massive reused row no longer rescans source descendants per paint.
const element=(className='')=>({className,children:[],childNodes:[],style:{},dataset:{},hidden:false,
  removeAttribute(){},setAttribute(){},
  appendChild(n){n.parent=this;this.children.push(n);this.childNodes=this.children;return n;},
  insertBefore(n){return this.appendChild(n);},
  replaceChildren(...nodes){this.children=nodes;this.childNodes=this.children;},
  remove(){},querySelectorAll(){return[];},
  cloneNode(){return element(this.className);}
});
let sourceScans=0,imports=0;
const surfaceDoc={
  createElement:()=>element(),
  implementation:{createHTMLDocument:()=>({importNode(){imports++;return element('reader-vrow');}})},
  defaultView:{getComputedStyle:()=>({fontFamily:'serif',fontSize:'20px',fontWeight:'400',lineHeight:'30px',letterSpacing:'0px',color:'#222',textAlign:'left'})}
};
const sourceRow={querySelectorAll(sel){if(sel==='*')sourceScans++;return [];},
  getBoundingClientRect(){return{left:12,top:25,bottom:1325,width:320,height:1300};}
};
const body=element('content');body.querySelectorAll=sel=>sel==='.reader-vrow'?[sourceRow]:[];
body.getBoundingClientRect=()=>({left:12,width:320});
const viewport=element('reader');viewport.ownerDocument=surfaceDoc;viewport.clientWidth=750;viewport.clientHeight=850;
viewport.getBoundingClientRect=()=>({left:0,top:0,bottom:850});
const surface=createReaderPageSurface(viewport,body);
for(const offset of [0,20,50]){
  surface.snapshot({count:1,offset,firstClip:0,secondClip:0}).remove();
}
assert.equal(sourceScans,1,'source element query results reused across page snapshots');
const firstImports=imports;
surface.invalidate();
surface.snapshot({count:1,offset:0,firstClip:0,secondClip:0}).remove();
assert.equal(sourceScans,2,'content invalidation must discard source-descriptor cache');
assert(imports>firstImports,'invalidation still paints freshly cloned DOM');
surface.dispose();
console.log(JSON.stringify({pass:'v1054-projection-and-cursor-work',cursor:{directCost,cachedCost:{listReads:1,rectReads:1,treeWalkers:1}},projection:{scansBeforeInvalidation:1,scansAfterInvalidation:sourceScans,imports}}));
