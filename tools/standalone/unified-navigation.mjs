// Source-qualified navigation reuses the existing row/tile renderers without
// passing any source identity into native destructive or drag/drop handlers.
import {createNovelItem} from './scripts/rebuild/features/library-tree-renderer.mjs';
import {folderTile,explorerFolderButton} from './scripts/rebuild/features/library-explorer-renderer.mjs';
import {button,labelText,labelAttr,tr} from './source-ui.mjs';
import {unifiedFolder,DETAIL_KEYS,unifiedDetailParams} from './unified-filters.mjs';
import {originKinds,originName,storageLabel} from './shelf-origin.mjs';
export const unifiedViewMode=value=>['shelf','files','explorer'].includes(value)?value:'shelf';
export function normalizeUnifiedConditions(item={}){
 const kind=['all','ordinary','stored','linked','opfs','remote-all','remote','remote-index',...originKinds].includes(item.kind)?item.kind:'all';
 let folder='';try{const parts=JSON.parse(item.folder);if(Array.isArray(parts)&&parts.length<=128&&parts.length&&parts.every(p=>typeof p==='string'&&p.length<=1024)&&item.folder.length<=8192)folder=JSON.stringify(parts);}catch{}
 const params=unifiedDetailParams(item.details||{}),details=Object.fromEntries(DETAIL_KEYS.map(k=>[k,params.getAll(k)]));
 return {kind,folder,details,scope:['favorites','recent'].includes(item.scope)?item.scope:'all',query:String(item.query??'').slice(0,512).trim(),sort:['title','recent','random'].includes(item.sort)?item.sort:'title',view:unifiedViewMode(item.view)};
}
// Older smart shelves could project only ordinary books in the combined view.
// The ordinary picker now opens the native management shelf, so preserve those
// saved conditions with the source-qualified ordinary root in the all view.
export function navigationUnifiedConditions(item){
 const next=normalizeUnifiedConditions(item);if(next.kind!=='ordinary')return next;
 if(next.folder&&JSON.parse(next.folder)[0]!=='ordinary')return null;
 return {...next,kind:'all',folder:next.folder||JSON.stringify(['ordinary'])};
}
export function visibleUnifiedFolder(row,nodes){const parts=unifiedFolder(row);while(parts.length){const key=JSON.stringify(parts);if(nodes.has(key))return key;parts.pop();}return '';}
export function unifiedFolderTrail(nodes,key){const trail=[],seen=new Set();while(key&&nodes.has(key)&&!seen.has(key)){seen.add(key);const node=nodes.get(key);trail.unshift(node);key=node.parent;}return trail;}
function scrub(root){for(const el of [root,...root.querySelectorAll('*')])for(const name of [...el.getAttributeNames()])if(/^data-(?:novel-id|folder-key|type|library-)/.test(name)||name==='draggable')el.removeAttribute(name);}
export function renderUnifiedFileRow(app,row,{source,read,menu:openMenu,favorite,adult=false,mode='explorer'}){
 const wrapper=document.createElement('div');wrapper.className=mode==='files'?'standalone-unified-entry standalone-unified-tree-file':'standalone-unified-entry library-explorer-novel-entry';wrapper.dataset.unifiedKind=row.kind;wrapper.dataset.unifiedId=row.id;wrapper.setAttribute('role','listitem');
 const model={id:row.readingId||row.id,title:row.title,author:row.author,tags:row.tags,isAdult:adult,extent:row.extent,hasIllustrations:row.hasIllustrations,isComic:row.isComic,sourceExtension:row.sourceExtension,comicExtension:row.comicExtension};
 const line=createNovelItem({state:{...app.state,current:null,bookmarks:[]}},model,{bookmarkCountByNovel:new Map()});scrub(line);
 const open=line.querySelector('.novel-open-btn');if(mode==='files'){const glyph=document.createElement('span');glyph.className='standalone-tree-file-icon';glyph.setAttribute('aria-hidden','true');glyph.textContent='▤';open.prepend(glyph);}open.dataset.unifiedOpen='true';open.addEventListener('click',read);if(row.kind==='remote-index')open.setAttribute('aria-label',row.title+' · '+tr('폴더로 이동','Go to folder'));
 line.querySelectorAll('.library-title-track,.novel-title').forEach(el=>el.dataset.userContent='');
 const menu=line.querySelector('.novel-action-btn');if(openMenu){menu.dataset.unifiedMenu='true';menu.setAttribute('aria-haspopup','dialog');menu.addEventListener('click',()=>openMenu(menu));}else menu.remove();
 const footer=document.createElement('div');footer.className='standalone-unified-footer';const storage=document.createElement('small');storage.dataset.storageKind=row.kind;labelText(storage,storageLabel(row));footer.append(storage);if(row.hasStoredCopy){const copy=document.createElement('small');copy.dataset.unifiedStoredCopy='true';labelText(copy,'기기 저장본 있음');footer.append(copy);}const name=document.createElement('small');name.textContent=source;name.dataset.userContent='';if(mode!=='files'||row.kind!=='ordinary'||!row.origins?.length)footer.append(name);for(const key of row.origins||[]){const badge=document.createElement('small');badge.className='standalone-origin-tag';badge.dataset.origin=key;labelText(badge,originName(key),originName(key,true));footer.append(badge);}
 if(favorite){const star=button('즐겨찾기',undefined,()=>favorite(star));star.className='library-filter-trigger standalone-unified-row-favorite';star.dataset.unifiedFavorite='true';star.setAttribute('aria-pressed',String(!!row.favorite));footer.append(star);}
 if(row.kind==='remote-index'){const note=document.createElement('small');labelText(note,'폴더로 이동');footer.append(note);}
 // Tree files have their own full-width row; keep actions beside the metadata.
 if(mode==='files'){const actions=document.createElement('div');actions.className='standalone-tree-file-actions';const star=footer.querySelector('[data-unified-favorite]');if(star)actions.append(star);if(openMenu)actions.append(menu);if(actions.childElementCount)footer.append(actions);}
 wrapper.append(line,footer);return wrapper;
}
// Shared shelf controls, independent of native file mutation routing.
export function createUnifiedScopeTabs(scope){
 scope.hidden=true;const element=document.createElement('div');element.className='library-scope-tabs standalone-unified-scope-tabs';element.setAttribute('role','group');labelAttr(element,'aria-label','범위');
 for(const [value,ko] of [['all','전체'],['favorites','즐겨찾기'],['recent','최근']]){const tab=button(ko,undefined,()=>{if(scope.value===value)return;scope.value=value;scope.dispatchEvent(new Event('change'));});tab.className='library-scope-tab';tab.dataset.unifiedScopeTab=value;element.append(tab);}
 function sync(){for(const tab of element.children){const selected=tab.dataset.unifiedScopeTab===scope.value;tab.classList.toggle('active',selected);tab.setAttribute('aria-pressed',String(selected));}}sync();return {element,sync};
}
export function createUnifiedToolbar({scope,scopeTabs,detail,status,refresh}){
 const controls=document.createElement('div');controls.className='standalone-unified-controls';const actions=document.createElement('div');actions.className='standalone-unified-actions';const reload=button('검색 목록 새로고침','Refresh search list',refresh);reload.className='library-filter-trigger standalone-unified-refresh';actions.append(reload);controls.append(scope,scopeTabs,actions);const toolbar=document.createElement('div');toolbar.className='standalone-unified-toolbar';toolbar.append(controls,detail,status);return toolbar;
}
// A bounded visible tree, not a recursive DOM of every catalog folder.
export function planUnifiedFolderTree(nodes,expanded,selected='',page=0,size=100){
 const rows=[],stack=[...(nodes.get('')?.children||[])].reverse().map(node=>({node,depth:0})),seen=new Set();
 while(stack.length){const entry=stack.pop(),{node,depth}=entry;if(seen.has(node.key))continue;seen.add(node.key);rows.push(entry);if(expanded.has(node.key))for(let i=node.children.length-1;i>=0;i--)stack.push({node:node.children[i],depth:depth+1});}
 const limit=Math.max(1,Math.min(100,Math.trunc(size)||100)),maxPage=Math.max(0,Math.ceil(rows.length/limit)-1),selectedIndex=rows.findIndex(({node})=>node.key===selected);
 const safePage=Math.max(0,Math.min(maxPage,Math.trunc(page)||0));return {rows:rows.slice(safePage*limit,(safePage+1)*limit),total:rows.length,page:safePage,maxPage,selectedPage:selectedIndex<0?null:Math.floor(selectedIndex/limit)};
}
export function renderUnifiedFolders(host,nodes,key,mode,choose,treeState={expanded:new Set(),page:0},manageFolder,fileArea=null){
 host.replaceChildren();const node=nodes.get(key);host.hidden=!node||mode==='shelf';if(host.hidden)return false;
 const nav=document.createElement('nav');nav.className='library-explorer-breadcrumb';labelAttr(nav,'aria-label','현재 폴더 경로');const root=button('라이브러리',undefined,()=>choose(''));if(!key)root.setAttribute('aria-current','page');nav.append(root);
 const trail=unifiedFolderTrail(nodes,key);
 for(const part of trail){const sep=document.createElement('span');sep.textContent='›';sep.setAttribute('aria-hidden','true');const b=button(part.localized?part.label:'',undefined,()=>choose(part.key));if(!part.localized){b.textContent=part.label;b.dataset.userContent='';}if(part.key===key)b.setAttribute('aria-current','page');nav.append(sep,b);}host.append(nav);
 if(manageFolder&&node.parts[0]==='ordinary'&&node.parts.length>1){const actions=document.createElement('div');actions.className='standalone-folder-management';for(const [action,label] of [['rename','이름 변경'],['move','이동'],['delete','휴지통으로 이동']]){const b=button(label,undefined,()=>manageFolder(key,action,b));b.dataset.unifiedFolderAction=action;actions.append(b);}host.append(actions);}
 const grid=document.createElement('div');grid.className=mode==='explorer'?'library-explorer-folder-grid':'standalone-unified-folder-tree';const children=node.children;let page=0;const size=100;
 const pagination=document.createElement('nav');pagination.className='standalone-unified-paging';const prev=button('이전','Previous',()=>{page--;draw();}),next=button('다음','Next',()=>{page++;draw();});pagination.append(prev,next);
 const isTree=mode==='files',expanded=treeState.expanded;
 // Move the same bounded results/pager, never clone books or event handlers.
 // If the selected folder is outside the current tree page, keep the files
 // below the tree instead of losing access to the selected folder's contents.
 const branch=isTree&&key&&fileArea?document.createElement('div'):null;
 if(branch){branch.className='standalone-tree-file-branch';branch.dataset.unifiedFileBranch=key;branch.append(fileArea.results,fileArea.paging);}
 if(isTree){for(const k of expanded)if(!nodes.has(k))expanded.delete(k);for(const part of trail.slice(0,-1))expanded.add(part.key);const plan=planUnifiedFolderTree(nodes,expanded,key,treeState.page);page=plan.selectedPage??plan.page;}
 function draw(focusKey){branch?.remove();grid.replaceChildren();const plan=isTree?planUnifiedFolderTree(nodes,expanded,key,page):{rows:children.slice(page*size,(page+1)*size).map(node=>({node,depth:0})),page,maxPage:Math.max(0,Math.ceil(children.length/size)-1)};page=plan.page;if(isTree)treeState.page=page;
 for(const {node:child,depth} of plan.rows){const f={name:child.label,folders:new Map(),folderIndex:{count:child.count}},memo={descendantCounts:new WeakMap([[f,{folders:child.children.length,novels:child.count}]])};let el,open;
 if(!isTree){el=folderTile({},f,[],{},memo);el.querySelector('.library-explorer-folder-action')?.remove();open=el.querySelector('.library-explorer-folder-open');}else{el=explorerFolderButton(f,[],'',Math.min(depth,8),memo);el.removeAttribute('role');el.removeAttribute('aria-level');el.removeAttribute('aria-expanded');el.tabIndex=0;open=el;el.classList.toggle('active',child.key===key);if(child.key===key)el.setAttribute('aria-current','page');else el.removeAttribute('aria-current');}
 scrub(el);open.dataset.unifiedFolderOpen=child.key;open.addEventListener('click',()=>choose(child.key));open.title=child.label;const label=el.querySelector('.library-explorer-nav-label,.library-explorer-folder-copy strong');if(child.localized)labelText(label,child.label);else label.dataset.userContent='';
 if(isTree){const line=document.createElement('div');line.className='standalone-tree-row';if(child.children.length){const toggle=document.createElement('button');toggle.type='button';toggle.className='standalone-tree-toggle';toggle.dataset.unifiedFolderExpand=child.key;toggle.textContent=expanded.has(child.key)?'▾':'▸';toggle.setAttribute('aria-expanded',String(expanded.has(child.key)));toggle.setAttribute('aria-label',child.label+' · '+(expanded.has(child.key)?tr('접기','Collapse'):tr('펼치기','Expand')));toggle.addEventListener('click',()=>{if(expanded.has(child.key))expanded.delete(child.key);else expanded.add(child.key);draw(child.key);});line.append(toggle);}else{const spacer=document.createElement('span');spacer.className='standalone-tree-spacer';spacer.setAttribute('aria-hidden','true');line.append(spacer);}line.append(el);grid.append(line);if(branch&&child.key===key){branch.style.setProperty('--standalone-tree-depth',String(Math.min(depth,8)));grid.append(branch);}}else grid.append(el);
 }if(branch&&!branch.parentElement){branch.style.setProperty('--standalone-tree-depth','0');grid.append(branch);}prev.hidden=page===0;next.hidden=page>=plan.maxPage;pagination.hidden=prev.hidden&&next.hidden;if(focusKey)[...grid.querySelectorAll('[data-unified-folder-expand]')].find(el=>el.dataset.unifiedFolderExpand===focusKey)?.focus({preventScroll:true});}
 host.append(grid,pagination);draw();return children.length>0;
}
