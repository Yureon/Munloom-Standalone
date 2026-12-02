import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const before=process.argv.find(a=>a.startsWith('--before='));
const {capturePageContentCursor,resolvePageContentCursorScrollTop}=await import(before?pathToFileURL(before.slice(9)).href:'../../public/scripts/rebuild/features/reader/paged-content-cursor.mjs');
let rectangles=0;
const rows=Array.from({length:1024},(_,i)=>({dataset:{virtualId:'r'+i,fileCharStart:String(i*10),fileCharEnd:String(i*10+10),fileCharExact:'1'},getBoundingClientRect:()=>{rectangles++;return{top:i*20,bottom:i*20+18};},querySelectorAll:()=>[],querySelector:()=>null}));
const content={querySelectorAll:()=>rows},reader={scrollTop:0,getBoundingClientRect:()=>({top:0})};
const cursor=capturePageContentCursor(content,reader,18000);
assert.equal(cursor?.fileChar,9000);
const fast=rectangles<20;console.log(JSON.stringify({pass:'v1052-filechar-boundary-budget',before:!!before,rectangles,fast}));if(!before)assert(fast);
if(!before){assert.equal(resolvePageContentCursorScrollTop(content,reader,{fileChar:9001,rowId:'r900',kind:'row-start'},0),null);}
