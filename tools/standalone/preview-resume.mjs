// Preview coordinates are ephemeral; only a verified canonical manifest may
// translate them into a normal reader navigation. No progress write here.
const LIMIT=64*1024,HEX=/^[a-f0-9]{64}$/;
function safeOffset(text,offset){
 if(!Number.isSafeInteger(offset)||offset<0||offset>=text.length)return null;
 const code=text.charCodeAt(offset);return code>=0xdc00&&code<=0xdfff&&offset>0&&/[\uD800-\uDBFF]/.test(text[offset-1])?offset-1:offset;
}
// Resolve the visible glyph using the browser's caret hit-testing rather than
// estimating a document ratio from a differently wrapped preview.
export function visiblePreviewOffset(pre,panel){
 const node=pre?.firstChild,doc=pre?.ownerDocument,win=doc?.defaultView;
 if(!node||node.nodeType!==3||node!==pre.lastChild||!node.data||!win)return null;
 const rect=pre.getBoundingClientRect(),outer=panel.getBoundingClientRect(),style=win.getComputedStyle(pre);
 const left=Math.max(rect.left+pre.clientLeft+(parseFloat(style.paddingLeft)||0),outer.left,0),right=Math.min(rect.left+pre.clientLeft+pre.clientWidth-(parseFloat(style.paddingRight)||0),outer.right,win.innerWidth);
 const top=Math.max(rect.top+pre.clientTop,outer.top,0),bottom=Math.min(rect.top+pre.clientTop+pre.clientHeight,outer.bottom,win.innerHeight);
 if(right-left<2||bottom-top<2)return null;
 const line=Math.max(8,parseFloat(style.lineHeight)||20),rtl=style.direction==='rtl';
 const xs=[rtl?right-1:left+1,(left+right)/2,rtl?left+1:right-1];
 // Sample the first few visible lines only; never jump to offscreen text.
 for(let y=top+1;y<Math.min(bottom,top+line*3);y+=Math.max(2,line/4)){
  for(const x of xs){
   if(doc.elementFromPoint(x,y)!==pre)continue;
   let hitNode,offset;
   try{const p=doc.caretPositionFromPoint?.(x,y);if(p){hitNode=p.offsetNode;offset=p.offset;}else{const r=doc.caretRangeFromPoint?.(x,y);hitNode=r?.startContainer;offset=r?.startOffset;}}catch{continue;}
   if(hitNode!==node)continue;
   const at=safeOffset(node.data,offset);if(at===null)continue;
   const range=doc.createRange();range.setStart(node,at);range.setEnd(node,Math.min(node.length,at+(/[\uD800-\uDBFF]/.test(node.data[at])?2:1)));
   if(Array.from(range.getClientRects()).some(r=>r.width>0&&r.bottom>top&&r.top<bottom&&r.right>left&&r.left<right&&y>=r.top-2&&y<=r.bottom+2))return at;
  }
 }
 return null;
}
export function previewAddress(snapshot,id,hash,text,offset,start=0,committed=null){
 const {book,manifest,readTextRange}=snapshot||{};
 if(typeof id!=='string'||!/^local-[a-f0-9]{64}$/.test(id)||!HEX.test(hash||'')||book?.id!==id||book.contentHash!==hash||book.isComic||manifest?.novelId!==id||manifest.contentHash!==hash||!Number.isSafeInteger(manifest.totalChars)||manifest.totalChars!==book.chars||typeof readTextRange!=='function'||typeof text!=='string'||!text.length||text.length>LIMIT||!Number.isSafeInteger(start)||start<0||start+text.length>manifest.totalChars)return null;
 if(committed){const c=manifest.chunks?.[committed.chunk-1];if(!c||committed.text!==text||committed.charStart!==start||committed.charEnd!==start+text.length||['chunk','charStart','charEnd','blockStart','blockCount'].some(k=>c[k]!==committed[k]))return null;}
 const local=safeOffset(text,offset);if(local===null||readTextRange(start,start+text.length)!==text)return null;const at=start+local;
 // Paragraph separators have no renderable block. Move to the next actual
 // block only when it is still inside the verified preview.
 for(const chunk of manifest.chunks||[]){
  if(chunk.charEnd<=at)continue;
  for(const block of chunk.blocks||[]){
   if(block.charEnd<=at||block.charEnd<=block.charStart)continue;
   const pos=Math.max(at,block.charStart);
   if(pos>=start+text.length||!Number.isSafeInteger(chunk.chunk)||chunk.chunk<1||!Number.isSafeInteger(chunk.charStart)||!Number.isSafeInteger(chunk.blockStart)||!Number.isSafeInteger(block.index)||block.index<0||pos<chunk.charStart||pos>=chunk.charEnd||block.charEnd>chunk.charEnd)return null;
   return {chunk:chunk.chunk,blockIndex:block.index,globalBlockIndex:chunk.blockStart+block.index,charIndex:pos-chunk.charStart,fileCharIndex:pos,align:'start',source:'standalone-preview-resume'};
  }
 }
 return null;
}
export async function resumePreview(app,id,text,offset,active=()=>true,start=0,committed=null,visibleEnd=text.length){
 const current=app?.state?.current,hash=current?.contentHash,input=Number(app?.state?.readerPositionInputVersion||0),session=app?.state?.readerSessionId;
 const valid=()=>active()&&app.state.current===current&&current?.novel?.id===id&&current.contentHash===hash&&app.state.readerSessionId===session&&Number(app.state.readerPositionInputVersion||0)===input&&!app.state.standaloneDirectBootPending;
 if(!current||!valid()||typeof app.api?.book!=='function'||typeof app.reader?.goPosition!=='function')return null;
 const snapshot=await app.api.book(id);if(!valid())return null;
 const address=previewAddress(snapshot,id,hash,text,offset,start,committed);if(!address||!Number.isSafeInteger(visibleEnd)||visibleEnd<=offset||visibleEnd>text.length||address.fileCharIndex>=start+visibleEnd||!valid())return null;
 await app.reader.goPosition(address);
 // The common reader owns rendering and subsequent saves. A failed or
 // superseded navigation must not dismiss the user's preview.
 const after=app.state.readerSessionId;
 return active()&&app.state.current===current&&current.contentHash===hash&&(after===session||after===session+1)&&app.state.loadedChunks?.has(address.chunk)?address:null;
}
