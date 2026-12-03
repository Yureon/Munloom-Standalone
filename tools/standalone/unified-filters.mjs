import {folderPath} from './scripts/rebuild/local/catalog.mjs';
import {button,labelText,labelAttr,labelOption} from './source-ui.mjs';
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
export function unifiedSourceMatches(row,kind){return kind==='all'||kind===row.kind||kind==='remote-all'&&(row.kind==='remote'||row.kind==='remote-index');}
const trees=new WeakMap();
export function buildUnifiedFolders(index,kind='all'){
 let cached=trees.get(index);if(cached?.kind===kind)return cached.nodes;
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
 const roots=[];for(const node of nodes.values()){node.count=counts.get(node.key)||0;for(let n=node.parts.length-1;n>=1;n--){const parent=nodes.get(encode(node.parts.slice(0,n)));if(parent){node.parent=parent.key;parent.children.push(node);break;}}if(!node.parent)roots.push(node);}
 const sort=(a,b)=>collator.compare(a.label,b.label)||a.key.localeCompare(b.key);roots.sort(sort);const duplicateCounts=new Map(),ordinal=new Map();for(const node of roots)if(node.parts[0]==='remote')duplicateCounts.set(node.label,(duplicateCounts.get(node.label)||0)+1);for(const node of roots)if(node.parts[0]==='remote'&&duplicateCounts.get(node.label)>1){const n=(ordinal.get(node.label)||0)+1;ordinal.set(node.label,n);node.label+=' ('+n+')';}for(const node of nodes.values())node.children.sort(sort);
 nodes.set('',{key:'',parts:[],children:roots,count:roots.reduce((n,r)=>n+r.count,0),parent:''});trees.set(index,{kind,nodes});return nodes;
}
export const DETAIL_KEYS=['tag','excludeTag','author','status','excludeStatus'];
export function unifiedDetailParams(filters={}){const p=new URLSearchParams();for(const key of DETAIL_KEYS)for(const value of (Array.isArray(filters[key])?filters[key]:[]).slice(0,64)){const v=String(value).trim().slice(0,512);if(v)p.append(key,v);}return p;}
export function installUnifiedFilters(onChange){
 const section=document.createElement('details');section.className='standalone-unified-filters';section.dataset.unifiedDetails='true';const summary=document.createElement('summary');summary.className='library-filter-trigger';const caption=document.createElement('span');labelText(caption,'서재 필터');const count=document.createElement('span');count.className='library-filter-count';count.dataset.unifiedFilterCount='true';count.hidden=true;summary.append(caption,count);
 const body=document.createElement('div');body.className='standalone-unified-filter-body';const folder=document.createElement('select');folder.dataset.unifiedFolder='true';labelAttr(folder,'aria-label','폴더');
 const trail=document.createElement('p');trail.className='standalone-unified-folder-trail';trail.dataset.userContent='';
 let nodes=new Map(),selected='',page=0,applied={},currentIndex=null,currentKind='all';
 const activeCount=()=>Number(!!selected)+Object.values(applied).reduce((n,v)=>n+v.length,0);
 function syncCount(){const n=activeCount();count.hidden=!n;count.textContent=String(n);}const size=100;const folderRow=document.createElement('div');folderRow.className='standalone-unified-folder-row';
 const previous=button('이전','Previous',()=>{page=Math.max(0,page-1);render();}),next=button('다음','Next',()=>{page++;render();});
 function render(){syncCount();const node=nodes.get(selected)||nodes.get('');folder.replaceChildren();const all=labelOption('','전체');folder.append(all);if(selected&&node){const current=new Option(node.label+' · '+node.count,selected);if(node.localized){labelText(current,node.label);current.textContent+=' · '+node.count;}else current.dataset.userContent='';folder.append(current);if(node.parent)folder.append(labelOption('parent','상위 폴더'));}
  if(selected&&!nodes.has(selected))folder.append(labelOption(selected,'현재 목록에서 해당 작품을 찾지 못했습니다.'));
  const children=node?.children||[];page=Math.min(page,Math.max(0,Math.ceil(children.length/size)-1));for(const child of children.slice(page*size,(page+1)*size)){const option=new Option(child.label+' · '+child.count,child.key);if(child.localized){labelText(option,child.label);option.textContent+=' · '+child.count;}else option.dataset.userContent='';folder.append(option);}folder.value=selected;previous.hidden=page===0;next.hidden=(page+1)*size>=children.length;trail.textContent=selected&&node&&!node.localized?node.label:'';trail.hidden=!trail.textContent;
 }
 folder.addEventListener('change',()=>{selected=folder.value==='parent'?(nodes.get(selected)?.parent||''):folder.value;page=0;render();onChange();});folderRow.append(folder,previous,next);body.append(trail,folderRow);
 const inputs=new Map();for(const [key,ko] of [['tag','태그 (쉼표로 구분)'],['excludeTag','제외'],['author','작가'],['status','연재 상태']]){const label=document.createElement('label'),caption=document.createElement('span'),input=document.createElement('input');labelText(caption,ko);input.type='text';input.maxLength=512;input.dataset.unifiedDetail=key;label.append(caption,input);inputs.set(key,input);body.append(label);}
 const actions=document.createElement('div');actions.className='library-filter-commit-actions';
 const apply=button('적용','Apply',()=>{applied=Object.fromEntries([...inputs].map(([key,input])=>[key,input.value.split(',').map(v=>v.trim()).filter(Boolean)]));syncCount();section.open=false;onChange();});apply.className='primary';apply.dataset.unifiedApply='true';
 const clear=button('전체 해제',undefined,()=>{reset();onChange();});clear.dataset.unifiedClear='true';actions.append(clear,apply);body.append(actions);section.append(summary,body);
 function reset(){selected='';page=0;applied={};for(const input of inputs.values())input.value='';section.open=false;render();}
 function ensureTree(){if(!currentIndex)return;const nextNodes=buildUnifiedFolders(currentIndex,currentKind);if(nodes===nextNodes)return;nodes=nextNodes;if(selected&&!nodes.has(selected))page=0;render();}
 section.addEventListener('toggle',()=>{if(section.open)ensureTree();});
 return {section,reset,invalidate(){currentIndex=null;nodes=new Map();render();},resetFolder(){selected='';page=0;render();},selectFolder(key){ensureTree();if(!nodes.has(key))return false;selected=key;page=0;render();onChange();return true;},setConditions(key,filters){selected=key;page=0;applied=filters;for(const [name,input] of inputs)input.value=(filters[name]||[]).join(', ');render();},update(index,kind,force=false){currentIndex=index;currentKind=kind;if(force||section.open||selected)ensureTree();else if(nodes.size){nodes=new Map();render();}},get filters(){return applied;},get folder(){return selected;},get active(){return activeCount()>0;}};
}
// Bounded per-frame card work. Do not publish after a superseding query,
// dialog close or pagehide. Existing hard page cap remains in place.
export async function renderUnifiedBatches(rows,{current,make,append,yieldFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve)),batchSize=20}){
 const size=Math.max(1,Math.min(25,batchSize|0));for(let i=0;i<rows.length;i+=size){if(!current())return false;const batch=rows.slice(i,i+size).map(make);if(!current())return false;append(batch);if(i+size<rows.length)await yieldFrame();}return current();
}
