// Source-qualified navigation reuses the existing row/tile renderers without
// passing any source identity into native destructive or drag/drop handlers.
import {createNovelItem} from './scripts/rebuild/features/library-tree-renderer.mjs';
import {folderTile,explorerFolderButton} from './scripts/rebuild/features/library-explorer-renderer.mjs';
import {button,labelText,labelAttr,tr} from './source-ui.mjs';
import {unifiedFolder,DETAIL_KEYS,unifiedDetailParams} from './unified-filters.mjs';
export const unifiedViewMode=value=>['shelf','files','explorer'].includes(value)?value:'shelf';
export function normalizeUnifiedConditions(item={}){
 const kind=['all','ordinary','linked','opfs','remote-all','remote','remote-index'].includes(item.kind)?item.kind:'all';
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
export function renderUnifiedFileRow(app,row,{source,read,info,favorite,copy,adult=false}){
 const wrapper=document.createElement('div');wrapper.className='standalone-unified-entry library-explorer-novel-entry';wrapper.dataset.unifiedKind=row.kind;wrapper.dataset.unifiedId=row.id;wrapper.setAttribute('role','listitem');
 const model={id:row.readingId||row.id,title:row.title,author:row.author,tags:row.tags,isAdult:adult,extent:row.extent,hasIllustrations:row.hasIllustrations,isComic:row.isComic,sourceExtension:row.sourceExtension,comicExtension:row.comicExtension};
 const line=createNovelItem({state:{...app.state,current:null,bookmarks:[]}},model,{bookmarkCountByNovel:new Map()});scrub(line);
 const open=line.querySelector('.novel-open-btn');open.dataset.unifiedOpen='true';open.addEventListener('click',read);if(row.kind==='remote-index')open.setAttribute('aria-label',row.title+' · '+tr('폴더로 이동','Go to folder'));
 line.querySelectorAll('.library-title-track,.novel-title').forEach(el=>el.dataset.userContent='');
 const menu=line.querySelector('.novel-action-btn');if(info){menu.dataset.unifiedInfo='true';labelAttr(menu,'aria-label','작품 정보');labelAttr(menu,'title','작품 정보');menu.addEventListener('click',info);}else menu.remove();
 const footer=document.createElement('div');footer.className='standalone-unified-footer';const name=document.createElement('small');name.textContent=source;name.dataset.userContent='';footer.append(name);
 if(favorite){const star=button('즐겨찾기',undefined,()=>favorite(star));star.dataset.unifiedFavorite='true';star.setAttribute('aria-pressed',String(!!row.favorite));footer.append(star);}
 if(copy){const b=button('일반 서재에 복사','Copy to local library',()=>copy(b));b.dataset.unifiedCopy='true';footer.append(b);}
 if(row.kind==='remote-index'){const note=document.createElement('small');labelText(note,'폴더로 이동');footer.append(note);}
 wrapper.append(line,footer);return wrapper;
}
export function renderUnifiedFolders(host,nodes,key,mode,choose){
 host.replaceChildren();const node=nodes.get(key);host.hidden=!node||mode==='shelf';if(host.hidden)return false;
 const nav=document.createElement('nav');nav.className='library-explorer-breadcrumb';labelAttr(nav,'aria-label','현재 폴더 경로');const root=button('라이브러리',undefined,()=>choose(''));nav.append(root);
 for(const part of unifiedFolderTrail(nodes,key)){const sep=document.createElement('span');sep.textContent='›';sep.setAttribute('aria-hidden','true');const b=button(part.localized?part.label:'',undefined,()=>choose(part.key));if(!part.localized){b.textContent=part.label;b.dataset.userContent='';}if(part.key===key)b.setAttribute('aria-current','page');nav.append(sep,b);}host.append(nav);
 const grid=document.createElement('div');grid.className=mode==='explorer'?'library-explorer-folder-grid':'standalone-unified-folder-tree';const children=node.children;let page=0;const size=100;
 const pagination=document.createElement('nav');pagination.className='standalone-unified-paging';const prev=button('이전','Previous',()=>{page--;draw();}),next=button('다음','Next',()=>{page++;draw();});pagination.append(prev,next);
 function draw(){grid.replaceChildren();for(const child of children.slice(page*size,(page+1)*size)){const f={name:child.label,folders:new Map(),folderIndex:{count:child.count}},memo={descendantCounts:new WeakMap([[f,{folders:child.children.length,novels:child.count}]])};let el,open;if(mode==='explorer'){el=folderTile({},f,[],{},memo);el.querySelector('.library-explorer-folder-action')?.remove();open=el.querySelector('.library-explorer-folder-open');}else{el=explorerFolderButton(f,[],'',0,memo);el.removeAttribute('role');el.removeAttribute('aria-level');el.removeAttribute('aria-expanded');el.tabIndex=0;open=el;}
 scrub(el);open.dataset.unifiedFolderOpen=child.key;open.addEventListener('click',()=>choose(child.key));open.title=child.label;const label=el.querySelector('.library-explorer-nav-label,.library-explorer-folder-copy strong');if(child.localized)labelText(label,child.label);else label.dataset.userContent='';grid.append(el);}prev.hidden=page===0;next.hidden=(page+1)*size>=children.length;pagination.hidden=prev.hidden&&next.hidden;}
 host.append(grid,pagination);draw();return children.length>0;
}
