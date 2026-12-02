'use strict';
const {combine,positions}=require('./library-shelf-bitmap');
const {performance}=require('node:perf_hooks');
const BUCKETS=2048;
const MAX_BYTES=24*1024*1024;
const DEFAULT_STEP_CHARS=2_000_000;
const DEFAULT_STEP_MS=25;
function gram(text,i) {
  return (Math.imul(text.charCodeAt(i),0x9e3779b1)^Math.imul(text.charCodeAt(i+1),0x85ebca6b)^Math.imul(text.charCodeAt(i+2),0xc2b2ae35)) & (BUCKETS-1);
}
// Fixed-size hashed trigram -> posting bitmap. Hash collisions are candidates,
// never final matches. Index exactly the legacy normalized UTF-16 text.
// Unindexed suffix is always scanned, including on budget exhaustion.
function createInvertedIndex(size,options={}) {
  const words=Math.ceil(size/32), bytes=words*BUCKETS*4;
  if (!words || bytes>MAX_BYTES || bytes>(options.maxBytes??MAX_BYTES))return null;
  const data=new Uint32Array(words*BUCKETS);
  let indexed=0;
  const stepChars=Math.max(1,Number(options.stepChars)||DEFAULT_STEP_CHARS);
  const stepMs=Math.max(1,Number(options.stepMs)||DEFAULT_STEP_MS);
  function advance(haystacks,items,extended) {
    let chars=0,rows=0;
    const started=performance.now();
    while(indexed<size && chars<stepChars) {
      // Cooperative budget: check every 64 rows; a GC pause or a single
      // expensive row can overshoot, but no extra background timer is used.
      if(rows && (rows&63)===0 && performance.now()-started>=stepMs)break;
      const texts=[haystacks[indexed],extended(items[indexed])];
      for(const text of texts) {
        chars+=Math.max(1,text.length);
        for(let i=0;i+2<text.length;i++) data[gram(text,i)*words+(indexed>>>5)]|=1<<(indexed&31);
      }
      indexed++;rows++;
    }
    return chars;
  }
  function candidates(query) {
    if(query.length<3 || !indexed)return null;
    const grams=new Set();
    for(let i=0;i+2<query.length;i++)grams.add(gram(query,i));
    const iterator=grams.values();const first=iterator.next().value;
    const mask=data.slice(first*words,(first+1)*words);
    for(const bucket of iterator)combine(mask,data.subarray(bucket*words,(bucket+1)*words),0);
    const matches=Array.from(positions(mask,indexed));
    // Avoid a second large allocation for the still-unindexed suffix. Callers
    // can traverse it as a range and preserve original catalog order.
    return {matches,unindexedStart:indexed,count:matches.length+size-indexed};
  }
  return {advance,candidates,get indexed(){return indexed;},bytes};
}
module.exports={createInvertedIndex,BUCKETS,MAX_BYTES};
