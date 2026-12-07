// Use the same renderer as the ordinary shelf, but never enroll external IDs
// in the ordinary catalog, delegated menu, selection or mutation paths.
import {createShelfCard} from './scripts/rebuild/features/library-shelf-render-runtime.mjs';
import {labelText,tr} from './source-ui.mjs';
import {originName,storageLabel} from './shelf-origin.mjs';
import {externalMetadataKey} from './external-metadata.mjs';
export function renderUnifiedCard(row,{source,read,favorite,menu:openMenu,adult=false,progress=0}){
 const wrapper=document.createElement('div');wrapper.className='standalone-unified-entry';wrapper.dataset.unifiedKind=row.kind;wrapper.dataset.unifiedId=row.id;wrapper.setAttribute('role','listitem');
 const id=row.readingId||row.id,coverId=row.hasExternalCover?externalMetadataKey(row):row.id,coverKey=row.hasExternalCover?`${coverId}@${row.externalCoverKey}`:row.coverKey;
 const model={id,title:row.title,author:row.author,tags:row.tags,categoryPath:source,extent:row.extent,hasIllustrations:row.hasIllustrations,isComic:row.isComic,comicExtension:row.comicExtension,sourceExtension:row.sourceExtension,hasLocalCover:!!(row.hasLocalCover||row.hasExternalCover),localCoverKey:coverKey||''};
 const card=createShelfCard({state:{},api:{watchShelfCovers:true}},model,{projection:{active:false,percent:progress,favorite:!!row.favorite,adult,category:source,coverId}});
 // Remove native mutation/selection identifiers even if a future parent
 // installs delegated handlers. Only the supplied validated actions run.
 for(const el of [card,...card.querySelectorAll('[data-novel-id],[data-library-shelf-action],[data-type]')])for(const attr of ['data-novel-id','data-library-shelf-action','data-library-shelf-card','data-bulk-selected','data-bulk-selection-title','data-type'])el.removeAttribute(attr);
 card.removeAttribute('role');card.querySelector('.library-shelf-bulk-check')?.remove();
 const open=card.querySelector('.library-shelf-open-btn');open.dataset.unifiedOpen='true';open.setAttribute('aria-label',`${row.title} · ${row.kind==='remote-index'?tr('폴더로 이동','Go to folder'):tr('읽기','Read')}`);open.addEventListener('click',read);
 card.querySelectorAll('.library-shelf-card-title,.library-shelf-card-tag,.library-shelf-cover-letter').forEach(el=>el.setAttribute('data-user-content',''));
 const progressLabel=card.querySelector('.library-shelf-card-progress-label');if(row.kind==='remote-index')labelText(progressLabel,'폴더로 이동','Go to folder');else if(row.hasPosition&&!progress)labelText(progressLabel,'저장된 위치 있음','Saved position available');else if(row.at&&!progress)labelText(progressLabel,'최근 열기 기록','Recently opened');
 const star=card.querySelector('.library-shelf-favorite-btn');if(favorite){star.dataset.unifiedFavorite='true';star.addEventListener('click',()=>favorite(star));}else star.remove();
 const menu=card.querySelector('.library-shelf-menu-btn');if(openMenu){menu.dataset.unifiedMenu='true';menu.setAttribute('aria-haspopup','dialog');menu.addEventListener('click',()=>openMenu(menu));}else menu.remove();
 const footer=document.createElement('div');footer.className='standalone-unified-footer';const storage=document.createElement('small');storage.dataset.storageKind=row.kind;labelText(storage,storageLabel(row));footer.append(storage);if(row.hasStoredCopy){const copy=document.createElement('small');copy.dataset.unifiedStoredCopy='true';labelText(copy,'기기 저장본 있음');footer.append(copy);}
 if(row.origins?.length){for(const key of row.origins){const badge=document.createElement('small');badge.className='standalone-origin-tag';badge.dataset.origin=key;labelText(badge,originName(key),originName(key,true));footer.append(badge);}}
 if(row.externalMetadata){const rating=document.createElement('small');rating.dataset.externalRating='true';labelText(rating,({unknown:'미분류',general:'일반',adult:'성인'})[row.externalMetadata.rating]||'미분류');footer.append(rating);}
 if(row.at){const recent=document.createElement('small');recent.dataset.unifiedRecent='true';recent.textContent=new Date(row.at).toLocaleString();footer.append(recent);}
 if(row.kind==='remote-index'){const detail=document.createElement('small');detail.textContent=tr('저장된 검색 인덱스','Saved search index')+' · '+new Date(row.indexAt).toLocaleString()+(row.partial?' · '+tr('탐색 한도 도달 · 일부 결과','Limit reached · partial results'):'');footer.append(detail);}
 wrapper.append(card);if(footer.childNodes.length)wrapper.append(footer);return wrapper;
}
