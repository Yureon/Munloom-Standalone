'use strict';
const {cleanText,decodeHtmlEntities}=require('./metadata-site-adapter-match-utils');
const {withAdultTag}=require('./adult-content-tags');
const adultRating=value=>/^(?:18|19)(?:\s*(?:세|세\s*이상|\+))?$|^(?:adult|adults?\s*only|mature|청소년\s*이용\s*불가|19금|성인)$/iu.test(String(value??'').normalize('NFKC').trim());
function recordIsAdult(record) {
  if(!record || typeof record!=='object' || Array.isArray(record))return false;
  for(const field of ['adult','isAdult','is_adult','adultOnly','adult_only','adultYn','adult_yn'])
    if(record[field]===true || record[field]===1 || /^(?:true|y|yes|1)$/iu.test(String(record[field]??'')))return true;
  return ['age','novel_age','ageGrade','age_grade','ageRating','age_rating','contentRating','content_rating','ageLimit','age_limit','limit_age','viewAge','view_age','readAge','read_age','ageGradeType','age_grade_type']
    .some(field=>adultRating(record[field]));
}
function attrs(source) {
  const result={};
  for(const m of source.matchAll(/([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gu))result[m[1].toLowerCase()]=decodeHtmlEntities(m[2]??m[3]??m[4]??'');
  return result;
}
// Remove navigation, descriptions, recommendations and dormant verification UI.
// A mention of "19세" in prose is not an age classification.
function ratingScope(html) {
  const source=String(html||'').slice(0,4*1024*1024),stack=[];
  let blocked=0,offset=0,output='',tokens=0;
  for(const m of source.matchAll(/<\/?([a-z][a-z0-9-]*)\b[^>]*>/giu)){
    if(++tokens>50000 || stack.length>128)return output;
    if(!blocked)output+=source.slice(offset,m.index);
    const tag=m[1].toLowerCase();
    if(m[0].startsWith('</')){
      const i=stack.map(x=>x.tag).lastIndexOf(tag);
      if(i>=0)for(const item of stack.splice(i))if(item.blocked)blocked--;
      if(!blocked)output+=m[0];
    }else{
      const a=attrs(m[0]),marker=`${a.id||''} ${a.class||''} ${a.role||''}`;
      const exclude=/^(?:header|footer|nav|aside|script|style|form|dialog)$/u.test(tag)
        || /recommend|related|similar|review|comment|banner|synopsis|description|intro|summary|modal|dialog|popup|login|age.?gate|verification/iu.test(marker);
      if(!blocked&&!exclude)output+=m[0];
      if(!/^(?:img|br|hr|meta|link|input|source|wbr)$/u.test(tag)&&!m[0].endsWith('/>')){stack.push({tag,blocked:exclude});if(exclude)blocked++;}
    }
    offset=m.index+m[0].length;
  }
  if(!blocked)output+=source.slice(offset);
  return output;
}
function structuredWorkIsAdult(html,remoteId,title) {
  if(!remoteId)return false;
  const documents=[],raw=String(html).trim();
  if(raw.length<=4*1024*1024 && /^[{[]/u.test(raw))try{documents.push(JSON.parse(raw));}catch{}
  for(const m of String(html).matchAll(/<script\b[^>]*(?:type\s*=\s*["']application\/(?:ld\+)?json["']|id\s*=\s*["']__NEXT_DATA__["'])[^>]*>([\s\S]*?)<\/script>/giu)){
    if(documents.length>=16)break;
    if(m[1].length<=1024*1024)try{documents.push(JSON.parse(m[1]));}catch{}
  }
  const queue=documents.slice();let index=0;
  while(index<queue.length && index<10000){
    const record=queue[index++];if(!record||typeof record!=='object')continue;
    const ids=['novel_no','novelNo','novelId','novel_id','seriesId','series_id','productNo','product_no','contentId','content_id','bookId','book_id'].map(k=>record[k]).filter(v=>v!=null).map(String);
    const typedWork=/^(?:Book|Novel|CreativeWork)$/iu.test(String(record['@type']||''));
    const link=record.url||record['@id'];let linkedId='';
    if(typeof link==='string')try{const u=new URL(link);linkedId=u.searchParams.get('productNo')||u.pathname.match(/\/(\d+)\/?$/u)?.[1]||'';}catch{}
    const matched=ids.length?ids.every(id=>id===String(remoteId)):typedWork&&(linkedId?linkedId===String(remoteId):cleanText(record.name||record.headline||'',300)===cleanText(title,300));
    if(matched&&recordIsAdult(record))return true;
    for(const value of Object.values(record))if(value&&typeof value==='object'&&queue.length<20000)queue.push(value);
  }
  return false;
}
function detailIsAdult({html='',scope=html,title='',remoteId='',records=[]}={}) {
  if(records.some(recordIsAdult))return true;
  if(structuredWorkIsAdult(html,remoteId,title))return true;
  if(/[\[（(【]\s*(?:19\s*(?:세|금)|성인)(?:\s*(?:완전판|개정판|이상|한정))?\s*[\]）)】]/u.test(title))return true;
  // Only dedicated age metadata; keywords and descriptions are intentionally ignored.
  for(const m of String(html).matchAll(/<meta\b([^>]*)>/giu)){
    const a=attrs(m[1]);
    if(/^(?:contentrating|content_rating|age_rating|agerating|rating)$/iu.test(a.name||a.property||'')&&adultRating(a.content))return true;
  }
  const source=ratingScope(scope);
  for(const m of source.matchAll(/<(?:img|span|em|b|i|strong|li|dt|dd|p|div)\b([^>]*)>/giu)){
    const a=attrs(m[1]),marker=`${a.class||''} ${a.id||''}`;
    if(/(?:^|[\s_-])(?:b_19|(?:badge|icon|ico|i|mark|age|rating|label)[_-]?(?:adult|19)|adult[_-]?(?:badge|icon|mark))(?:$|[\s_-])/iu.test(marker))return true;
    if([a.alt,a.title,a['aria-label'],a['data-age'],a['data-age-rating']].some(adultRating))return true;
  }
  for(const m of source.matchAll(/<(span|em|b|strong|li|dt|dd|p|div)\b[^>]*>([^<>]{1,60})<\/\1>/giu)){
    const label=cleanText(m[2],60).replace(/^(?:이용\s*등급|연령\s*등급|연령|등급)\s*[:：]?\s*/u,'');
    // A bare number in a count/date is not a rating.
    if(/^(?:19\s*(?:세(?:\s*이상)?|금)|청소년\s*이용\s*불가|성인(?:\s*전용)?)$/u.test(label))return true;
  }
  return false;
}
module.exports={adultRating,recordIsAdult,ratingScope,detailIsAdult,withAdultTag};
