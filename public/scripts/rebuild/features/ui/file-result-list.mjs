import {createEl} from '../../core/utils.mjs';
import {setSiteLanguageText} from '../settings/site-language-runtime.mjs';
const PAGE_SIZE=50;
const labels={added:'완료',duplicate:'중복본',failed:'실패',pending:'대기',canceled:'취소'};

// Only the current page owns DOM nodes. Updating one outcome preserves every other row.
export function createFileResultList({label='파일 가져오기',onRetry=null}={}){
 const list=createEl('ol',{class:'local-import-results','aria-label':label});
 const previous=createEl('button',{class:'file-results-previous',type:'button',text:'이전'});
 const next=createEl('button',{class:'file-results-next',type:'button',text:'다음'});
 const range=createEl('span',{class:'file-results-range'});
 const navigation=createEl('div',{class:'file-result-pagination','aria-label':label},[previous,range,next]);
 const element=createEl('div',{class:'file-result-list',hidden:true},[list,navigation]);
 let entries=[],start=0,busy=false;const nodes=new Map();
 function patch(entry,node){
  if(node.name.textContent!==entry.name)node.name.textContent=entry.name;
  if(node.row.dataset.status!==entry.state){node.row.dataset.status=entry.state;setSiteLanguageText(node.state,labels[entry.state]||'대기');}
  const error=String(entry.error||'');if(node.error.textContent!==error)node.error.textContent=error;if(node.error.hidden!==!error)node.error.hidden=!error;
  if(node.retry){const hidden=entry.state!=='failed';if(hidden&&document.activeElement===node.retry)node.row.focus({preventScroll:true});if(node.retry.hidden!==hidden)node.retry.hidden=hidden;if(node.retry.disabled!==busy)node.retry.disabled=busy;}
 }
 function addNode(entry){
  const name=createEl('span',{class:'local-import-result-name',text:entry.name,translate:'no','data-user-content':''});
  const state=createEl('span',{class:'local-import-result-state'}),error=createEl('p',{class:'local-import-result-error',hidden:true});
  const row=createEl('li',{class:'local-import-result',tabindex:'-1'},[name,state,error]);
  const retry=onRetry?createEl('button',{class:'file-result-retry',type:'button',text:'다시 시도',hidden:true}):null;
  if(retry){row.append(retry);retry.onclick=()=>{if(!busy&&entry.state==='failed')onRetry(entry);};}
  const node={row,name,state,error,retry};nodes.set(entry,node);patch(entry,node);list.append(row);
 }
 function controls(){
  if(element.hidden!==!entries.length)element.hidden=!entries.length;if(navigation.hidden!==(entries.length<=PAGE_SIZE))navigation.hidden=entries.length<=PAGE_SIZE;
  if(previous.disabled!==(start===0))previous.disabled=start===0;if(next.disabled!==(start+PAGE_SIZE>=entries.length))next.disabled=start+PAGE_SIZE>=entries.length;
  const text=entries.length?`${start+1}–${Math.min(start+PAGE_SIZE,entries.length)} / ${entries.length}`:'';
  if(range.textContent!==text)range.textContent=text;
 }
 function drawPage(){nodes.clear();list.replaceChildren();for(let i=start;i<Math.min(start+PAGE_SIZE,entries.length);i++)addNode(entries[i]);list.scrollTop=0;controls();}
 function move(delta,source){start=Math.max(0,Math.min(Math.max(0,Math.ceil(entries.length/PAGE_SIZE)-1)*PAGE_SIZE,start+delta*PAGE_SIZE));drawPage();if(source.disabled)(delta>0?previous:next).focus({preventScroll:true});}
 previous.onclick=()=>move(-1,previous);next.onclick=()=>move(1,next);
 return {element,list,setEntries(items){entries=items;start=0;drawPage();},append(entry){entries.push(entry);if(entries.length>start&&entries.length<=start+PAGE_SIZE)addNode(entry);controls();},update(entry){const node=nodes.get(entry);if(node)patch(entry,node);},setBusy(value){if(busy===!!value)return;busy=!!value;for(const [entry,node]of nodes)patch(entry,node);},clear(){entries=[];start=0;nodes.clear();list.replaceChildren();controls();}};
}
