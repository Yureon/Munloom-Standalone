import {createEl} from './utils.mjs';

const updates=new WeakMap();
// Browser-owned file labels follow browser locale. Keep the native selection
// and FileList while rendering the label through the site's language runtime.
export function localizedFileInput(input){
  input.hidden=true;
  input.dataset.localizedFileInput='true';
  const empty=createEl('span',{text:'선택된 파일 없음'});
  const name=createEl('span',{'data-user-content':'',hidden:true});
  const status=createEl('span',{class:'localized-file-name',role:'status','aria-live':'polite'},[empty,name]);
  const button=createEl('button',{type:'button',class:'metadata-btn localized-file-button',text:'파일 선택'});
  button.addEventListener('click',event=>{event.preventDefault();input.click();});
  const update=()=>{const files=Array.from(input.files||[]);empty.hidden=files.length>0;name.hidden=!files.length;name.textContent=files.map(file=>file.name).join(', ');button.disabled=input.disabled;};
  input.addEventListener('change',update);
  updates.set(input,update);
  update();
  return createEl('span',{class:'localized-file-control'},[button,status,input]);
}

export function syncLocalizedFileInput(input){updates.get(input)?.();}
