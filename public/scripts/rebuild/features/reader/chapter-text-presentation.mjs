// Render shorter whitespace runs without rewriting source text, offsets,
// search positions, bookmarks, or illustration insertion points.
function chapterTextRuns(text,offset,{trimStart=false,trimEnd=false}={}) {
  let from=0,to=text.length;
  if(trimStart)from=text.match(/^(?:[ \t]*\n)+/)?.[0].length || 0;
  if(trimEnd)to=Math.max(from,to-(text.slice(from).match(/(?:\n[ \t]*)+$/)?.[0].length || 0));
  const runs=[];let cursor=from;
  const keep=(start,end)=>{if(end>start)runs.push({start:offset+start,end:offset+end,text:text.slice(start,end)});};
  const re=/\n(?:[ \t]*\n){2,}/g;re.lastIndex=from;let match;
  while((match=re.exec(text)) && match.index<to) {
    keep(cursor,match.index);
    runs.push({start:offset+match.index,end:offset+Math.min(to,re.lastIndex),text:'\n\n',collapsed:true});
    cursor=Math.min(to,re.lastIndex);
  }
  keep(cursor,to);
  return runs;
}

export function renderChapterTextSegment(text,offset,render,options={}) {
  return chapterTextRuns(text,offset,options).map(run=>{
    const html=run.collapsed?run.text:render(run.text,run.start);
    // Inline exact source offsets survive whitespace compaction. No invisible
    // original character is fabricated as a DOM glyph.
    return options.sourceRuns
      ? `<span data-reader-source-start="${run.start}" data-reader-source-end="${run.end}">${html}</span>`
      : html;
  }).join('');
}

// Geometry anchors intentionally use DOM text offsets. Only cross into source
// coordinates when saving a quote or aligning a source/search/chapter target.
const rowMaps=new WeakMap();
function chapterRowTextMap(row) {
  const text=String(row.text || ''),images=row.illustrations;
  const cached=rowMaps.get(row);
  if(cached?.text===text && cached.images===images)return cached;
  let cursor=0,rendered=0;const runs=[];
  const add=(part,start)=>{for(const run of chapterTextRuns(part,start,{trimStart:true,trimEnd:true})){
    runs.push({...run,renderedStart:rendered,renderedEnd:rendered+run.text.length});rendered+=run.text.length;
  }};
  for(const image of images || []) {
    const offset=Math.max(cursor,Math.min(text.length,Number(image.offset)||0));
    add(text.slice(cursor,offset),cursor);cursor=offset;
  }
  add(text.slice(cursor),cursor);
  const value={text,images,runs,rendered};rowMaps.set(row,value);return value;
}
const bounded=(value,max)=>Math.max(0,Math.min(max,Math.floor(Number(value)||0)));
export function chapterSourceToRenderedOffset(row,offset) {
  const source=bounded(offset,String(row?.text || '').length);
  if(!row?.chapterBody)return source;
  const map=chapterRowTextMap(row);
  for(const run of map.runs) {
    if(source<run.start)return run.renderedStart;
    if(source<run.end)return run.renderedStart+Math.floor((source-run.start)*run.text.length/(run.end-run.start));
  }
  return map.rendered;
}
export function chapterRenderedToSourceOffset(row,offset) {
  if(!row?.chapterBody)return bounded(offset,String(row?.text || '').length);
  const map=chapterRowTextMap(row),rendered=bounded(offset,map.rendered);
  for(const run of map.runs)if(rendered<run.renderedEnd)
    return run.start+Math.floor((rendered-run.renderedStart)*(run.end-run.start)/run.text.length);
  return map.runs.at(-1)?.end || 0;
}
