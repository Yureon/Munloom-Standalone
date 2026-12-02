// Incremental fileChar-compatible manifest: hold only the next reader chunk,
// never the whole TXT. Matches the legacy 24,000-character chunk policy.
import {splitContentBlocks} from '../features/reader/text-blocks.mjs';
export const LOCAL_SEGMENT_CHARS=64*1024;
export class LocalChunkIndex {
 constructor(){this.buffer='';this.cursor=0;this.blockStart=0;this.chunks=[];}
 add(text){
  this.buffer+=text;
  while(this.buffer.length>24000)this.cut(false);
 }
 cut(final){
  let end=this.buffer.length;
  if(!final){
   end=this.buffer.lastIndexOf('\n\n',24000);
   if(end<=12000)end=24000;else end+=2;
   // fileChar indexes are UTF-16 code units; never bisect a surrogate pair.
   if(end>0&&/[\uD800-\uDBFF]/.test(this.buffer[end-1]))end--;
  }
  const content=this.buffer.slice(0,end),blocks=splitContentBlocks(content);
  const charStart=this.cursor,charEnd=charStart+end;
  this.chunks.push({chunk:this.chunks.length+1,charStart,charEnd,blockStart:this.blockStart,blockCount:blocks.length,blocks:blocks.map(b=>({index:b.index,localCharStart:b.start,localCharEnd:b.end,charStart:charStart+b.start,charEnd:charStart+b.end}))});
  this.blockStart+=blocks.length;this.cursor=charEnd;this.buffer=this.buffer.slice(end);
 }
 finish(novelId,hash){this.cut(true);return {version:1,novelId,sourceType:'single',totalChunks:this.chunks.length,totalBlocks:this.blockStart,totalChars:this.cursor,contentHash:hash,chunks:this.chunks};}
}
