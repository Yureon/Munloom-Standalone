#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {MAX_CHAPTER_PATTERN_LENGTH,normalizeChapterPattern} from '../../public/scripts/rebuild/local/chapter-parser.mjs';
import {trustedChapterIndex} from '../../public/scripts/rebuild/features/reader/chapter-navigation.mjs';
import {chapterAt} from '../../public/scripts/rebuild/features/reader/chapter-anchors.mjs';
function element(tag,attrs={},children=[]) {
  const flags=new Set(),events=new Map();
  const node={tag,attrs:{...attrs},children:[],style:{},events,hidden:attrs.hidden!=null,id:attrs.id || '',value:'',textContent:attrs.text || '',scrollTop:0,clientHeight:500,offsetTop:0,offsetHeight:48,focus(){},get firstElementChild(){return this.children[0]||null;},get firstChild(){return this.children[0]||null;},insertBefore(child,before){child.parentElement=this;const i=this.children.indexOf(before);this.children.splice(i<0?this.children.length:i,0,child);return child;},
    classList:{add:key=>flags.add(key),remove:key=>flags.delete(key),contains:key=>flags.has(key)},
    appendChild(child){child.parentElement=this;this.children.push(child);return child;},replaceChildren(){this.children=[];},
    setAttribute(key,value){this.attrs[key]=value;},removeAttribute(key){delete this.attrs[key];},
    addEventListener:(key,fn)=>events.set(key,fn),remove(){const p=this.parentElement;if(p)p.children=p.children.filter(child=>child!==this);},
    querySelector(selector){const all=[...this.children];while(all.length){const n=all.shift();if(selector==='[aria-current]' && n.attrs['aria-current'])return n;all.push(...n.children);}return null;}
  };
  for(const child of children)node.appendChild(child);return node;
}
const body=element('body');let focus=0,deactivated=0,jumped='';
const document={body,createElement:tag=>element(tag),head:{appendChild:link=>queueMicrotask(()=>link.onload())}};
const source=fs.readFileSync(new URL('../../public/scripts/rebuild/features/reader/chapter-drawer.mjs',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace('export async function','async function');
const create=vm.runInNewContext(source+'\ncreateChapterDrawer',{document,createEl:element,REBUILD_VERSION:'rebuild-v931',chapterAt,trustedChapterIndex,normalizeChapterPattern,MAX_CHAPTER_PATTERN_LENGTH,focusNavigationControl:()=>true,setTimeout,clearTimeout,requestAnimationFrame:fn=>{fn();return 1;},cancelAnimationFrame:()=>{},activateModalFocus:()=>{focus++;return()=>deactivated++;}});
const rows=Array.from({length:20000},(_,i)=>({id:'ep:'+i,number:i,title:`회차 제목 ${i}`,start:i*100,end:(i+1)*100}));
const app={state:{current:{chunk:1,internalChapters:{chapters:rows,chunkBounds:[[0,2000000]]}}},els:{navInfo:element('button')},reader:{getViewportAddress:()=>({chunk:1,charIndex:1456700})}};
const drawer=await create(app,{jump:async id=>{jumped=id;}});assert(drawer.open());
const dialog=body.children[0].children[0],list=dialog.children.find(node=>node.attrs.class==='reader-chapter-list');
const search=dialog.children.find(node=>node.attrs.class==='reader-chapter-search'),pagination=dialog.children.find(node=>node.attrs.class==='reader-chapter-pagination');
assert.equal(list.children.length,100,'large books render a bounded 100-row window');assert.equal(list.children[0].children[0].children[0].textContent,'EP.14500');
assert(list.querySelector('[aria-current]'));
pagination.children[1].onclick();assert.equal(list.children[0].children[0].children[0].textContent,'EP.14600');
pagination.children[0].onclick();assert.equal(list.children[0].children[0].children[0].textContent,'EP.14500');
search.value='EP.19999';search.events.get('input')();assert.equal(list.children.length,1);assert.equal(list.children[0].children[0].children[1].textContent,'회차 제목 19999');
await list.children[0].children[0].events.get('click')();assert.equal(jumped,'ep:19999');assert(body.children[0].hidden);
assert.equal(focus,1);assert.equal(deactivated,1);
drawer.open();search.value='없는 제목';search.events.get('input')();assert.equal(list.children[0].textContent,'일치하는 회차가 없습니다.');
drawer.dispose();assert.equal(body.children.length,0);assert.equal(drawer.open(),false);assert.equal(deactivated,2);
// Empty index must remain operable for chapter-pattern setup.
app.state.current={chunk:1,internalChapters:null};const empty=await create(app,{jump:async()=>{},applyPattern:async()=>true});assert(empty.open());const emptyDialog=body.children[0].children[0];assert.equal(emptyDialog.children.find(n=>n.attrs.class==='reader-chapter-list').firstElementChild.textContent,'감지된 회차가 없습니다.');empty.dispose();assert.equal(body.children.length,0);
console.log(JSON.stringify({pass:'v931-chapter-drawer-pass',chapters:20000,maxMountedChapterButtons:100,currentChapterWindow:true,previousAndNextWindows:true,numberAndTitleSearch:true,selectionJump:true,focusLifecycle:true,cleanup:true,browserMeasurement:false}));
