import {createEl} from '../../core/utils.mjs';
import {createFileResultList} from '../ui/file-result-list.mjs';

// Outcomes retain strings only. A retry asks for a fresh file through a user gesture.
export function createFontUploadResults(button,{isActive=()=>true,captureRetryGuard=()=>()=>true,onRetry=null}={}){
 let rows=[],host=null,view=null,input=null,target=null,busy=false,generation=0;
 function ensure(){
  if(host||!button)return;
  view=createFileResultList({label:'업로드',onRetry:onRetry?entry=>{if(busy||!isActive())return;target={entry,current:captureRetryGuard()};input.click();}:null});
  input=createEl('input',{type:'file',accept:'.ttf,.otf,.woff,.woff2',hidden:true,'aria-label':'공유 글꼴 파일 선택'});
  host=createEl('div',{class:'font-upload-results',hidden:true},[view.element,input]);button.after(host);view.setEntries(rows);view.setBusy(busy);
  input.oncancel=()=>{target=null;};
  input.onchange=async()=>{
   const file=input.files?.[0],selection=target,entry=selection?.entry,token=generation;target=null;input.value='';
   if(!file||!entry||busy||!rows.includes(entry)||!selection.current()||!isActive())return;
   try{await onRetry(file,entry);}catch(error){if(token===generation&&selection.current()&&rows.includes(entry)&&isActive())update(entry,file.name,{state:'failed',error:error.message||String(error),family:entry.family});}
  };
 }
 function update(entry,name,result={}){
  if(!rows.includes(entry))return;
  Object.assign(entry,{name:String(name),state:result.state||'failed',error:String(result.error||''),family:String(result.family||entry.family||'')});view.update(entry);
 }
 return {cancelSelection(){generation++;target=null;if(input)input.value='';},reset(){generation++;target=null;rows=[];if(view)view.setEntries(rows);if(host)host.hidden=true;},add(name,state,error='',family=''){
  ensure();if(!view)return null;
  const entry={name:String(name),state,error:String(error),family:String(family)};view.append(entry);if(host.hidden)host.hidden=false;return entry;
 },update,setBusy(value){busy=!!value;view?.setBusy(busy);}};
}
