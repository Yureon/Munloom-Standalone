// Read-only capability over committed canonical chunk boundaries. No provisional
// manifest, content hash, book ID, or progress record is published. A capability
// cannot see chunks committed after its publication, and is revoked on retry.
export function committedChunkReader(chunks,read,active,complete=false){
 const count=chunks.length;
 const check=()=>{if(!active())throw Error('Provisional index expired');};
 function get(number){
  check();if(!Number.isSafeInteger(number)||number<1||number>count)throw Error('Unavailable provisional chunk');
  const c=chunks[number-1];
  if(c.chunk!==number||!Number.isSafeInteger(c.charStart)||!Number.isSafeInteger(c.charEnd)||c.charStart<0||c.charEnd<=c.charStart||c.charEnd-c.charStart>24002||!Number.isSafeInteger(c.blockStart)||!Number.isSafeInteger(c.blockCount))throw Error('Invalid provisional chunk');
  const text=read(c.charStart,c.charEnd);if(text.length!==c.charEnd-c.charStart)throw Error('Provisional text length mismatch');
  return Object.freeze({chunk:number,charStart:c.charStart,charEnd:c.charEnd,blockStart:c.blockStart,blockCount:c.blockCount,text});
 }
 function locate(at){
  check();if(!Number.isSafeInteger(at)||at<0||!count||at>=chunks[count-1].charEnd)return null;
  let lo=0,hi=count-1;while(lo<=hi){const mid=(lo+hi)>>1,c=chunks[mid];if(at<c.charStart)hi=mid-1;else if(at>=c.charEnd)lo=mid+1;else return c.chunk;}
  return null;
 }
 return Object.freeze({count,complete:!!complete,get,locate});
}
// The UI retains one window, not a second text/index copy. Refreshing a live
// capability may add pages but must never change the already displayed one.
export function createProvisionalNavigation(){
 let reader=null,current=null;
 return {
  get count(){return reader?.count||0;},get current(){return current;},
  update(next){
   if(!next||!Number.isSafeInteger(next.count)||next.count<0||next.count<(reader?.count||0)||typeof next.get!=='function'||typeof next.locate!=='function')throw Error('Invalid provisional update');
   if(current){const fresh=next.get(current.chunk);for(const k of ['chunk','charStart','charEnd','blockStart','blockCount','text'])if(fresh[k]!==current[k])throw Error('Provisional chunk changed');}
   reader=next;
  },
  open(at){const number=reader?.locate(at);if(!number)return null;return current=reader.get(number);},
  move(delta){if(!current||![-1,1].includes(delta))return null;const n=current.chunk+delta;if(n<1||n>reader.count)return null;return current=reader.get(n);},
  reset(){reader=null;current=null;}
 };
}
