import { comparePageContentCursor } from './paged-content-cursor.mjs';

// Reader-local, session-scoped content ledger. Pixel edges are display hints;
// complete UTF-16/image-phase cursors are the only logical identities.
export function createPageConsumptionLedger(limit=128) {
  let entries=[],scope=null;
  const sameScope=(a,b)=>a && b && a.current===b.current && a.session===b.session && a.chapter===b.chapter && a.layout===b.layout;
  return {
    reset(){entries=[];scope=null;},
    ensure(next){if(!sameScope(scope,next)){entries=[];scope=next;}},
    record({start,end,leftEnd=null,source='turn',pixelStart=null,pixelEnd=null}){
      if(!start || !end)return {accepted:false,reason:'unknown-edge'};
      const order=comparePageContentCursor(end,start);
      if(order===null || order<=0)return {accepted:false,reason:'non-advancing'};
      const previous=entries.at(-1);
      // A page chain cannot silently skip or repeat an authoritative cursor.
      // Different layout/position jumps start another chain, not an invented edge.
      if(previous && comparePageContentCursor(previous.end,start)!==0)entries=[];
      const entry={start,end,leftEnd,source,pixelStart,pixelEnd};
      entries.push(entry);if(entries.length>limit)entries.shift();
      return {accepted:true,entry};
    },
    last(){return entries.at(-1)||null;},
    entries(){return entries.map(e=>({...e}));},
    scope(){return scope;}
  };
}
