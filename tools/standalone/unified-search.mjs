import {filterLocalCatalog} from './scripts/rebuild/local/catalog.mjs';
import {createProfileStore} from './remote-profiles.mjs';
import {createRemoteIndexStore,REMOTE_INDEX_CHANGE} from './remote-index.mjs';
import {readLocalSearchHeaders,getLocalBookRecord,subscribeLocalLibraryChanges,loadLocalStates,readRecentBookRecords} from './scripts/rebuild/local/library-store.mjs';
import {listSources,getSource} from './source-store.mjs';
import {button,tr,openSaved,copySavedToLibrary,labelText,labelAttr,labelOption} from './source-ui.mjs';
import {buildReaderPageUrl} from './scripts/rebuild/features/library-navigation-actions.mjs';
import {createShelfSnapshot} from './shelf-tools.mjs';
const normalize=value=>String(value??'').normalize('NFKC').toLocaleLowerCase();
const PAGE=100;
// Reuse a single collator instead of constructing one for each comparison.
const titleOrder=new Intl.Collator(undefined,{numeric:true});
export function buildUnifiedIndex(books,sources,remote={profiles:[],recent:[],indexes:[]}){
 const profiles=new Map(remote.profiles.map(p=>[p.id,p])),rows=[];
 const add=(row,hay)=>rows.push({...row,searchText:normalize(hay.join(' '))});
 for(const b of books)if(!b.localDeletedAt&&!b.localHiddenAt)add({kind:'ordinary',id:b.id,title:b.title||b.fileName||b.id},[b.title,b.fileName,b.path,b.author,b.folderPath,b.localRelativePath]);
 for(const s of sources)if(s.kind==='linked'||s.kind==='opfs')add({kind:s.kind,id:s.token,title:s.name},[s.name]);
 for(const r of remote.recent)if(profiles.has(r.profileId)){const label=profiles.get(r.profileId).label;add({kind:'remote',id:JSON.stringify([r.profileId,r.key,r.mode]),title:r.name,source:label,remote:r},[r.name,label,r.key]);}
 for(const index of remote.indexes||[]){const p=profiles.get(index.profileId);if(!p)continue;for(const r of index.rows)add({kind:'remote-index',id:JSON.stringify([p.id,r.trail,r.key]),title:r.name,source:p.label,hit:{profileId:p.id,identity:index.identity,key:r.key,trail:r.trail,name:r.name},indexAt:index.at,partial:index.truncated},[r.name,p.label,r.path,r.key]);}
 return rows.sort((a,b)=>titleOrder.compare(a.title,b.title)||String(a.id).localeCompare(String(b.id)));
}
// Keep only the latest query per immutable index. Integer offsets use at most
// four bytes per indexed row, and the WeakMap cannot keep a closed index alive.
const queryMatches=new WeakMap();
export function searchUnifiedIndex(index,query,{limit=PAGE,offset=0,kind='all',browse=false}={}){
 const terms=normalize(query).trim().split(/\s+/).filter(Boolean);if(!terms.length&&!browse){queryMatches.delete(index);return {total:0,rows:[],offset:0};}
 limit=Math.min(PAGE,Math.max(1,Number.isSafeInteger(limit)?limit:PAGE));
 const key=JSON.stringify([kind,terms,browse]);let hit=queryMatches.get(index);
 if(hit?.key!==key){
  const matches=new Uint32Array(index.length);let total=0;
  for(let i=0;i<index.length;i++){const row=index[i];if((kind==='all'||kind===row.kind)&&terms.every(term=>row.searchText.includes(term)))matches[total++]=i;}
  hit={key,matches,total};queryMatches.set(index,hit);
 }
 const {matches,total}=hit;
 const start=Math.min(Math.max(0,Math.floor((total-1)/limit)*limit),Math.max(0,Math.floor((Number.isSafeInteger(offset)?offset:0)/limit)*limit));
 const rows=[];for(let i=start;i<Math.min(total,start+limit);i++)rows.push(index[matches[i]]);
 return {total,offset:start,rows};
}
export function findUnified(books,sources,query,{limit=PAGE,offset=0,remote={profiles:[],recent:[]},kind='all'}={}){
 return searchUnifiedIndex(buildUnifiedIndex(books,sources,remote),query,{limit,offset,kind});
}
const remoteSnapshot=()=>{try{return createProfileStore().load();}catch{return {profiles:[],recent:[]};}};
export function recentRemoteRows(remote,limit=10){
 const profiles=new Map(remote.profiles.map(p=>[p.id,p]));
 return remote.recent.filter(r=>profiles.has(r.profileId)).slice().sort((a,b)=>b.at-a.at).slice(0,limit).map(r=>({recent:r,label:profiles.get(r.profileId).label}));
}
function sourceLabel(row){return row.source||({ordinary:tr('일반 서재','Local library'),linked:tr('연결 파일','Linked file'),opfs:'OPFS',remote:tr('원격 서재','Remote library')}[row.kind]||row.kind);}
// A read-only projection: history never grants access to a removed source.
// Ordinary open history is capped by the common reader; direct IDs are taken
// only from the registered catalog and remote revision records.
export function recentReadingEvidence({progress=[],recents=[],shelfRecent={}}={}){
 const stamps=new Map(),positions=new Map();
 const record=(id,at,position=false)=>{if(typeof id!=='string'||!Number.isFinite(at)||at<=0)return;stamps.set(id,Math.max(stamps.get(id)||0,at));if(position)positions.set(id,Math.max(positions.get(id)||0,at));};
 for(const [id,at] of Object.entries(shelfRecent||{}))record(id,at);
 for(const items of recents)if(Array.isArray(items))for(const r of items)record(r?.novelId,r?.ts);
 for(const state of progress){for(const [id,r] of Object.entries(state?.byNovel||{}))if(r?.novelId===id)record(id,r.ts,true);const last=state?.lastRead;record(last?.novelId,last?.ts,true);}
 return {stamps,positions};
}
export const RECENT_BOOK_LOOKUP_LIMIT=200;
export function recentCandidateIds(history){
 const {stamps}=recentReadingEvidence(history);
 return [...stamps].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,RECENT_BOOK_LOOKUP_LIMIT).map(([id])=>id);
}
export function buildRecentReadingRows(books,sources,remote,history={},limit=20){
 const {stamps,positions}=recentReadingEvidence(history);
 const rows=new Map();
 const add=(id,row,at=0)=>{const ts=Math.max(stamps.get(id)||0,at);if(!ts)return;const entry={...row,readingId:id,at:ts,hasPosition:positions.has(id)};const old=rows.get(id);if(!old||entry.at>old.at)rows.set(id,entry);};
 for(const b of books)if(!b.localDeletedAt&&!b.localHiddenAt)add(b.id,{kind:'ordinary',id:b.id,title:b.title||b.fileName||b.id});
 for(const s of sources)if((s.kind==='linked'||s.kind==='opfs')&&/^[a-f0-9]{64}$/.test(s.token))add('local-'+s.token,{kind:s.kind,id:s.token,title:s.name});
 const profiles=new Map(remote.profiles.map(p=>[p.id,p]));
 // Multiple connection profiles can reference the same revision. Keep the
 // newest route, not duplicate entries for the same reading identity.
 for(const r of [...remote.recent].sort((a,b)=>b.at-a.at))if(profiles.has(r.profileId)&&/^[a-f0-9]{64}$/.test(r.token))add('local-'+r.token,{kind:'remote',id:JSON.stringify([r.profileId,r.key,r.mode]),title:r.name,source:profiles.get(r.profileId).label,remote:r},r.at);
 return [...rows.values()].sort((a,b)=>b.at-a.at||a.readingId.localeCompare(b.readingId)).slice(0,Math.max(1,Math.min(50,Number.isSafeInteger(limit)?limit:20)));
}
async function openRow(app,row){
 if(row.kind==='remote-index'){await app.standaloneLocateIndexedRemote(row.hit);return;}
 if(row.kind==='remote'){
  const current=remoteSnapshot().recent.find(r=>r.profileId===row.remote.profileId&&r.key===row.remote.key&&r.mode===row.remote.mode&&r.token===row.remote.token);
  if(!current)throw Error(tr('최근 원격 작품이 변경되었거나 제거되었습니다.','Recent remote book changed or was removed.'));
  app.standaloneReopenRemote(current);return;
 }
 if(row.kind==='ordinary'){const current=await getLocalBookRecord(row.id);if(!current||current.localDeletedAt||current.localHiddenAt)throw Error(tr('작품이 제거되었거나 숨겨졌습니다.','Book was removed or hidden.'));location.assign(buildReaderPageUrl(row.id,'',{local:true}));return;}
 const current=await getSource(row.id);if(!current||current.kind!==row.kind)throw Error(tr('연결이 변경되었거나 제거되었습니다.','Source changed or removed.'));await openSaved(current);
}
export function installRecentRemote(panel,app){
 const section=document.createElement('details');section.className='standalone-recent-group';section.dataset.standaloneRecent='true';
 const summary=document.createElement('summary');labelText(summary,'최근 독서 및 이어 읽기','Recent reading & resume');
 const note=document.createElement('p');labelText(note,'등록 작품의 독서 기록과 최근 원격 실행 기록을 표시합니다. 원격 작품은 다시 인증해야 합니다.','Reading history for registered books and recent remote opens. Remote books require reconnecting.');
 const status=document.createElement('p');status.setAttribute('role','status');const list=document.createElement('div');list.className='standalone-recent-list';
 let epoch=0,timer,unsubscribe;
 async function render(){const mine=++epoch;clearTimeout(timer);if(!section.open){list.replaceChildren();status.textContent='';return;}labelText(status,'최근 독서 불러오는 중…','Loading recent reading…');
  try{const [sources,states]=await Promise.all([listSources(),loadLocalStates(['reader-state','local-shelf.v2'])]);if(mine!==epoch||!section.open)return;
   const [saved,shelf]=states;const history={progress:[saved?.shared?.progress,app.state?.progress],recents:[saved?.shared?.recents,app.state?.recents],shelfRecent:shelf?.recent};
   const books=await readRecentBookRecords(recentCandidateIds(history));if(mine!==epoch||!section.open)return;
   const rows=buildRecentReadingRows(books,sources,remoteSnapshot(),history);
   list.replaceChildren();status.textContent=rows.length?'':tr('최근 독서 기록 없음','No recent reading');
   for(const row of rows){const line=document.createElement('div');line.className='standalone-source-row';line.dataset.recentKind=row.kind;line.dataset.recentId=row.readingId;const name=document.createElement('span');name.textContent=`${row.title} · ${sourceLabel(row)}`;name.setAttribute('data-user-content','');const detail=document.createElement('small');if(row.hasPosition)labelText(detail,'저장된 위치 있음','Saved position available');else labelText(detail,'최근 열기 기록','Recently opened');
    const read=button(row.kind==='remote'?'다시 연결하여 읽기':'이어 읽기',row.kind==='remote'?'Reconnect and read':'Resume reading',()=>{read.disabled=true;void openRow(app,row).catch(e=>{status.textContent=String(e.message||e);}).finally(()=>{read.disabled=false;});});line.append(name,detail,read);list.append(line);}
  }catch(e){if(mine===epoch&&section.open){list.replaceChildren();status.textContent=String(e.message||e);}}
 }
 function changed(){epoch++;clearTimeout(timer);if(section.open)timer=setTimeout(()=>void render(),150);}
 section.addEventListener('toggle',()=>{if(section.open){unsubscribe??=subscribeLocalLibraryChanges(changed);void render();}else{unsubscribe?.();unsubscribe=undefined;void render();}});
 for(const event of ['munloom-source-change','munloom-profile-change','storage','focus','pageshow'])window.addEventListener(event,changed);
 window.addEventListener('pagehide',event=>{epoch++;clearTimeout(timer);if(!event.persisted){unsubscribe?.();unsubscribe=undefined;}});
 section.append(summary,note,button('최근 목록 새로고침','Refresh recent reading',()=>void render()),status,list);panel.append(section);
}
export function installUnifiedSearch(panel,app){
 const section=document.createElement('details');section.className='standalone-source-panel';section.dataset.standaloneUnified='true';const summary=document.createElement('summary');labelText(summary,'전체 서재 검색','Search all libraries');
 const input=document.createElement('input');input.type='search';labelAttr(input,'placeholder','전체 서재 검색','Search all libraries');labelAttr(input,'aria-label','전체 서재 검색','Search all libraries');
 const filter=document.createElement('select');labelAttr(filter,'aria-label','검색 대상','Search source');filter.dataset.unifiedFilter='true';for(const [value,ko,en] of [['all','전체','All'],['ordinary','일반 서재','Local library'],['linked','연결 파일','Linked files'],['opfs','OPFS','OPFS'],['remote','최근 원격 작품','Recent remote books'],['remote-index','저장된 원격 인덱스','Saved remote indexes']])filter.append(labelOption(value,ko,en));
 const status=document.createElement('p');status.setAttribute('role','status');const results=document.createElement('div');let epoch=0,timer,offset=0,unsubscribe;
 const snapshot=createShelfSnapshot(async signal=>{const remote=remoteSnapshot();let indexError=false;const preference=await app.api.preference();signal.throwIfAborted();const filterBatch=rows=>filterLocalCatalog(rows,new URLSearchParams(),app.state,{...preference,skipSort:true});const [books,sources,indexes]=await Promise.all([readLocalSearchHeaders({signal,filterBatch}),listSources(),createRemoteIndexStore().listForProfiles(remote.profiles,{signal}).catch(e=>{signal.throwIfAborted();indexError=true;return [];})]);signal.throwIfAborted();return {index:buildUnifiedIndex(books,sources,{...remote,indexes}),indexError};});
 async function refresh(){const mine=++epoch,query=input.value.trim(),kind=filter.value;results.replaceChildren();if(!section.open){status.textContent='';return;}try{labelText(status,'검색 중…','Searching…');const {index,indexError}=await snapshot.get();if(mine!==epoch||!section.open)return;const found=searchUnifiedIndex(index,query,{offset,kind,browse:true});offset=found.offset;status.textContent=(found.total?`${found.total} · ${offset+1}–${offset+found.rows.length}`:'0')+(indexError&&(kind==='all'||kind==='remote-index')?' · '+tr('원격 인덱스를 불러올 수 없습니다.','Remote indexes could not be loaded.'):'');for(const row of found.rows){const line=document.createElement('div');line.className='standalone-source-row standalone-unified-row';const title=document.createElement('span');title.textContent=row.title;title.setAttribute('data-user-content','');const source=document.createElement('small');source.className='standalone-unified-kind';if(row.source){source.setAttribute('data-user-content','');source.textContent=row.source;}else if(row.kind==='ordinary')labelText(source,'일반 서재','Local library');else if(row.kind==='linked')labelText(source,'연결 파일','Linked files');else if(row.kind==='remote')labelText(source,'원격 서재','Remote library');else source.textContent=sourceLabel(row);line.append(title,source);if(row.kind==='remote-index'){const detail=document.createElement('small');detail.textContent=tr('저장된 검색 인덱스','Saved search index')+' · '+new Date(row.indexAt).toLocaleString()+(row.partial?' · '+tr('탐색 한도 도달 · 일부 결과','Limit reached · partial results'):'');line.append(detail,button('폴더로 이동','Go to folder',()=>void openRow(app,row).catch(e=>{status.textContent=e.message;snapshot.invalidate();})));}else{line.append(button('읽기','Read',()=>void openRow(app,row).catch(e=>{status.textContent=e.message;snapshot.invalidate();})));if(row.kind==='linked'||row.kind==='opfs'){const copy=button('일반 서재에 복사','Copy to local library',async()=>{copy.disabled=true;try{const current=await getSource(row.id);if(!current||current.kind!==row.kind)throw Error(tr('연결이 변경되었거나 제거되었습니다.','Source changed or removed.'));await copySavedToLibrary(app,current);}catch(e){status.textContent=String(e.message||e);}finally{copy.disabled=false;}});copy.dataset.unifiedCopy='true';line.append(copy);}}line.dataset.unifiedKind=row.kind;results.append(line);}if(offset>0)results.append(button('이전','Previous',()=>{offset-=PAGE;void refresh();}));if(offset+PAGE<found.total)results.append(button('다음','Next',()=>{offset+=PAGE;void refresh();}));}catch(e){if(mine===epoch)status.textContent=e.message;}}
 function changed(){epoch++;snapshot.invalidate();clearTimeout(timer);offset=0;if(section.open)timer=setTimeout(()=>void refresh(),150);}
 app.standaloneSetUnifiedQuery=value=>{input.value=String(value||'');offset=0;epoch++;clearTimeout(timer);if(section.open)void refresh();};
 input.addEventListener('input',()=>{epoch++;clearTimeout(timer);offset=0;timer=setTimeout(()=>void refresh(),150);});filter.addEventListener('change',()=>{offset=0;clearTimeout(timer);void refresh();});
 section.addEventListener('toggle',()=>{if(section.open){unsubscribe??=subscribeLocalLibraryChanges(changed);void refresh();}else{unsubscribe?.();unsubscribe=undefined;changed();results.replaceChildren();status.textContent='';}});
 window.addEventListener(REMOTE_INDEX_CHANGE,changed);window.addEventListener('munloom-source-change',changed);window.addEventListener('munloom-profile-change',changed);window.addEventListener('storage',changed);window.addEventListener('focus',changed);
 window.addEventListener('pagehide',event=>{if(!event.persisted){unsubscribe?.();unsubscribe=undefined;snapshot.invalidate();clearTimeout(timer);}});
 const note=document.createElement('p');labelText(note,'등록 작품과 최근 원격 작품을 검색합니다. 원격 폴더 전체는 검색하지 않습니다.','Search registered books and recent remote books, not all remote folders.');const indexNote=document.createElement('p');labelText(indexNote,'저장된 원격 인덱스도 검색합니다. 작품을 열려면 연결 및 경로 확인이 필요합니다.','Saved remote indexes are also searched. Opening a book requires reconnecting and checking its path.');section.append(summary,note,indexNote,input,filter,button('검색 목록 새로고침','Refresh search list',changed),status,results);panel.append(section);
}
