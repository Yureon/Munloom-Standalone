import {newerProgressSnapshot} from '../sync/progress-freshness-merge.mjs';
export function chapterAt(index, fileChar) {
  const rows=index?.chapters || [];let lo=0,hi=rows.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(rows[mid].start<=fileChar)lo=mid+1;else hi=mid;}
  const chapter=rows[lo-1];return chapter && fileChar<chapter.end?chapter:null;
}
export function chapterFileAddress(index,fileChar) {
  const bounds=index?.chunkBounds || [];if(!bounds.length)return null;
  const position=Math.max(0,Math.min(Math.max(0,index.totalChars-1),Math.floor(fileChar)));
  let lo=0,hi=bounds.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(bounds[mid][1]<=position)lo=mid+1;else hi=mid;}
  const i=Math.min(lo,bounds.length-1);return {chunk:i+1,charIndex:position-bounds[i][0],fileCharIndex:position,align:'start'};
}
export function findResumeChapter(index,anchor) {
  const matches=(index?.chapters || []).filter(chapter=>chapter.number===anchor?.number);
  if(matches.length===1)return matches[0];
  const title=String(anchor?.title || '').normalize('NFC').replace(/\s+/gu,' ').trim();
  const titled=matches.filter(chapter=>chapter.title.normalize('NFC').replace(/\s+/gu,' ').trim()===title);
  return titled.length===1?titled[0]:null;
}
export function findWorkReadingSnapshot(progress,novel) {
  const work=novel?.workKey?progress?.workAnchors?.[novel.workKey]:null;
  const file=progress?.byNovel?.[novel?.id];
  if(!file)return work || null;if(!work)return file;
  // Server progress counters belong to a single file. A replacement edition
  // shares the work key but starts a new counter.
  if(work.novelId&&file.novelId&&work.novelId!==file.novelId)
    return Number(work.ts||0)>Number(file.ts||0)?work:file;
  return newerProgressSnapshot(work,file);
}
function compactWithOffsets(text) {
  let compact='',offsets=[],space=false;
  for(let i=0;i<text.length;i++) {
    const white=/\s/u.test(text[i]);if(white && space)continue;
    compact+=white?' ':text[i];offsets.push(i);space=white;
  }
  return {text:compact,offsets};
}
export function locateChapterQuote(text,anchor) {
  const quote=String(anchor.quote || '');if(quote.replace(/\s/gu,'').length<24)return [];
  const hay=compactWithOffsets(text),needle=compactWithOffsets(quote).text;
  const prefix=compactWithOffsets(quote.slice(0,Math.max(0,Number(anchor.quoteOffset)||0))).text.length;
  const out=[];let cursor=0,match;
  while((match=hay.text.indexOf(needle,cursor))>=0){out.push(hay.offsets[Math.min(hay.offsets.length-1,match+prefix)]);cursor=match+1;if(out.length>2)break;}
  return out;
}
