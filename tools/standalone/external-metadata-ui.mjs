import {button,labelText,labelOption,managementDialog,managementHeader} from './source-ui.mjs';
import {getExternalMetadata,saveExternalMetadata,externalMetadataKey} from './external-metadata.mjs';
// Existing common label keys have complete translations. Use the same form
// conventions as the ordinary book info editor, without importing the file.
export async function showExternalBookInfo(row,{resolve,changed}={}){
 const key=externalMetadataKey(row);if(!key||document.querySelector('.standalone-external-info[open]'))return;
 await resolve();const original=await getExternalMetadata(key);await resolve();
 if(document.querySelector('.standalone-external-info[open]'))return;
 const previous=document.activeElement,dialog=document.createElement('dialog');dialog.className='standalone-folder-dialog standalone-external-info';dialog.setAttribute('aria-labelledby','external-info-title');
 const title=document.createElement('h2');managementDialog(dialog,title,'external-info-title');labelText(title,'작품 정보');const originalName=document.createElement('p');originalName.dataset.userContent='';originalName.textContent=row.originalTitle||row.title;
 const device=document.createElement('p');labelText(device,'이 브라우저 전용');const form=document.createElement('form');form.className='local-metadata-editor';
 const field=(label,input)=>{const wrapper=document.createElement('label'),caption=document.createElement('span');labelText(caption,label);wrapper.append(caption,input);form.append(wrapper);return input;};
 const input=(label,value,max)=>{const el=document.createElement('input');el.type='text';el.maxLength=max;el.value=value;return field(label,el);};
 const name=input('제목',original?.title||'',512);name.placeholder=row.originalTitle||row.title;name.dataset.userContent='';name.name='title';
 const author=input('작가',original?.author||'',512),tags=input('태그 (쉼표로 구분)',original?.tags?.join(', ')||'',8256);
 author.name='author';tags.name='tags';const rating=document.createElement('select');rating.name='rating';for(const [value,label] of [['unknown','미분류'],['general','일반'],['adult','성인']])rating.append(labelOption(value,label));rating.value=original?.rating||'unknown';field('로컬 작품 분류',rating);
 const file=document.createElement('input');file.type='file';file.name='cover';file.accept='image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp';field('표지 바꾸기 (이미지 5 MiB 이하)',file);
 const remove=document.createElement('input');remove.type='checkbox';remove.name='removeCover';const removeLabel=document.createElement('label');const removeText=document.createElement('span');labelText(removeText,'표지 삭제');removeLabel.append(remove,removeText);removeLabel.hidden=!original?.hasCover;form.append(removeLabel);file.addEventListener('change',()=>{if(file.files.length)remove.checked=false;});
 const status=document.createElement('p');status.setAttribute('role','status');const actions=document.createElement('div');actions.className='local-metadata-actions';let busy=false;
 const cancel=button('취소',undefined,()=>dialog.close());const save=button('저장',undefined,()=>{});save.type='submit';save.className='primary';
 const reset=button('초기화',undefined,()=>{name.value='';author.value='';tags.value='';rating.value='unknown';file.value='';remove.checked=!!original?.hasCover;});
 actions.append(reset,cancel,save);form.append(status,actions);dialog.append(managementHeader(title),originalName,device,form);document.body.append(dialog);
 dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});dialog.addEventListener('close',()=>{dialog.remove();if(previous?.isConnected)previous.focus({preventScroll:true});},{once:true});
 form.addEventListener('submit',async e=>{e.preventDefault();if(busy)return;busy=true;for(const el of [save,cancel,reset])el.disabled=true;labelText(status,'저장 중…');try{
  await resolve();await saveExternalMetadata(key,{title:name.value,author:author.value,tags:tags.value.split(/[,\n]/).map(v=>v.trim()).filter(Boolean),rating:rating.value},{expectedRevision:original?.revision??null,cover:remove.checked?undefined:file.files?.[0],removeCover:remove.checked});
  dialog.close();changed?.();
 }catch(error){labelText(status,'저장 실패');status.append(document.createTextNode(` · ${error.message||error}`));}finally{busy=false;for(const el of [save,cancel,reset])el.disabled=false;}});
 dialog.showModal();
}
