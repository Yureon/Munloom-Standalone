import {t} from '../rebuild/features/settings/site-language-runtime.mjs';
import {showConfirmDialog} from '../rebuild/features/ui/dialog-prompts.mjs';

export const PROVIDER_GUIDE_PASS='v969-provider-guide-pass';
const labels={id:'공급자 ID',name:'표시 이름',searchUrlTemplate:'검색 URL',detailUrlTemplate:'상세 URL',coverHosts:'표지 CDN 호스트',searchResult:'검색 결과 카드',searchTitle:'검색 제목',searchLink:'상세 링크',searchAuthor:'검색 작가',searchId:'원격 ID',searchCover:'검색 표지',detailTitle:'상세 제목',detailAuthor:'상세 작가',detailSynopsis:'소개글',detailGenres:'장르',detailTags:'태그',detailCover:'상세 표지',searchHtml:'검색 HTML',detailHtml:'상세 HTML',sampleDetailUrl:'시험 상세 주소'};
const ids={id:'owner-metadata-custom-id',name:'owner-metadata-custom-name',description:'owner-metadata-custom-description',searchUrlTemplate:'owner-metadata-custom-search-url',detailUrlTemplate:'owner-metadata-custom-detail-url',coverHosts:'owner-metadata-custom-cover-hosts',browserLoginUrl:'owner-metadata-custom-login-url',browserAuthHosts:'owner-metadata-custom-auth-hosts',sampleTitle:'owner-provider-sample-title',sampleDetailUrl:'owner-provider-sample-detail-url',searchHtml:'owner-provider-search-html',detailHtml:'owner-provider-detail-html'};
const example={id:'practice-site',name:'학습용 사이트',searchUrlTemplate:'https://books.example.com/search?q={query}',detailUrlTemplate:'',coverHosts:'images.example.com',selectors:{searchResult:'.result',searchTitle:'.title',searchLink:':scope',searchAuthor:'.author',searchCover:'img.cover',detailTitle:'h1.title',detailAuthor:'.author',detailSynopsis:'.synopsis',detailGenres:'.genres .item',detailTags:'.tags .item',detailCover:'img.cover'},attributes:{searchLink:'href',searchId:'',searchCover:'src',detailCover:'src'},sampleTitle:'별을 읽는 사람',sampleDetailUrl:'https://books.example.com/novel/123',searchHtml:'<a class="result" href="/novel/123"><span class="title">별을 읽는 사람</span><span class="author">한작가</span><img class="cover" src="https://images.example.com/123.jpg"></a>',detailHtml:'<h1 class="title">별을 읽는 사람</h1><span class="author">한작가</span><p class="synopsis">잊힌 별의 기록을 찾아 떠나는 이야기.</p><div class="genres"><span class="item">판타지</span></div><div class="tags"><span class="item">성장</span><span class="item">모험</span></div><img class="cover" src="https://images.example.com/123.jpg">'};
function el(tag,text='',className='') {const node=document.createElement(tag);node.textContent=text;if(tag==='pre')node.dataset.i18nSkip='';if(className)node.className=className;return node;}
export function buildSearchTemplate(value,query) {
  const url=new URL(String(value||'').trim()),word=String(query||'').trim();
  if(!word)throw Error('주소를 검색할 때 입력한 검색어도 적어 주세요.');
  if(url.protocol!=='https:'||url.username||url.password||url.hash||(url.port&&url.port!=='443'))throw Error('자격 증명과 # 뒤 내용이 없는 HTTPS 검색 주소를 입력하세요.');
  const entries=Array.from(url.searchParams),matches=entries.filter(([,v])=>v===word);
  if(!matches.length)throw Error('검색 조건에서 검색어와 같은 값을 찾지 못했습니다. 경로에 검색어가 있는 주소는 직접 {query}로 바꾸세요.');
  if(matches.length>1)throw Error('같은 검색어가 여러 검색 조건에 들어 있습니다. 바꿀 위치를 확인해 직접 {query}로 지정하세요.');
  const target=matches[0][0],params=new URLSearchParams(entries.map(([k,v])=>[k,k===target&&v===word?'{query}':v]));
  url.search=params.toString();return url.href.replace(/%7Bquery%7D/giu,'{query}');
}
export function bindProviderGuide({api,onSaved=async()=>{},getProviders=()=>[]}={}) {
  const form=document.getElementById('owner-metadata-custom-form');if(!form||form.dataset.providerGuideBound)return null;
  form.dataset.providerGuideBound=PROVIDER_GUIDE_PASS;
  const input=key=>document.getElementById(ids[key]||key),result=document.getElementById('owner-provider-preview-result'),status=document.getElementById('owner-metadata-custom-status');
  const preview=document.getElementById('owner-provider-preview'),save=document.getElementById('owner-provider-save');
  let dirty=false,epoch=0,busy=false,verified='',saving=false;
  const report=(message,error=false)=>{status.textContent=message;status.classList.toggle('error',error);};
  const payload=()=>({id:input('id').value.trim(),name:input('name').value.trim(),description:input('description').value.trim(),searchUrlTemplate:input('searchUrlTemplate').value.trim(),detailUrlTemplate:input('detailUrlTemplate').value.trim(),browserLoginUrl:input('browserLoginUrl').value.trim(),browserAuthHosts:input('browserAuthHosts').value.split(/[\s,]+/u).filter(Boolean),coverHosts:input('coverHosts').value.split(/[\s,]+/u).filter(Boolean),selectors:Object.fromEntries(Array.from(form.querySelectorAll('[data-definition-selector]')).map(n=>[n.dataset.definitionSelector,n.value.trim()])),attributes:Object.fromEntries(Array.from(form.querySelectorAll('[data-definition-attribute]')).map(n=>[n.dataset.definitionAttribute,n.value.trim()])),enabled:document.getElementById('owner-provider-enable-after-save').checked,autoApply:false});
  const request=()=>({definition:payload(),sampleTitle:input('sampleTitle').value.trim(),sampleDetailUrl:input('sampleDetailUrl').value.trim(),searchHtml:input('searchHtml').value,detailHtml:input('detailHtml').value});
  const key=()=>JSON.stringify(request());
  const sync=()=>{preview.disabled=busy;save.disabled=busy||!verified||verified!==key();save.setAttribute('aria-busy',saving?'true':'false');};
  function field(name){name=({'검색 URL':'searchUrlTemplate','상세정보 URL':'detailUrlTemplate'})[name]||name;return input(name)||form.querySelector(`[data-definition-selector="${name}"]`)||form.querySelector(`[data-definition-attribute="${name}"]`);}
  function clearErrors(){form.querySelectorAll('[aria-invalid]').forEach(n=>n.removeAttribute('aria-invalid'));}
  function showIssues(issues=[]){
    const list=el('ul','','owner-provider-issues');
    issues.forEach(item=>{const row=el('li',`${labels[item.field]||item.field||'설정'}: ${item.message}`,item.severity==='error'?'error':'muted');list.append(row);if(item.severity==='error')field(item.field)?.setAttribute('aria-invalid','true');});
    result.append(list);
    const first=issues.find(i=>i.severity==='error'),target=first&&field(first.field);
    if(target){let parent=target.closest('details');while(parent){parent.open=true;parent=parent.parentElement?.closest('details');}target.focus();}
  }
  function stale(){dirty=true;epoch++;verified='';clearErrors();result.replaceChildren(el('p','입력값이 바뀌었습니다. 다시 검사하면 최신 설정으로 결과를 확인할 수 있습니다.','muted small'));report('설정이 변경되었습니다. 저장 전에 다시 검사하세요.');sync();}
  form.addEventListener('input',stale);form.addEventListener('change',stale);
  const duplicate=definition=>{const id=definition.id.startsWith('custom-')?definition.id.toLowerCase():'custom-'+definition.id.toLowerCase();return getProviders().some(p=>p.id===id);};
  async function check(){
    if(busy)return;clearErrors();verified='';const data=request(),ticket=epoch;
    const required=['id','name','searchUrlTemplate'];const missing=required.filter(k=>!data.definition[k]).map(k=>({field:k,message:'필수 항목을 입력하세요.',severity:'error'}));
    for(const name of ['searchResult','searchTitle','searchLink','detailTitle'])if(!data.definition.selectors[name])missing.push({field:name,message:'필수 정보 위치를 입력하세요.',severity:'error'});
    if(duplicate(data.definition))missing.push({field:'id',message:'이미 등록된 ID입니다. 새 ID를 사용하거나 등록된 카드에서 수정하세요.',severity:'error'});
    for(const name of ['searchHtml','detailHtml'])if(new TextEncoder().encode(data[name]).length>48*1024)missing.push({field:name,message:'48 KiB를 넘었습니다. 페이지 전체 대신 작품 영역만 붙여 넣으세요.',severity:'error'});
    result.replaceChildren();if(missing.length){showIssues(missing);report('표시된 입력값을 확인하세요.',true);sync();return;}
    busy=true;sync();report('설정과 HTML에서 정보를 추출하는 중입니다.');
    try{
      const response=await api.post('/api/metadata/providers/definition/preview',data,{noRedirect:true}),p=response.preview;
      if(ticket!==epoch)return;
      if(!p||!Array.isArray(p.issues))throw Error('검사 결과를 확인하지 못했습니다.');
      result.replaceChildren(el('strong',p.valid?'설정 검사 완료':'수정이 필요한 항목이 있습니다.'));
      if(p.definition)result.append(el('p',`${p.definition.name} · 저장 ID ${p.definition.id}`,'small'));
      if(p.search?.url)result.append(el('p','검색 요청 주소: '+p.search.url,'owner-provider-url'));
      if(p.search?.tested){result.append(el('p',`검색 결과 카드 ${p.search.cards}개 · 후보 ${p.search.candidates.length}개`));for(const candidate of p.search.candidates)result.append(el('pre',`${candidate.title} / ${candidate.author||'작가 없음'}\n상세 링크: ${candidate.sourceUrl}\n작품 ID: ${candidate.remoteId}`,'owner-provider-preview-data'));}
      for(const section of [p.search,p.detail])if(section?.fields?.length){const table=el('table','','owner-provider-match-table');const head=el('tr');for(const title of ['위치','선택자','일치 개수'])head.append(el('th',title));table.append(head);for(const match of section.fields){const row=el('tr');for(const value of [labels[match.field]||match.field,match.selector||'미지정',String(match.count)])row.append(el('td',value));table.append(row);}result.append(table);}
      if(p.detail?.data){const d=p.detail.data;result.append(el('h4','상세 추출 결과'),el('pre',JSON.stringify({[t('제목')]:d.title,[t('작가')]:d.author,[t('소개')]:d.synopsis,[t('장르')]:d.genres,[t('태그')]:d.tags,[t('표지 주소')]:d.coverRemoteUrl},null,2),'owner-provider-preview-data'));}
      showIssues(p.issues);
      if(data.definition.searchUrlTemplate.startsWith('https://books.example.com/')){report('학습 예제의 추출 결과입니다. 실제 사이트 주소와 정보 위치로 바꾼 뒤 검사하면 등록할 수 있습니다.');}
      else {if(p.valid)verified=key();report(p.valid?'검사가 끝났습니다. 결과와 미시험 안내를 확인한 뒤 아래에서 등록하세요.':'필수 위치와 오류를 수정한 뒤 다시 검사하세요.',!p.valid);}
    }catch(error){if(ticket===epoch){result.replaceChildren(el('p',error.message||String(error),'error'));report('검사 실패: '+(error.message||error),true);}}
    finally{busy=false;sync();}
  }
  preview.addEventListener('click',()=>void check());
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(busy)return;
    if(!verified||verified!==key()){report('현재 입력값을 먼저 검사하세요.',true);return;}
    const definition=payload();busy=saving=true;sync();form.querySelectorAll('input,textarea,button').forEach(n=>n.disabled=true);report('검사한 설정으로 공급자를 추가하는 중입니다.');
    try{
      const response=await api.createCustomMetadataProvider(definition,{noRedirect:true});dirty=false;verified='';epoch++;
      report(`${response.provider?.name||definition.name} 추가 완료 · ${definition.enabled?'수집 사용':'수집 사용 안 함'} · 자동 적용 꺼짐. 아래 등록된 카드에서 활성화하고, 메타데이터 페이지에서 이 공급자를 선택해 작품을 수집하세요.`);
      try{await onSaved();}catch{report('공급자는 추가되었습니다. 목록 새로고침에 실패했으니 공급자 새로고침으로 확인하세요.',true);}
    }catch(error){report('공급자 추가 실패: '+(error.message||error),true);}
    finally{busy=saving=false;form.querySelectorAll('input,textarea,button').forEach(n=>n.disabled=false);sync();}
  });
  async function reset(){if(busy)return false;if(dirty&&!await showConfirmDialog({title:'공급자 입력 초기화',message:'작성 중인 설정과 시험 HTML을 지울까요?',confirmLabel:'입력 초기화',returnFocus:document.getElementById('owner-metadata-custom-reset')}))return false;form.reset();dirty=false;epoch++;verified='';clearErrors();result.replaceChildren(el('p','먼저 설정을 검사하세요. HTML을 생략하면 설정 형식만 검사합니다.','muted small'));report('1 → 2 → 3 순서로 입력하고 검사하세요.');sync();return true;}
  document.getElementById('owner-metadata-custom-reset')?.addEventListener('click',()=>void reset());
  document.getElementById('owner-metadata-custom-example')?.addEventListener('click',async()=>{
    if(!await reset())return;
    for(const [name,id] of Object.entries(ids))if(input(name))input(name).value=example[name]||'';
    form.querySelectorAll('[data-definition-selector]').forEach(n=>n.value=example.selectors[n.dataset.definitionSelector]||'');form.querySelectorAll('[data-definition-attribute]').forEach(n=>n.value=example.attributes[n.dataset.definitionAttribute]||'');
    stale();report('학습 예제를 넣었습니다. 3번의 검사 버튼을 누르면 어떤 값을 가져오는지 볼 수 있습니다. 예제 주소로는 실제 수집을 하지 않습니다.');
  });
  document.getElementById('owner-provider-build-url')?.addEventListener('click',()=>{
    if(busy)return;
    try{input('searchUrlTemplate').value=buildSearchTemplate(document.getElementById('owner-provider-search-example-url').value,document.getElementById('owner-provider-search-example-query').value);stale();report('검색 URL 템플릿을 만들었습니다. 다음으로 정보 위치를 지정하세요.');}catch(error){report(error.message,true);}
  });
  sync();return {isDirty:()=>dirty,payload,check};
}
