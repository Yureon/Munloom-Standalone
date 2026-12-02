import {getLocalCover,getLocalBook,updateLocalBookMetadata} from './library-store.mjs';
// A cover is fetched only when its card approaches the viewport. Each render
// owns its object URLs and releases them when those cards are replaced.
export function localCoverRenderer({readCover=getLocalCover}={}){
 let observer=null,generation=0,queue=[],active=0;
 const urls=new Map(),resources=new Map(),reads=new Map(),visible=new Set(),queued=new Set(),tracked=new Set();
 const keyFor=image=>image.dataset.localCoverKey?JSON.stringify(['shared',image.dataset.localCoverKey]):JSON.stringify(['book',image.dataset.localCoverId]);
 function release(image){
  const entry=urls.get(image);urls.delete(image);
  if(entry){image.removeEventListener('error',entry.onError);entry.resource.refs.delete(image);if(!entry.resource.refs.size){resources.delete(entry.key);URL.revokeObjectURL(entry.resource.url);}}
  image.hidden=true;image.removeAttribute('src');image.parentElement?.classList.remove('has-local-cover');
 }
 function clear(){generation++;observer?.disconnect();observer=null;queue=[];visible.clear();queued.clear();tracked.clear();reads.clear();for(const image of urls.keys())release(image);}
 function getBlob(image,key){
  if(reads.has(key))return reads.get(key);
  const pending=Promise.resolve().then(()=>readCover(image.dataset.localCoverId,{coverKey:image.dataset.localCoverKey||undefined})).finally(()=>{if(reads.get(key)===pending)reads.delete(key);});
  reads.set(key,pending);return pending;
 }
 function attach(image,key,blob){
  if(urls.has(image))return;
  let resource=resources.get(key);if(!resource){if(!blob)return;resource={url:URL.createObjectURL(blob),refs:new Set()};resources.set(key,resource);}
  const onError=()=>{if(urls.get(image)?.resource===resource)release(image);};
  resource.refs.add(image);urls.set(image,{key,resource,onError});image.addEventListener('error',onError,{once:true});
  image.src=resource.url;image.hidden=false;image.parentElement?.classList.add('has-local-cover');
 }
 function pump(){
  if(globalThis.document?.hidden)return;
  const token=generation;
  while(active<2&&queue.length){const image=queue.shift();if(!image.isConnected||!tracked.has(image)||!visible.has(image)){queued.delete(image);continue;}
   const key=keyFor(image);
   if(resources.has(key)){attach(image,key,null);queued.delete(image);continue;}
   active++;
   getBlob(image,key).then(blob=>{
    if(token!==generation||image.ownerDocument?.hidden||!image.isConnected||!tracked.has(image)||!visible.has(image)||keyFor(image)!==key||!blob)return;
    attach(image,key,blob);
   }).catch(()=>{}).finally(()=>{active--;if(token===generation)queued.delete(image);pump();});
  }
 }
 function enqueue(image){
  visible.add(image);
  if(!urls.has(image)&&!queued.has(image)){queued.add(image);queue.push(image);}
 }
 function append(roots){
  const images=roots.flatMap(root=>[...root.querySelectorAll('img[data-local-cover-id]')]);
  if(!images.length)return;
  images.forEach(image=>tracked.add(image));
  if(globalThis.IntersectionObserver){
   if(!observer){
    const token=generation;
    observer=new IntersectionObserver(entries=>{
     if(token!==generation)return;
     for(const entry of entries){
      const image=entry.target.querySelector('img[data-local-cover-id]');
      if(!image||!tracked.has(image))continue;
      if(entry.isIntersecting)enqueue(image);
      else{visible.delete(image);if(urls.has(image))release(image);}
     }
     pump();
    },{rootMargin:'200px'});
   }
   for(const image of images)observer.observe(image.parentElement);
  }
  else{images.forEach(enqueue);pump();}
 }
 function remove(roots){
  const images=new Set(roots.flatMap(root=>[...root.querySelectorAll('img[data-local-cover-id]')]));
  for(const image of images){observer?.unobserve(image.parentElement);tracked.delete(image);visible.delete(image);queued.delete(image);release(image);}
  queue=queue.filter(image=>!images.has(image));
 }
 return{mount(root){clear();append([root]);},append,remove,clear};
}
async function validateCoverFile(file){
 if(file.size>5*1024**2||!/^image\/(png|jpeg|webp|gif|avif|bmp)$/i.test(file.type))throw Error('표지는 PNG/JPG/WebP/GIF/AVIF/BMP 이미지 5 MiB 이하만 지원합니다.');
 const b=new Uint8Array(await file.slice(0,32).arrayBuffer()),ascii=new TextDecoder('ascii').decode(b);
 if(!(b[0]===0x89&&ascii.slice(1,4)==='PNG'||b[0]===255&&b[1]===216&&b[2]===255||/^GIF8[79]a/.test(ascii)||ascii.startsWith('RIFF')&&ascii.slice(8,12)==='WEBP'||ascii.slice(4,8)==='ftyp'&&/avif|avis/.test(ascii)||ascii.startsWith('BM')))throw Error('지원하는 이미지 파일인지 확인해 주세요.');
 return file;
}
export async function showLocalBookInfo(book){
 if(!book?.id||document.getElementById('local-book-info-dialog'))return;
 const dialog=document.createElement('dialog');
 dialog.id='local-book-info-dialog';
 dialog.className='local-book-info-dialog';
 const title=document.createElement('h2');title.id='local-book-info-title';title.dataset.userContent='';dialog.setAttribute('aria-labelledby',title.id);title.textContent=book.title||book.fileName||'TXT';
 const close=document.createElement('button');close.type='button';close.textContent='닫기';close.className='local-info-close';close.addEventListener('click',()=>dialog.close());
 const layout=document.createElement('div');layout.className='local-info-layout';
 const cover=document.createElement('img');cover.className='local-info-cover';cover.alt='';cover.hidden=true;
 const body=document.createElement('div');body.textContent='작품 정보를 불러오는 중…';
 layout.append(cover,body);dialog.append(title,layout,close);document.body.append(dialog);
 let coverUrl='';
 function setCover(blob){
  if(coverUrl)URL.revokeObjectURL(coverUrl);
  coverUrl=blob?.size?URL.createObjectURL(blob):'';
  cover.hidden=!coverUrl;
  if(coverUrl)cover.src=coverUrl;
  else cover.removeAttribute('src');
 }
 cover.addEventListener('error',()=>setCover(null));
 dialog.addEventListener('close',()=>{setCover(null);dialog.remove();},{once:true});
 dialog.showModal();
 let full;
 try{full=await getLocalBook(book.id,{includeCover:true});}
 catch{body.textContent='작품 정보를 불러오지 못했습니다.';return;}
 if(!dialog.open)return;
 if(!full||full.localDeletedAt){body.textContent='로컬 작품을 찾을 수 없습니다. 다른 창에서 삭제되었을 수 있습니다.';return;}
 setCover(full.coverBlob);
 function view(){
  title.textContent=full.title;const data=full.metadata||full,details=document.createElement('dl');
  for(const [label,value]of [['작가',data.author],['소개',data.description||data.synopsis],['장르',data.genres],['태그',data.tags],['연재 상태',data.publicationStatus],['출간 연도',data.publicationYear],['원문 언어',data.sourceLanguage],['출처',data.sourceUrl||data.metadata?.sourceUrl]]){if(value===undefined||value===null||value==='')continue;const term=document.createElement('dt'),description=document.createElement('dd');term.textContent=label;description.dataset.userContent='';description.textContent=Array.isArray(value)?value.join(', '):String(value);details.append(term,description);}
  const edit=document.createElement('button');edit.type='button';edit.id='local-metadata-edit';edit.textContent='메타데이터 편집';edit.addEventListener('click',editor);body.replaceChildren(details,edit);
 }
 function editor(){
  const data=full.metadata||full,form=document.createElement('form');form.className='local-metadata-editor';const inputs=new Map(),initial=new Map();
  for(const [key,label,value,multiline]of [['title','제목',full.title,false],['author','작가',data.author,false],['description','소개',data.description||data.synopsis,true],['genres','장르 (쉼표로 구분)',data.genres,false],['tags','태그 (쉼표로 구분)',data.tags,false],['publicationStatus','연재 상태',data.publicationStatus,false],['publicationYear','출간 연도',data.publicationYear,false],['sourceLanguage','원문 언어',data.sourceLanguage,false],['sourceUrl','출처',data.sourceUrl,false]]){
   const row=document.createElement('label');row.textContent=label;const input=document.createElement(multiline?'textarea':'input');input.id='local-metadata-'+key;input.name=key;input.value=Array.isArray(value)?value.join(', '):String(value??'');if(!multiline)input.type=key==='publicationYear'?'number':'text';input.maxLength=multiline?65536:2048;if(key==='title')input.required=true;if(multiline)input.rows=6;row.append(input);form.append(row);inputs.set(key,input);initial.set(key,input.value);
  }
  const fileLabel=document.createElement('label');fileLabel.textContent='표지 바꾸기 (이미지 5 MiB 이하)';const file=document.createElement('input');file.type='file';file.id='local-metadata-cover';file.accept='image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp';fileLabel.append(file);form.append(fileLabel);
  const removeLabel=document.createElement('label');removeLabel.className='local-metadata-cover-remove';const remove=document.createElement('input');remove.type='checkbox';remove.id='local-metadata-cover-remove';removeLabel.append(remove,document.createTextNode('표지 삭제'));removeLabel.hidden=!full.hasLocalCover;form.append(removeLabel);file.addEventListener('change',()=>{if(file.files.length)remove.checked=false;});
  const status=document.createElement('p');status.id='local-metadata-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');form.append(status);
  const actions=document.createElement('div');actions.className='local-metadata-actions';const cancel=document.createElement('button');cancel.type='button';cancel.textContent='취소';cancel.addEventListener('click',view);const save=document.createElement('button');save.id='local-metadata-save';save.type='submit';save.className='primary';save.textContent='저장';actions.append(cancel,save);form.append(actions);body.replaceChildren(form);
  inputs.get('title').focus({preventScroll:true});
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(save.disabled)return;const patch={};for(const [key,input]of inputs){if(input.value===initial.get(key))continue;const value=input.value.trim();patch[key]=['genres','tags'].includes(key)?value.split(/[,\n]/).map(v=>v.trim()).filter(Boolean):key==='publicationYear'?(value?Number(value):null):value;}
   if(!Object.keys(patch).length&&!file.files.length&&!remove.checked){view();return;}
   save.disabled=true;cancel.disabled=true;status.textContent='메타데이터 저장 중…';
   try{
    const removeCover=remove.checked;
    const nextCover=file.files[0]&&!removeCover?await validateCoverFile(file.files[0]):null;
    full=await updateLocalBookMetadata(full.id,patch,{coverBlob:nextCover,removeCover,expectedVersion:Number(full.metadataVersion)||0});
    document.dispatchEvent(new Event('txt-reader:local-catalog-changed'));
    if(dialog.open){
     if(nextCover||removeCover)setCover(nextCover);
     view();
     body.querySelector('#local-metadata-edit').focus({preventScroll:true});
    }
   }
   catch(error){status.textContent=error.message;save.disabled=false;cancel.disabled=false;}
  });
 }
 view();
}
