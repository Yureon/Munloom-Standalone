// Source-qualified bulk removal. Never send external IDs to the native API.
import {button,labelText,tr} from './source-ui.mjs';
import {tf} from './scripts/rebuild/features/settings/site-language-runtime.mjs';
import {showConfirmDialog} from './scripts/rebuild/features/ui/dialog-prompts.mjs';
import {openLibraryTrash} from './scripts/rebuild/features/library-trash-runtime.mjs';
export const UNIFIED_SELECTION_LIMIT=100;
export const removalPolicy=kind=>kind==='ordinary'?'trash':kind==='opfs'?'copy':kind==='linked'||kind==='remote'?'reference':null;
export const selectionKey=row=>JSON.stringify([row.kind,row.id,row.kind==='remote'?row.remote?.token:null]);
export function removalCounts(rows){const result={trash:0,copy:0,reference:0};for(const row of rows){const policy=removalPolicy(row.kind);if(policy)result[policy]++;}return result;}
export async function removeUnifiedRow(row,{resolve,trash,forget,remove,signal}){
 const policy=removalPolicy(row.kind);if(!policy)throw Error('Unsupported removal');
 signal?.throwIfAborted();const current=await resolve(row);signal?.throwIfAborted();
 if(row.kind==='ordinary'){const result=await trash(row.id);if(result?.success===false)throw Error('Trash operation failed');}
 else if(row.kind==='remote'){if(!forget(row.remote))throw Error('Remote reference changed');}
 else await remove(current);
}
// Each operation is independent. An OPFS cleanup failure can be partially
// committed, so report it as needing verification rather than retrying blindly.
export async function runUnifiedRemoval(rows,{remove,signal,onProgress=()=>{}}){
 const unique=new Map();for(const row of rows){if(!removalPolicy(row.kind))throw Error('Unsupported removal');unique.set(selectionKey(row),row);}
 if(unique.size>UNIFIED_SELECTION_LIMIT)throw Error('Selection limit exceeded');
 const items=[...unique.values()],done=[],failed=[];let processed=0;
 for(const row of items){if(signal?.aborted)break;try{await remove(row,signal);done.push(row);}catch(error){if(error?.name==='AbortError'&&signal?.aborted)break;failed.push(row);}processed++;onProgress(processed,items.length);}
 return {done,failed,pending:items.slice(processed)};
}
export function installUnifiedBulk({app,results,filter,remove,changed,active,allRows}){
 const bar=document.createElement('div');bar.className='standalone-unified-bulk';bar.dataset.unifiedBulk='true';
 const selected=new Map(),cards=new WeakMap();let selecting=false,controller=null;
 const summary=document.createElement('span');summary.setAttribute('role','status');summary.dataset.unifiedSelectionCount='true';
 const outcome=document.createElement('div');outcome.className='standalone-bulk-outcome';outcome.setAttribute('role','status');outcome.hidden=true;
 const toggle=button('선택',undefined,()=>{if(controller)return;selecting=!selecting;selected.clear();outcome.hidden=true;sync();});toggle.dataset.unifiedBulkToggle='true';
 const selectList=button('현재 목록 선택',undefined,()=>{if(!selecting||controller||!active())return;const visible=[...results.querySelectorAll('[data-unified-id]')].map(card=>cards.get(card)?.row).filter(row=>row&&removalPolicy(row.kind));const next=new Map(selected);for(const row of visible)next.set(selectionKey(row),row);if(next.size>UNIFIED_SELECTION_LIMIT){outcome.hidden=false;outcome.textContent=tf('이 작업은 한 번에 최대 {v0}개 선택에서 사용할 수 있습니다. 필터 범위를 좁혀 주세요.',{v0:UNIFIED_SELECTION_LIMIT});return;}for(const row of visible)selected.set(selectionKey(row),row);outcome.hidden=true;sync();});selectList.dataset.unifiedBulkSelectList='true';
 const selectAll=allRows?button('필터 결과 전체 선택',undefined,()=>{if(!selecting||controller||!active())return;const rows=allRows();if(!Array.isArray(rows)||rows.length>UNIFIED_SELECTION_LIMIT){outcome.hidden=false;outcome.textContent=tf('이 작업은 한 번에 최대 {v0}개 선택에서 사용할 수 있습니다. 필터 범위를 좁혀 주세요.',{v0:UNIFIED_SELECTION_LIMIT});return;}selected.clear();for(const row of rows)if(removalPolicy(row.kind))selected.set(selectionKey(row),row);outcome.hidden=true;sync();}):null;if(selectAll)selectAll.dataset.unifiedBulkSelectAll='true';
 const clear=button('전체 해제' ,undefined,()=>{selected.clear();sync();});
 const execute=button('선택 삭제',undefined,()=>void run());execute.dataset.unifiedBulkRemove='true';
 const cancel=button('작업 취소',undefined,()=>{controller?.abort();sync();});
 const trash=button('휴지통 열기',undefined,()=>{if(!controller){reset();void openLibraryTrash(app);}});trash.dataset.unifiedTrash='true';
 for(const b of [toggle,selectList,selectAll,clear,execute,cancel,trash].filter(Boolean))b.className='library-filter-trigger';
 bar.append(toggle,summary,selectList,...(selectAll?[selectAll]:[]),clear,execute,cancel,outcome);
 function syncCard(card){const entry=cards.get(card);if(!entry)return;const {row,check,label,children}=entry;label.hidden=!selecting||!removalPolicy(row.kind);check.checked=selected.has(selectionKey(row));check.disabled=!!controller||!check.checked&&selected.size>=UNIFIED_SELECTION_LIMIT;for(const el of children)el.inert=selecting;card.toggleAttribute('data-unified-selected',selecting&&check.checked);}
 function sync(){bar.hidden=!selecting&&outcome.hidden;toggle.hidden=!selecting;toggle.setAttribute('aria-pressed',String(selecting));toggle.disabled=!!controller;selectList.hidden=clear.hidden=execute.hidden=summary.hidden=!selecting;selectList.disabled=!!controller;if(selectAll){selectAll.hidden=!selecting;selectAll.disabled=!!controller;}clear.disabled=!!controller||!selected.size;execute.disabled=!!controller||!selected.size;cancel.hidden=!controller;cancel.disabled=!!controller?.signal.aborted;trash.disabled=!!controller;summary.textContent=`${selected.size} / ${UNIFIED_SELECTION_LIMIT}`;for(const card of results.querySelectorAll('[data-unified-id]'))syncCard(card);}
 function decorate(card,row){const label=document.createElement('label');label.className='standalone-unified-select';const check=document.createElement('input');check.type='checkbox';check.dataset.unifiedSelect='true';check.setAttribute('aria-label',row.title);const text=document.createElement('span');labelText(text,'선택');label.append(check,text);const children=[...card.children];cards.set(card,{row,check,label,children});card.prepend(label);check.addEventListener('change',()=>{if(!selecting||controller||!active()||!card.isConnected||!removalPolicy(row.kind)){syncCard(card);return;}const key=selectionKey(row);if(!check.checked)selected.delete(key);else if(selected.size<UNIFIED_SELECTION_LIMIT)selected.set(key,row);sync();});syncCard(card);return card;}
 function reset(){if(controller)return false;selecting=false;selected.clear();sync();return true;}
 async function run(){if(controller||!selecting||!selected.size||!active())return;const rows=[...selected.values()],counts=removalCounts(rows),job=new AbortController();controller=job;filter.disabled=true;sync();let result;
 try{const message=[counts.trash?`${tr('휴지통으로 이동','Move to trash')}: ${counts.trash}`:'',counts.copy?`${tr('보관본 삭제','Delete stored copy')} (${tr('영구 삭제','Permanently delete')}): ${counts.copy}`:'',counts.reference?`${tr('연결 기록 제거','Forget connection')}: ${counts.reference}`:''].filter(Boolean).join('\n')+'\n\n'+tr('이 항목을 제거합니까? 연결 원본은 삭제되지 않습니다.','Remove this entry? External originals will not be deleted.')+'\n\n'+rows.slice(0,4).map(row=>'• '+String(row.title).slice(0,160)).join('\n')+(rows.length>4?'\n…':'');
  if(!await showConfirmDialog({title:'일괄 삭제',message,confirmLabel:'선택 삭제',danger:true,returnFocus:execute,signal:job.signal})||!active())return;
  outcome.hidden=false;labelText(outcome,'처리 중…');result=await runUnifiedRemoval(rows,{remove,signal:job.signal,onProgress:(done,total)=>{outcome.textContent=`${done} / ${total}`;}});
  outcome.textContent=`${tr('완료','Completed')}: ${result.done.length} · ${tr('결과 확인 필요','Results need verification')}: ${result.failed.length} · ${tr('미처리','Pending')}: ${result.pending.length}`;
  if(result.failed.length){const list=document.createElement('ul');for(const row of result.failed){const li=document.createElement('li');li.dataset.userContent='';li.textContent=row.title;list.append(li);}outcome.append(list);}
 }catch{outcome.hidden=false;labelText(outcome,'결과 확인 필요');}finally{controller=null;filter.disabled=false;reset();changed();}}
 window.addEventListener('pagehide',()=>controller?.abort());sync();return {bar,decorate,reset,toggle(){if(active())toggle.click();},openTrash(){trash.click();},get selecting(){return selecting;},get busy(){return !!controller;}};
}
