import {folderPath} from './scripts/rebuild/local/catalog.mjs';
import {button,labelText,labelAttr,labelOption,restoreManagementFocus} from './source-ui.mjs';
// A folder key is a source-qualified route, never a display name or a URL to
// navigate to. Remote path labels are only those in the saved index.
const encode=parts=>JSON.stringify(parts);
const samePrefix=(parts,prefix)=>prefix.length<=parts.length&&prefix.every((part,i)=>part===parts[i]);
const collator=new Intl.Collator('ko',{numeric:true,sensitivity:'base'});
export function unifiedFolder(row){
 if(row.kind==='ordinary')return ['ordinary',...folderPath(row.folderPath).toLocaleLowerCase().split('/').filter(Boolean)];
 if(row.kind==='linked'||row.kind==='opfs')return [row.kind];
 const remote=row.kind==='remote-index'?row.hit:row.remote;
 return remote?.profileId?['remote',remote.profileId,...(Array.isArray(remote.trail)?remote.trail:[])]:[row.kind];
}
export function unifiedFolderMatcher(key){
 if(!key)return ()=>true;
 let parts;try{parts=JSON.parse(key);}catch{return ()=>false;}
 if(!Array.isArray(parts)||!parts.length)return ()=>false;return row=>samePrefix(unifiedFolder(row),parts);
}
export function matchesUnifiedFolder(row,key){return unifiedFolderMatcher(key)(row);}
export function unifiedSourceMatches(row,kind){if(kind.startsWith('origin:'))return !!row.origins?.includes(kind.slice(7));return kind==='all'||kind===row.kind||kind==='stored'&&(row.kind==='ordinary'||row.kind==='opfs')||kind==='remote-all'&&(row.kind==='remote'||row.kind==='remote-index');}
// Folder and facet projections are derived from a policy-filtered immutable
// snapshot. Keep at most two source views, bounded by item count; a single
// large current view may exceed the budget rather than losing functionality.
const PROJECTION_LIMIT=25000;
function projectionGet(cache,index,kind){const plans=cache.get(index),entry=plans?.get(kind);if(!entry)return;plans.delete(kind);plans.set(kind,entry);return entry.value;}
function projectionPut(cache,index,kind,value,size){let plans=cache.get(index);if(!plans){plans=new Map();cache.set(index,plans);}plans.delete(kind);plans.set(kind,{value,size});let total=[...plans.values()].reduce((n,p)=>n+p.size,0);while(plans.size>1&&(plans.size>2||total>PROJECTION_LIMIT)){const key=plans.keys().next().value;total-=plans.get(key).size;plans.delete(key);}return value;}
// Only snapshots published by the unified index builder may share aggregates.
// Weak links do not retain a chain of obsolete catalog snapshots.
const aggregateLineage=new WeakMap(),aggregateState=new WeakMap(),aggregateStats=new WeakMap();
export function createUnifiedAggregationTracker(){
 let previous=null;return {clear(){previous=null;},publish(index){
  // Hold the current bounded snapshot through the debounce/invalidation gap;
  // the new snapshot links weakly to it, never forming a retained chain.
  if(typeof WeakRef==='function'&&index.length<=PROJECTION_LIMIT){aggregateLineage.set(index,previous?new WeakRef(previous):null);previous=index;}else previous=null;
  return index;
 }};
}
export function unifiedAggregateStats(index){return {...(aggregateStats.get(index)||{})};}
// A contribution carries a count key and, optionally, a visible representative.
// The representative is the first in catalog order, not an arbitrary spelling.
function aggregate(index,kind,cache,describe,type,groupOf=()=>'all'){
 const priorIndex=aggregateLineage.get(index)?.deref(),prior=priorIndex&&cache.get(priorIndex)?.get(kind)?.value,old=prior&&aggregateState.get(prior);
 const currentRows=index.filter(row=>unifiedSourceMatches(row,kind));
 let counts=new Map(),first=new Map(),mode='full',updates=0,added=currentRows,removed=[],ranks=null,repairRows=0;
 if(old&&priorIndex!==index){
  const previousRows=priorIndex.filter(row=>unifiedSourceMatches(row,kind)),before=new Map(previousRows.map((row,i)=>[row,i]));
  ranks=new Map(currentRows.map((row,i)=>[row,i]));
  if(before.size===previousRows.length&&ranks.size===currentRows.length){
   // Stable relative order of surviving rows is required for first-label reuse.
   // Changed rows can appear anywhere; an arbitrary reorder uses the cold path.
   let last=-1,ordered=true;const plus=[],minus=[];
   for(const row of currentRows){const i=before.get(row);if(i===undefined)plus.push(row);else{if(i<last)ordered=false;last=i;}}
   for(const row of previousRows)if(!ranks.has(row))minus.push(row);
   if(ordered&&plus.length+minus.length<=Math.max(32,currentRows.length/4)){
    counts=new Map(old.counts);first=new Map(old.first);added=plus;removed=minus;mode='delta';
   }
  }
 }
 const record=(row,c,ordinal)=>{first.set(c.key,{row,value:c.value,ordinal});};
 if(mode==='full'){
  for(const row of currentRows){let ordinal=0;for(const c of describe(row)){counts.set(c.key,(counts.get(c.key)||0)+1);updates++;if(c.value&&!first.has(c.key))record(row,c,ordinal);ordinal++;}}
 }else{
  const missing=new Map();
  for(const row of removed)for(const c of describe(row)){const n=counts.get(c.key)-1;if(n>0)counts.set(c.key,n);else counts.delete(c.key);if(first.get(c.key)?.row===row){first.delete(c.key);missing.set(c.key,groupOf(row));}updates++;}
  for(const row of added){let ordinal=0;for(const c of describe(row)){counts.set(c.key,(counts.get(c.key)||0)+1);updates++;if(c.value&&!missing.has(c.key)){const previous=first.get(c.key);if(!previous||ranks.get(row)<ranks.get(previous.row))record(row,c,ordinal);}ordinal++;}}
  for(const key of missing.keys())if(!counts.has(key))missing.delete(key);
  // Repair only representatives invalidated by removal. Stop as soon as every
  // affected visible key has a new first row (hidden provider prefixes may not).
  const groups=new Map();for(const group of missing.values())groups.set(group,(groups.get(group)||0)+1);
  for(const row of currentRows){if(!missing.size)break;const group=groupOf(row);if(!groups.has(group))continue;repairRows++;let ordinal=0;for(const c of describe(row)){if(c.value&&missing.has(c.key)){const expected=missing.get(c.key);missing.delete(c.key);record(row,c,ordinal);const n=groups.get(expected)-1;if(n)groups.set(expected,n);else groups.delete(expected);}ordinal++;}}
  // Preserve first-appearance insertion order, including collator ties.
  first=new Map([...first].sort((a,b)=>ranks.get(a[1].row)-ranks.get(b[1].row)||a[1].ordinal-b[1].ordinal));
 }
 const stats=aggregateStats.get(index)||{};stats[type]={mode,added:added.length,removed:removed.length,updates,visible:currentRows.length,repairRows};aggregateStats.set(index,stats);
 return {counts,first};
}
function rememberAggregate(index,result,state){
 // Keep only bounded distinct keys and representative records, not per-book
 // descriptors. Existing snapshot caches own the lifetime of these maps.
 if(aggregateLineage.has(index)&&state.counts.size<=PROJECTION_LIMIT&&state.first.size<=PROJECTION_LIMIT)aggregateState.set(result,state);
}
const trees=new WeakMap();
// Scratch memo only for one traversal of a policy-filtered snapshot. Ordinary
// paths have no provider identity or per-row label; remote rows always take
// the original path. Exact raw spelling matters for the first representative.
// Bound both entries and path lengths, and never retain this across queries.
export function memoOrdinaryFolder(project){
 const paths=new Map();
 return row=>{
  const path=row.folderPath;
  if(row.kind!=='ordinary'||typeof path!=='string'||path.length>128)return project(row);
  if(paths.has(path))return paths.get(path);
  const result=project(row);if(paths.size<4096&&(!Array.isArray(result)||result.length<=9))paths.set(path,result);return result;
 };
}
function folderContribution(row){
 const names=row.kind==='ordinary'?folderPath(row.folderPath).split('/').filter(Boolean):[];
 const parts=row.kind==='ordinary'?['ordinary',...names.join('/').toLocaleLowerCase().split('/').filter(Boolean)]:unifiedFolder(row);if(!parts.length)return [];
 const root=parts[0]==='remote'?parts.slice(0,2):parts.slice(0,1),out=[];
 for(let i=root.length;i<=parts.length;i++){
  const path=parts.slice(0,i),key=encode(path);let node=null;
  if(i===root.length)node={key,parts:path,label:parts[0]==='remote'?row.source||'원격 서재':({ordinary:'일반 서재',linked:'연결 파일',opfs:'OPFS'}[parts[0]]||parts[0]),localized:parts[0]!=='remote'||!row.source};
  else if(parts[0]==='ordinary')node={key,parts:path,label:names[i-2],localized:false};
  else if(row.kind==='remote-index'&&i===parts.length&&row.folderLabel)node={key,parts:path,label:row.folderLabel,localized:false};
  out.push({key,value:node});
 }return out;
}
function coldUnifiedFolders(index,kind='all'){
 const cached=projectionGet(trees,index,kind);if(cached)return cached;
 const nodes=new Map(),counts=new Map();
 const add=(parts,label,localized=false)=>{const key=encode(parts);if(!nodes.has(key))nodes.set(key,{key,parts,label,localized,parent:'',children:[],count:0});};
 for(const row of index){if(!unifiedSourceMatches(row,kind))continue;const parts=unifiedFolder(row);if(!parts.length)continue;
  const root=parts[0]==='remote'?parts.slice(0,2):parts.slice(0,1);
  add(root,parts[0]==='remote'?row.source||'원격 서재':({ordinary:'일반 서재',linked:'연결 파일',opfs:'OPFS'}[parts[0]]||parts[0]),parts[0]!=='remote'||!row.source);
  if(parts[0]==='ordinary'){const names=folderPath(row.folderPath).split('/').filter(Boolean);for(let i=1;i<parts.length;i++)add(parts.slice(0,i+1),names[i-1]);}
  // Do not invent intermediate provider names or display opaque route tokens.
  if(row.kind==='remote-index'&&parts.length>2&&row.folderLabel)add(parts,row.folderLabel);
  for(let i=root.length;i<=parts.length;i++){const key=encode(parts.slice(0,i));counts.set(key,(counts.get(key)||0)+1);}
 }
 return finishFolders(index,kind,nodes,counts);
}
function finishFolders(index,kind,nodes,counts,state){
 const roots=[];for(const node of nodes.values()){node.count=counts.get(node.key)||0;for(let n=node.parts.length-1;n>=1;n--){const parent=nodes.get(encode(node.parts.slice(0,n)));if(parent){node.parent=parent.key;parent.children.push(node);break;}}if(!node.parent)roots.push(node);}
 const sort=(a,b)=>collator.compare(a.label,b.label)||a.key.localeCompare(b.key);roots.sort(sort);const duplicateCounts=new Map(),ordinal=new Map();for(const node of roots)if(node.parts[0]==='remote')duplicateCounts.set(node.label,(duplicateCounts.get(node.label)||0)+1);for(const node of roots)if(node.parts[0]==='remote'&&duplicateCounts.get(node.label)>1){const n=(ordinal.get(node.label)||0)+1;ordinal.set(node.label,n);node.label+=' ('+n+')';}for(const node of nodes.values())node.children.sort(sort);
 nodes.set('',{key:'',parts:[],children:roots,count:roots.reduce((n,r)=>n+r.count,0),parent:''});if(state)rememberAggregate(index,nodes,state);return projectionPut(trees,index,kind,nodes,nodes.size);
}
export function buildUnifiedFolders(index,kind='all'){
 if(!aggregateLineage.has(index))return coldUnifiedFolders(index,kind);
 const cached=projectionGet(trees,index,kind);if(cached)return cached;
 const state=aggregate(index,kind,trees,memoOrdinaryFolder(folderContribution),'folders',row=>row.kind==='remote-index'?'remote':row.kind),{counts,first}=state,nodes=new Map();
 for(const [key,{value:node}] of first)nodes.set(key,{...node,parts:node.parts.slice(),parent:'',children:[],count:0});
 return finishFolders(index,kind,nodes,counts,state);
}
export const DETAIL_KEYS=['tag','excludeTag','author','status','excludeStatus'];
export function unifiedDetailParams(filters={}){const p=new URLSearchParams();for(const key of DETAIL_KEYS)for(const value of (Array.isArray(filters[key])?filters[key]:[]).slice(0,64)){const v=String(value).trim().slice(0,512);if(v)p.append(key,v);}return p;}
const facetKey=value=>String(value??'').trim().toLocaleLowerCase();
const facetCache=new WeakMap();
// Count only rows in the already policy-filtered catalog and current source.
// A facet is not a new catalog query; counts describe the source before other filters.
function facetContribution(row){
 const out=[];for(const [key,values] of [['tag',row.tags||[]],['author',[row.author]],['status',[row.publicationStatus]]]){const seen=new Set();for(const raw of values){const value=String(raw??'').trim(),id=facetKey(value);if(!id||seen.has(id)||value.length>512)continue;seen.add(id);out.push({key:key+'\0'+id,value:{group:key,id,value}});}}return out;
}
function coldUnifiedFacets(index,kind='all'){
 const cached=projectionGet(facetCache,index,kind);if(cached)return cached;
 const groups={tag:new Map(),author:new Map(),status:new Map()};
 for(const row of index){if(!unifiedSourceMatches(row,kind))continue;for(const [key,values] of [['tag',row.tags||[]],['author',[row.author]],['status',[row.publicationStatus]]]){const seen=new Set();for(const raw of values){const value=String(raw??'').trim(),id=facetKey(value);if(!id||seen.has(id)||value.length>512)continue;seen.add(id);const item=groups[key].get(id);if(item)item.count++;else groups[key].set(id,{value,count:1});}}}
 const facets=Object.fromEntries(Object.entries(groups).map(([key,items])=>[key,[...items.values()].sort((a,b)=>b.count-a.count||collator.compare(a.value,b.value))]));return projectionPut(facetCache,index,kind,facets,Object.values(facets).reduce((n,items)=>n+items.length,0));
}
export function unifiedFacets(index,kind='all'){
 if(!aggregateLineage.has(index))return coldUnifiedFacets(index,kind);
 const cached=projectionGet(facetCache,index,kind);if(cached)return cached;
 const state=aggregate(index,kind,facetCache,facetContribution,'facets'),{counts,first}=state;
 const groups={tag:new Map(),author:new Map(),status:new Map()};
 for(const [key,{value:{group,id,value}}] of first)groups[group].set(id,{value,count:counts.get(key)});
 const facets=Object.fromEntries(Object.entries(groups).map(([key,items])=>[key,[...items.values()].sort((a,b)=>b.count-a.count||collator.compare(a.value,b.value))]));rememberAggregate(index,facets,state);return projectionPut(facetCache,index,kind,facets,Object.values(facets).reduce((n,items)=>n+items.length,0));
}
// Facet arrays belong to immutable snapshot results. Build their membership
// index once; render only a bounded page and any explicitly selected extras.
const facetMembership=new WeakMap();
export function unifiedFacetPage(values,selected,page=0,{query='',selectedOnly=false}={}){
 let known=facetMembership.get(values);if(!known){known=new Set(values.map(v=>facetKey(v.value)));facetMembership.set(values,known);}
 const missing=new Map(),selectedIds=new Set();for(const value of selected){const id=facetKey(value);selectedIds.add(id);if(!known.has(id)&&!missing.has(id))missing.set(id,{value,count:0});}
 const term=facetKey(query),matches=item=>{const id=facetKey(item.value);return (!selectedOnly||selectedIds.has(id))&&(!term||id.includes(term));};
 const visible=term||selectedOnly?values.filter(matches):values,extras=term||selectedOnly?[...missing.values()].filter(matches):[...missing.values()];
 const total=visible.length+extras.length,safePage=Math.max(0,Math.min(page,Math.max(0,Math.ceil(total/100)-1))),start=safePage*100;
 const rows=visible.slice(start,start+100);if(rows.length<100&&start+100>visible.length)rows.push(...extras.slice(Math.max(0,start-visible.length),Math.max(0,start+100-visible.length)));
 return {rows,total,page:safePage};
}
export function normalizedUnifiedDetails(filters={}){const params=unifiedDetailParams(filters);return Object.fromEntries(DETAIL_KEYS.map(key=>[key,[...new Map(params.getAll(key).map(value=>[facetKey(value),value])).values()]]));}
export function cycleUnifiedFacet(filters,key,value){
 const next=normalizedUnifiedDetails(filters),id=facetKey(value),negative={tag:'excludeTag',status:'excludeStatus'}[key];if(!id||!['tag','status','author'].includes(key))return next;
 const positive=next[key].some(v=>facetKey(v)===id),excluded=negative&&next[negative].some(v=>facetKey(v)===id);
 if(!excluded&&positive&&negative&&next[negative].length>=64||!positive&&!excluded&&next[key].length>=64)return next;
 next[key]=next[key].filter(v=>facetKey(v)!==id);if(negative)next[negative]=next[negative].filter(v=>facetKey(v)!==id);
 if(!excluded&&positive&&negative)next[negative].push(String(value).trim());else if(!positive&&!excluded)next[key].push(String(value).trim());return next;
}
export function installUnifiedFilters(onChange){
 const section=document.createElement('dialog');section.className='local-import-dialog standalone-unified-filters';section.dataset.unifiedDetails='true';section.dataset.standaloneManagement='true';section.id='standalone-unified-filter-dialog';section.setAttribute('aria-labelledby','standalone-unified-filter-title');const summary=document.createElement('button');summary.type='button';summary.className='library-filter-trigger standalone-unified-filter-trigger';summary.dataset.unifiedFilterTrigger='true';summary.setAttribute('aria-haspopup','dialog');summary.setAttribute('aria-controls',section.id);summary.setAttribute('aria-expanded','false');const caption=document.createElement('span');labelText(caption,'필터');labelAttr(summary,'aria-label','서재 필터');const count=document.createElement('span');count.className='library-filter-count';count.dataset.unifiedFilterCount='true';count.hidden=true;summary.append(caption,count);
 const body=document.createElement('div');body.className='standalone-unified-filter-body';const header=document.createElement('div');header.className='library-filter-panel-header';const heading=document.createElement('strong');labelText(heading,'서재 필터');heading.id='standalone-unified-filter-title';const dismiss=button('닫기',undefined,()=>section.close());dismiss.className='library-filter-trigger';dismiss.dataset.unifiedFilterClose='true';header.append(heading,dismiss);const sourceRow=document.createElement('label');sourceRow.className='standalone-unified-source-field';const sourceLabel=document.createElement('span');labelText(sourceLabel,'검색 대상');sourceRow.append(sourceLabel);const chips=document.createElement('div');chips.className='library-active-filters standalone-unified-active-filters';chips.hidden=true;const folder=document.createElement('select');folder.dataset.unifiedFolder='true';labelAttr(folder,'aria-label','폴더');
 const trail=document.createElement('p');trail.className='standalone-unified-folder-trail';trail.dataset.userContent='';
 let nodes=new Map(),selected='',page=0,applied={},draft=normalizedUnifiedDetails(),currentIndex=null,currentKind='all',facets={tag:[],author:[],status:[]};
 const activeCount=()=>Number(!!selected)+Object.values(applied).reduce((n,v)=>n+v.length,0);
 function syncCount(){const n=activeCount();count.hidden=!n;count.textContent=String(n);summary.classList.toggle('active',!!n);renderActive();}const size=100;const folderRow=document.createElement('div');folderRow.className='standalone-unified-folder-row';
 const previous=button('이전','Previous',()=>{page=Math.max(0,page-1);render();}),next=button('다음','Next',()=>{page++;render();});
 function render(){const node=nodes.get(selected);folder.replaceChildren();const all=labelOption('','전체');folder.append(all);if(selected&&node){const current=new Option(node.label+' · '+node.count,selected);if(node.localized){labelText(current,node.label);current.textContent+=' · '+node.count;}else current.dataset.userContent='';folder.append(current);if(node.parent)folder.append(labelOption('parent','상위 폴더'));}
  if(selected&&!nodes.has(selected))folder.append(labelOption(selected,'현재 목록에서 해당 작품을 찾지 못했습니다.'));
  const children=node?.children||[];page=Math.min(page,Math.max(0,Math.ceil(children.length/size)-1));for(const child of children.slice(page*size,(page+1)*size)){const option=new Option(child.label+' · '+child.count,child.key);if(child.localized){labelText(option,child.label);option.textContent+=' · '+child.count;}else option.dataset.userContent='';folder.append(option);}folder.value=selected;previous.hidden=page===0;next.hidden=(page+1)*size>=children.length;trail.textContent=selected&&node&&!node.localized?node.label:'';trail.hidden=!trail.textContent;syncCount();
 }
 folder.addEventListener('change',()=>{selected=folder.value==='parent'?(nodes.get(selected)?.parent||''):folder.value;page=0;render();onChange();});folderRow.append(folder,previous,next);body.append(trail,folderRow);
 const facetSections=new Map(),facetPage=new Map();
 const guidance=document.createElement('p');guidance.className='library-filter-status';labelText(guidance,'항목을 누를 때마다 선택 → 제외 → 해제됩니다. 선택 조건을 조합하고, 제외 조건은 항상 우선합니다.');body.append(guidance);
 const labels={tag:'태그',status:'연재 상태',author:'작가'},statusLabels={complete:'완결',completed:'완결',ongoing:'미완결·미표기'};
 const displayValue=(el,key,value)=>{if(key==='status'&&statusLabels[value])labelText(el,statusLabels[value]);else{el.textContent=value;el.dataset.userContent='';}};
 for(const key of ['status','tag','author']){
  const group=document.createElement('section');group.className='library-filter-section standalone-unified-facet';const title=document.createElement('h3');title.id='standalone-facet-title-'+key;labelText(title,labels[key]);group.setAttribute('aria-labelledby',title.id);
  const controls=document.createElement('div');controls.className='standalone-facet-controls';
  const search=document.createElement('input');search.type='search';search.maxLength=512;search.dataset.unifiedFacetSearch=key;search.id='standalone-facet-search-'+key;labelAttr(search,'placeholder','검색어');
  const searchLabel=document.createElement('label');searchLabel.className='standalone-facet-search-label';searchLabel.htmlFor=search.id;const searchCaption=document.createElement('span');searchCaption.id=search.id+'-label';labelText(searchCaption,'검색어');search.setAttribute('aria-labelledby',title.id+' '+searchCaption.id);searchLabel.append(searchCaption,search);
  const onlyLabel=document.createElement('label');onlyLabel.className='standalone-facet-selected';const only=document.createElement('input');only.type='checkbox';only.dataset.unifiedFacetSelected=key;const onlyText=document.createElement('span');labelText(onlyText,'선택됨');onlyLabel.append(only,onlyText);controls.append(searchLabel,onlyLabel);controls.hidden=key==='status';
  const options=document.createElement('div');options.className='library-filter-options library-filter-options-scroll';options.dataset.unifiedFacets=key;
  const empty=document.createElement('p');empty.className='library-filter-empty';labelText(empty,'검색 결과가 없습니다.');empty.hidden=true;
  const nav=document.createElement('div');nav.className='standalone-facet-nav';const range=document.createElement('span');range.className='standalone-facet-range';range.dataset.unifiedFacetRange=key;range.setAttribute('role','status');range.setAttribute('aria-atomic','true');range.dataset.userContent='';
  const go=delta=>{facetPage.set(key,(facetPage.get(key)||0)+delta);options.scrollTop=0;renderFacets(null,key);if((delta<0?prev:next).hidden)range.focus({preventScroll:true});};range.tabIndex=-1;
  const prev=button('이전','Previous',()=>go(-1)),next=button('다음','Next',()=>go(1));nav.append(range,prev,next);group.append(title,controls,options,empty,nav);body.append(group);facetSections.set(key,{group,options,prev,next,search,only,range,empty});
  const narrow=()=>{facetPage.set(key,0);options.scrollTop=0;renderFacets(null,key);};let composing=false;search.addEventListener('compositionstart',()=>{composing=true;});search.addEventListener('compositionend',()=>{composing=false;narrow();});search.addEventListener('input',event=>{if(!composing&&!event.isComposing)narrow();});only.addEventListener('change',narrow);
 }
 const manual=document.createElement('div');manual.className='standalone-unified-manual-fields';manual.hidden=true;const manualToggle=button('직접 입력',undefined,()=>{manual.hidden=!manual.hidden;manualToggle.setAttribute('aria-expanded',String(!manual.hidden));});manualToggle.className='library-filter-trigger';manualToggle.dataset.unifiedManual='true';manualToggle.setAttribute('aria-expanded','false');body.append(manualToggle,manual);
 const inputs=new Map();for(const [key,ko] of [['tag','태그 (쉼표로 구분)'],['excludeTag','제외'],['author','작가'],['status','연재 상태'],['excludeStatus','제외']]){const label=document.createElement('label'),caption=document.createElement('span'),input=document.createElement('input');labelText(caption,ko);input.type='text';input.maxLength=512;input.dataset.unifiedDetail=key;input.addEventListener('input',()=>{draft=normalizedUnifiedDetails({...draft,[key]:input.value.split(',')});renderFacets();});label.append(caption,input);inputs.set(key,input);manual.append(label);}
 function syncDraft(){draft=normalizedUnifiedDetails(applied);for(const [key,input] of inputs)input.value=draft[key].join(', ');}
 function renderFacets(focus,onlyKey){if(!section.open)return;for(const [key,{group,options,prev,next,search,only,range,empty}] of facetSections){if(onlyKey&&key!==onlyKey)continue;const negative={tag:'excludeTag',status:'excludeStatus'}[key],selectedValues=[...draft[key],...(negative?draft[negative]:[])];const {rows,total,page}=unifiedFacetPage(facets[key],selectedValues,facetPage.get(key)||0,{query:search.value,selectedOnly:only.checked});facetPage.set(key,page);options.replaceChildren();group.hidden=!(facets[key].length||selectedValues.length||search.value||only.checked);prev.hidden=page===0;next.hidden=(page+1)*100>=total;range.textContent=total?`${page*100+1}–${page*100+rows.length} / ${total}`:'0 / 0';empty.hidden=!!total;options.hidden=!total;
 let focused=false;for(const {value,count:n} of rows){const id=facetKey(value),excluded=negative&&draft[negative].some(v=>facetKey(v)===id),included=!excluded&&draft[key].some(v=>facetKey(v)===id);const b=document.createElement('button');b.type='button';b.className='library-filter-option';b.classList.toggle('active',included);b.classList.toggle('excluded',!!excluded);b.dataset.unifiedFacet=key;b.dataset.facetValue=value;b.setAttribute('aria-pressed',String(!!(included||excluded)));b.dataset.facetState=excluded?'excluded':included?'included':'neutral';const label=document.createElement('span');displayValue(label,key,value);const tally=document.createElement('small');tally.className='library-filter-option-count';tally.textContent=String(n);b.append(label,tally);b.addEventListener('click',()=>{draft=cycleUnifiedFacet(draft,key,value);for(const [name,input] of inputs)if(name===key||name===negative)input.value=draft[name].join(', ');renderFacets([key,id],key);});options.append(b);if(focus?.[0]===key&&focus[1]===id){b.focus({preventScroll:true});focused=true;}}
 if(focus?.[0]===key&&!focused){if(group.hidden)dismiss.focus({preventScroll:true});else if(key==='status')range.focus({preventScroll:true});else (only.checked?only:search).focus({preventScroll:true});}}
 }
 function resetFacetBrowse(){facetPage.clear();for(const {search,only,options} of facetSections.values()){search.value='';only.checked=false;options.scrollTop=0;}}
 function renderActive(){chips.replaceChildren();if(selected){const b=button('',undefined,()=>{selected='';page=0;render();onChange();});b.className='library-active-filter-chip';b.textContent=(nodes.get(selected)?.label||trMissing())+' ×';b.dataset.userContent='';chips.append(b);}for(const key of DETAIL_KEYS)for(const value of applied[key]||[]){const b=document.createElement('button');b.type='button';b.className='library-active-filter-chip';b.classList.toggle('excluded',key.startsWith('exclude'));const label=document.createElement('span');displayValue(label,key==='excludeStatus'?'status':key,value);const x=document.createElement('span');x.textContent=' ×';x.setAttribute('aria-hidden','true');b.append(label,x);b.addEventListener('click',()=>{applied={...applied,[key]:applied[key].filter(v=>v!==value)};syncDraft();syncCount();renderFacets();onChange();});chips.append(b);}chips.hidden=!chips.childElementCount;}
 function trMissing(){return folder.selectedOptions?.[0]?.textContent||'폴더';}
 const actions=document.createElement('div');actions.className='library-filter-commit-actions';
 const apply=button('적용','Apply',()=>{applied=normalizedUnifiedDetails(draft);syncCount();section.close();onChange();});apply.className='primary';apply.dataset.unifiedApply='true';
 const clear=button('전체 해제',undefined,()=>{reset();onChange();});clear.dataset.unifiedClear='true';actions.append(clear,apply);section.append(header,sourceRow,body,actions);document.body.append(section);
 function reset(){selected='';page=0;applied={};syncDraft();if(section.open)section.close();render();}
 function ensureTree(){if(!currentIndex)return;const nextNodes=buildUnifiedFolders(currentIndex,currentKind);if(nodes===nextNodes)return;nodes=nextNodes;if(selected&&!nodes.has(selected))page=0;render();}
 let opener=null;function open(trigger=summary,sourceOnly=false){if(section.open)return;opener=trigger;body.hidden=actions.hidden=sourceOnly;resetFacetBrowse();syncDraft();ensureTree();section.showModal();summary.setAttribute('aria-expanded','true');if(!sourceOnly&&currentIndex)facets=unifiedFacets(currentIndex,currentKind);renderFacets();}summary.addEventListener('click',()=>open());section.addEventListener('close',()=>{if(section.open)return;summary.setAttribute('aria-expanded','false');syncDraft();for(const {group,options} of facetSections.values()){group.hidden=true;options.replaceChildren();}manual.hidden=true;manualToggle.setAttribute('aria-expanded','false');restoreManagementFocus(opener);opener=null;});
 return {section,trigger:summary,sourceRow,body,open,close(){if(section.open)section.close();},chips,reset,invalidate(){currentIndex=null;nodes=new Map();facets={tag:[],author:[],status:[]};facetPage.clear();render();renderFacets();},resetFolder(){selected='';page=0;render();},selectFolder(key){ensureTree();if(!nodes.has(key))return false;selected=key;page=0;render();onChange();return true;},setConditions(key,filters){selected=key;page=0;applied=normalizedUnifiedDetails(filters);syncDraft();render();renderFacets();},update(index,kind,force=false){if(currentKind!==kind)resetFacetBrowse();currentIndex=index;currentKind=kind;if(section.open){facets=unifiedFacets(index,kind);renderFacets();}if(force||section.open||selected)ensureTree();else if(nodes.size){nodes=new Map();render();}},get filters(){return applied;},get folder(){return selected;},get active(){return activeCount()>0;}};
}
// Bounded per-frame card work. Do not publish after a superseding query,
// dialog close or pagehide. Existing hard page cap remains in place.
export async function renderUnifiedBatches(rows,{current,make,append,yieldFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve)),batchSize=20}){
 const size=Math.max(1,Math.min(25,batchSize|0));for(let i=0;i<rows.length;i+=size){if(!current())return false;const batch=rows.slice(i,i+size).map(make);if(!current())return false;append(batch);if(i+size<rows.length)await yieldFrame();}return current();
}

// A fresh text-query replacement can build in bounded batches without touching
// the live DOM. Recheck the epoch after the final await, then commit once.
export async function renderUnifiedReplacement(rows,{current,make,commit,yieldFrame,batchSize}){
 const staged=[];
 const completed=await renderUnifiedBatches(rows,{current,make,append:batch=>staged.push(...batch),yieldFrame,batchSize});
 if(!completed||!current())return false;commit(staged);return true;
}
