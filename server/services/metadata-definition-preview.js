'use strict';
const {normalizeDefinition,createConfigurableProvider,parseHtml,queryAll}=require('./metadata-configurable-provider');
const {isHostAllowed,isPathAllowed}=require('./metadata-provider-registry');
const MAX_PREVIEW_HTML_BYTES=48*1024;
const text=(value,max=1000)=>String(value??'').slice(0,max);
const issue=(field,message,severity='error')=>({field,message,severity});
function previewMetadataDefinition(input={}) {
  const issues=[];let definition;
  try { definition=normalizeDefinition(input.definition || {}); }
  catch(error){return {valid:false,issues:[issue(error.field||'',error.message)],search:null,detail:null};}
  const html={};
  for(const key of ['searchHtml','detailHtml']){
    if(input[key]!=null && typeof input[key]!=='string')return {valid:false,issues:[issue(key,'HTML은 텍스트로 입력하세요.')],search:null,detail:null};
    html[key]=input[key]||'';
    if(Buffer.byteLength(html[key],'utf8')>MAX_PREVIEW_HTML_BYTES)throw Object.assign(new Error('검색/상세 HTML은 각각 48 KiB까지 시험할 수 있습니다. 작품 영역만 복사해 주세요.'),{statusCode:413,field:key});
  }
  const provider=createConfigurableProvider(definition),adapter=provider.adapter;
  const sampleTitle=text(input.sampleTitle||'시험 작품',300).trim()||'시험 작품';
  const searchUrl=adapter.buildSearchRequest({title:sampleTitle},5).url;
  let candidates=[],search=null,detail=null;
  function permitted(value,kind='request') {
    try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.hash&&(!u.port||u.port==='443')&&isHostAllowed(provider,u.hostname,kind)&&(kind==='cover'||isPathAllowed(provider,u.pathname,u.search));}catch{return false;}
  }
  const matches=(document,fields)=>fields.map(field=>{
    const selector=definition.selectors[field];
    return {field,selector,count:selector?queryAll(document,selector).length:0,configured:!!selector};
  });
  if(html.searchHtml.trim()){
    try{
      const document=parseHtml(html.searchHtml),cards=queryAll(document,definition.selectors.searchResult);
      const fields=cards[0]?matches(cards[0],['searchTitle','searchLink','searchAuthor','searchId','searchCover']):[];
      candidates=adapter.parseSearchResults(html.searchHtml,searchUrl,{title:sampleTitle},5);
      if(!cards.length)issues.push(issue('searchResult','검색 결과가 0개입니다. 작품 한 개를 감싸는 영역의 선택자를 확인하세요.'));
      if(cards.length&&!candidates.length)issues.push(issue('searchLink','작품 제목과 HTTPS 상세 링크가 함께 추출되지 않았습니다. 검색 결과 카드 안에서 제목·링크를 찾는지 확인하세요.'));
      for(const row of fields){
        if(['searchTitle','searchLink'].includes(row.field)&&!row.count)issues.push(issue(row.field,`첫 검색 결과 안에서 ${row.selector}를 찾지 못했습니다. 카드 자체라면 :scope를 사용하세요.`));
        if(row.count>1&&['searchTitle','searchLink'].includes(row.field))issues.push(issue(row.field,'여러 곳이 일치합니다. 실제 수집은 첫 값을 사용하므로 작품 제목/링크만 가리키도록 좁혀 주세요.','warning'));
      }
      for(const item of candidates)if(!permitted(item.sourceUrl))issues.push(issue('detailUrlTemplate','추출된 상세 링크가 허용된 사이트/경로 밖에 있습니다. 상세 URL 템플릿의 호스트와 경로를 확인하세요.'));
      search={tested:true,url:searchUrl,cards:cards.length,fields,candidates};
    }catch(error){issues.push(issue(error.field||'searchHtml',error.message));search={tested:true,url:searchUrl,cards:0,fields:[],candidates:[]};}
  }else issues.push(issue('searchHtml','검색 HTML 미시험: 설정 형식만 확인했습니다. 실제 검색 결과 영역을 붙여 넣어 시험할 수 있습니다.','warning'));
  const detailUrl=text(input.sampleDetailUrl||candidates[0]?.sourceUrl||'',2400).trim();
  if(html.detailHtml.trim()){
    if(!detailUrl || !permitted(detailUrl))issues.push(issue('sampleDetailUrl','같은 사이트의 HTTPS 상세 페이지 주소를 입력하세요. 검색 시험에서 상세 링크를 얻으면 생략할 수 있습니다.'));
    else try{
      const document=parseHtml(html.detailHtml),fields=matches(document,['detailTitle','detailAuthor','detailSynopsis','detailGenres','detailTags','detailCover']);
      // Derive IDs with the production parser while using the supplied HTML.
      const parsed=adapter.parseDetail(html.detailHtml,detailUrl,8000);
      const actualRequest=adapter.buildDetailRequests(detailUrl,parsed.remoteId)[0];
      if(!permitted(actualRequest.url))issues.push(issue('detailUrlTemplate','상세 URL 템플릿으로 만든 주소가 허용 범위 밖입니다. {id} 또는 빈칸을 사용해 확인하세요.'));
      for(const row of fields){
        if(row.field==='detailTitle'&&row.count>1)issues.push(issue(row.field,'상세 제목이 여러 개입니다. 추천 작품이 섞이지 않도록 선택자를 좁혀 주세요.','warning'));
        if(row.configured&&!row.count&&row.field!=='detailTitle')issues.push(issue(row.field,'이 선택자로 추출된 값이 없습니다. 필요 없는 항목이면 비워 두어도 됩니다.','warning'));
      }
      const cover=parsed.coverRemoteUrl;
      if(cover&&!permitted(cover,'cover'))issues.push(issue('coverHosts','표지 주소가 허용된 CDN/경로 밖입니다. 표지 CDN 호스트에 도메인만 추가하세요.','warning'));
      detail={tested:true,url:actualRequest.url,fields,data:parsed};
    }catch(error){issues.push(issue(error.field||'detailTitle',error.message));detail={tested:true,url:detailUrl,fields:[],data:null};}
  }else issues.push(issue('detailHtml','상세 HTML 미시험: 상세 페이지의 제목과 필요한 정보 영역으로 시험해 보세요.','warning'));
  return {valid:!issues.some(item=>item.severity==='error'),definition:{id:definition.id,name:definition.name,searchHosts:definition.searchHosts,detailHosts:definition.detailHosts,coverHosts:definition.coverHosts,allowedPathPrefixes:definition.allowedPathPrefixes},search:search||{tested:false,url:searchUrl},detail:detail||{tested:false},issues};
}
module.exports={previewMetadataDefinition,MAX_PREVIEW_HTML_BYTES};
