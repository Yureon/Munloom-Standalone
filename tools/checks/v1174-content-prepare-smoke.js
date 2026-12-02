'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { performance } = require('node:perf_hooks');
const { prepareNovelText, prepareKernelStatus, tryPrepareText, normalizeDecodedText, splitDenseText, tryNormalizeDenseInWasm } = require('../../server/services/content-text-preprocessing');
const { compactBlockRanges, splitContentBlocks } = require('../../server/services/content-block-segmentation');
const NOISE = /(?:https?:\/\/|www\.|open\.kakao|discord|telegram|t\.me|blog\.naver|cafe\.naver|txt\s*공유|무단\s*배포|다운로드\s*링크|후원\s*링크|광고)/i;
const AGGRESSIVE = /(?:작가\s*후기|공지사항|외부\s*링크|배포\s*안내|감사합니다\s*후원)/i;
const stats = () => ({removedNoiseLines:0,splitDenseSentences:0});
const opts = mask => ({removeNoise:!!(mask&1),aggressive:!!(mask&2),splitDense:!!(mask&4)});
function legacy(input, options, counters, markers, worker = false) {
  let out = String(input || '').replace(/^\uFEFF/, '');
  out = (worker ? normalizeDecodedText(out) : out.replace(/\r\n?/g,'\n').replace(/[\u200B-\u200D\u2060]/g,'').replace(/\t/g,'  ')).replace(/[ \u00A0]+$/gm,'');
  let lines = out.split('\n');
  const rejected = text => (options.removeNoise&&NOISE.test(text))||(options.aggressive&&AGGRESSIVE.test(text));
  if(options.removeNoise||options.aggressive){
    if(markers) lines=lines.map(line=>{const found=line.match(/\uE000[0-9a-z]+\uE001/g);if(found&&rejected(line.replace(/\uE000[0-9a-z]+\uE001/g,'').trim())){counters.removedNoiseLines++;return found.join('');}return line;});
    lines=lines.filter(line=>{if(line.trim()&&rejected(line.trim())){counters.removedNoiseLines++;return false;}return true;});
  }
  out=lines.join('\n');
  if(options.splitDense)out=worker?splitDenseText(out,counters):out.replace(/([.!?…]|[다요죠니다]\.)([가-힣A-Z"'(\[])/g,(_m,a,b)=>{counters.splitDenseSentences++;return a+' '+b;});
  return out;
}
const kernel=prepareKernelStatus();
if(process.env.TXT_READER_REQUIRE_RUST_PREPARE==='1') assert.equal(kernel,'rust-wasm','release gate: fused Rust WASM required');
let cases=0, nativeCases=0, chainedCases=0;
function check(text) {for(let mask=0;mask<8;mask++)for(const markers of [false,true]){const a=stats(),b=stats(),o=opts(mask);assert.equal(prepareNovelText(text,o,a,markers),legacy(text,o,b,markers));assert.deepEqual(a,b);cases++;}}
const tokens=['다.가.A','다.다.가','!가','?A','…[','\t','\r','\r\n','\n','\u2028','\u2029','\u00a0',' ','\u200b','\u200d','\u2060','😀','\ud800','\udfff','txt\n공유','광고','작가 후기','ht\uE0000\uE001tps://x','광\uE0001\uE001고','\uE000z\uE001','가','\uFEFF'];
for(const input of ['', '\uFEFF', tokens.join(''),tokens.join('\n'), tokens.join('').repeat(60),tokens.join('\n').repeat(60), 'A\r\u200b\nB', '가.나\r\n  ', 'txt\n공유'])check(input);
let seed=1174;const random=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0);
for(let i=0;i<180;i++){let text='';for(let j=0;j<(i%6===0?1500:50);j++)text+=tokens[random()%tokens.length];check(text);}
for(const length of [4095,4096,4097,262144,1048576,1048577])check(('가.나\r\n\t😀\u200bA \u2028'.repeat(Math.ceil(length/12))).slice(0,length).padEnd(length,'A'));
// Check fused ABI directly against independent JS rules, including normalize=false.
if(kernel==='rust-wasm')for(const input of [tokens.join('').repeat(80),tokens.join('\n').repeat(80),'A\r\u200b\nB'.repeat(900),'가.나\t\u2028'.repeat(1200)])for(let flags=0;flags<8;flags++){
  let expected=input,count=0;if(flags&1)expected=expected.replace(/\r\n?/g,'\n').replace(/[\u200B-\u200D\u2060]/g,'').replace(/\t/g,'  ');if(flags&2)expected=expected.replace(/[ \u00A0]+$/gm,'');if(flags&4)expected=expected.replace(/([.!?…]|[다요죠니다]\.)([가-힣A-Z"'(\[])/g,(_m,a,b)=>{count++;return a+' '+b;});assert.deepEqual(tryPrepareText(input,flags),{text:expected,count});nativeCases++;
}
// The previously shipped WASM can execute the new chained path immediately.
if(process.env.TXT_READER_RUST!=='0' && process.env.CONTENT_TEXT_RUST!=='0' && process.env.CONTENT_PREPARE_RUST!=='0'){
  for(const input of [tokens.join('').repeat(90), 'A\r\u200b\nB'.repeat(900), '가.나\t\u2028'.repeat(1200), '\u200b'.repeat(4096), '\t'.repeat(600000), '가'.repeat(4096)+'\r']){
    const normalized=normalizeDecodedText(input),counters=stats();
    const expected=splitDenseText(normalized,counters);
    const actual=tryNormalizeDenseInWasm(input);
    if(normalized.length>1048576){assert.equal(actual,null);continue;}
    assert.deepEqual(actual,{text:expected,count:counters.splitDenseSentences});chainedCases++;
  }
}
let blockCases=0;for(const text of ['', ' \n\n ', '\n첫줄\n\n둘째줄\n', '가😀\n\n나\n'.repeat(2000), '가'.repeat(3000)+'😀\n\n끝', '가\r\n\r\n나', '가\n\n'.repeat(100000)]){
 const expected=compactBlockRanges(text);assert.deepEqual(compactBlockRanges(text,null,Buffer.from(text,'utf16le')),expected);assert.deepEqual(expected,splitContentBlocks(text).map(b=>[b.start,b.end]));blockCases++;
}
const ac=new AbortController();ac.abort();assert.throws(()=>compactBlockRanges('a',ac.signal),{name:'AbortError'});
// Benchmark just the old/new initial stage, not complete API/decoding.
function benchmark(input,options,worker){const before=[],after=[];const a=()=>legacy(input,options,stats(),false,worker),b=()=>prepareNovelText(input,options,stats(),false);assert.equal(a(),b());for(let i=0;i<3;i++){a();b();}for(let i=0;i<9;i++){for(const [fn,arr] of (i%2?[[b,after],[a,before]]:[[a,before],[b,after]])){const t=performance.now();for(let j=0;j<8;j++)fn();arr.push((performance.now()-t)/8);}}return {chars:input.length,legacyMs:before.sort((a,b)=>a-b)[4],currentMs:after.sort((a,b)=>a-b)[4]};}
const clean=('제 1화\n한글 문장입니다.다음 문장입니다.\n\n').repeat(20000);const crlf=('제 1화\r\n한글\t문장입니다.다음 문장입니다. \r\n\r\n').repeat(18000);const dirty=('제 1화\r\n한글\t문장입니다.다음 문장입니다. \r\nhttps://example.com 광고 링크\r\n').repeat(12000);
console.log(JSON.stringify({pass:'v1174-content-prepare-smoke-pass',kernel,cases,nativeCases,chainedCases,blockCases,benchmark:{cleanSync:benchmark(clean,opts(5),false),dirtySync:benchmark(dirty,opts(5),false),cleanWorker:benchmark(clean,opts(5),true),dirtyWorker:benchmark(dirty,opts(5),true),crlfWorker:benchmark(crlf,opts(5),true)}}));

if(process.env.TXT_READER_REQUIRE_RUST_PREPARE==='1') { assert(nativeCases>0); assert.equal(prepareKernelStatus(),'rust-wasm','release gate: fused Rust must remain available after tests'); }
