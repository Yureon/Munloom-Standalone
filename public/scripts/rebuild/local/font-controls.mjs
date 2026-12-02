import {listLocalFonts,importLocalFont,deleteLocalFont,registerLocalFontFaces} from './font-store.mjs';
import {setLocalFontPreferences} from './font-preferences.mjs';
const make=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
export function installLocalFontControls(root,dialog,{embedded=false,applyAppearance=()=>{}}={}){
 if(!dialog)return{refresh:async()=>{}};
 const section=make('section');section.className='local-settings-field local-font-controls';section.id='local-font-controls';section.append(make('h3','사용자 글꼴'),make('p','글꼴은 이 브라우저에 보관하며 서버로 전송하지 않습니다. TTF·OTF·WOFF·WOFF2, 파일당 32 MiB까지 추가할 수 있습니다.'));
 const input=make('input');input.type='file';input.accept='.ttf,.otf,.woff,.woff2';input.multiple=true;input.hidden=true;input.id='local-font-files';
 const add=make('button','글꼴 추가');add.type='button';add.id='local-font-add';
 const ui=make('select'),reader=make('select');ui.id='local-ui-font';reader.id='local-reader-font';
 for(const [control,title] of [[ui,'화면 글꼴'],[reader,'본문 글꼴']]){const label=make('label',title);label.htmlFor=control.id;section.append(label,control);}
 const status=make('p');status.id='local-font-status';status.setAttribute('role','status');const list=make('div');list.className='local-font-list';
 section.append(add,input,list,status);dialog.querySelector('form .dialog-actions')?.before(section);
 const preferenceKeys=new Set(['txt-reader.rebuild.scope.!device-local-library-v1!.prefs','txt-reader.localAppearanceMode.v1','txt-reader.localAppearanceHistory.v1']);
 let busy=false,serial=0,disposed=false,refreshRequest=null,refreshDirty=false,listSignature=null;
 const prefs=()=>globalThis.TxtReaderLocalAppearance?.resolve()?.prefs||{};
 function fill(select,items,value){const signature=JSON.stringify(items.map(item=>[item.family,item.name]));if(select.dataset.choices!==signature){const option=make('option','기본 글꼴');option.value='';select.replaceChildren(option,...items.map(item=>{const n=make('option',item.name);n.value=JSON.stringify(item.family);return n;}));select.dataset.choices=signature;}select.value=items.some(item=>JSON.stringify(item.family)===value)?value:'';}
 function refresh(){
  if(disposed)return Promise.resolve();refreshDirty=true;if(busy)return Promise.resolve();
  if(!refreshRequest)refreshRequest=(async()=>{
   do{refreshDirty=false;const token=++serial;
    try{const items=await listLocalFonts();if(disposed||busy||token!==serial)return;const p=prefs();
     await registerLocalFontFaces(items,{families:[p.uiFontFamily,p.fontFamilyDevice||p.fontFamilyShared||p.fontFamily]});if(disposed||busy||token!==serial)return;if(refreshDirty)continue;
     fill(ui,items,p.uiFontFamily);fill(reader,items,p.fontFamilyDevice||p.fontFamilyShared||p.fontFamily);
     // Keep existing buttons and their keyboard focus when metadata is unchanged.
     const signature=JSON.stringify(items.map(item=>[item.id,item.family,item.name,item.size]));
     if(listSignature!==signature){listSignature=signature;list.replaceChildren();
      for(const item of items){const row=make('div');row.className='local-font-row';const name=make('span',item.name+' · '+(item.size/1024**2).toFixed(1)+' MiB'),remove=make('button','삭제');remove.type='button';remove.dataset.localFontDelete=item.id;remove.setAttribute('aria-label',item.name+' 글꼴 삭제');remove.addEventListener('click',async()=>{if(busy||disposed||!window.confirm(item.name+' 글꼴을 삭제할까요? 적용 중이면 기본 글꼴로 돌아갑니다.'))return;await mutate(async()=>{await deleteLocalFont(item.id);if(!disposed)applyAppearance();});});row.append(name,remove);list.append(row);}
     }
     const family=p.uiFontFamily;if(embedded){const target=root.querySelector('#local-library');if(target)target.style.fontFamily=family||'';dialog.style.fontFamily=family||'';}else applyAppearance();
     status.textContent=items.length+'개 · 이 브라우저에 저장됨';
    }catch(error){if(!disposed&&token===serial)status.textContent=error.message||'글꼴을 불러오지 못했습니다.';}
   }while(refreshDirty&&!disposed&&!busy);
  })().finally(()=>{refreshRequest=null;if(refreshDirty&&!disposed&&!busy)return refresh();});return refreshRequest;
 }
 async function mutate(run){if(busy||disposed)return false;busy=true;serial++;let problem=null;add.disabled=ui.disabled=reader.disabled=true;try{await run();}catch(error){problem=error;}finally{busy=false;if(!disposed)add.disabled=ui.disabled=reader.disabled=false;}if(disposed)return false;await refresh();if(problem&&!disposed)status.textContent=problem.message;return !problem;}
 add.addEventListener('click',()=>{if(!disposed)input.click();});input.addEventListener('change',async()=>{const files=[...input.files];input.value='';if(!files.length||busy||disposed)return;const errors=[];await mutate(async()=>{for(const [index,file] of files.entries()){if(disposed)break;status.textContent=(index+1)+'/'+files.length+' · '+file.name;try{await importLocalFont(file,file.name.replace(/\.[^.]+$/,''));}catch(error){errors.push(file.name+': '+error.message);}}});if(errors.length&&!disposed)status.textContent=errors.join(' / ');});
 ui.addEventListener('change',()=>void mutate(()=>setLocalFontPreferences({uiFontFamily:ui.value||'var(--font-ui)'})));
 reader.addEventListener('change',()=>{const value=reader.value||'var(--font-rd)';void mutate(()=>setLocalFontPreferences({fontFamily:value,fontFamilyShared:value,fontFamilyDevice:''}));});
 const changed=()=>{if(!disposed&&!document.hidden&&(!embedded||!root.hidden||dialog.open))void refresh();};window.addEventListener('txt-reader:local-fonts-changed',changed);window.addEventListener('txt-reader:local-font-prefs-changed',changed);
 const storage=event=>{if(event.key===null||preferenceKeys.has(event.key))changed();};window.addEventListener('storage',storage);
 void refresh();return{refresh,dispose(){disposed=true;serial++;refreshDirty=false;window.removeEventListener('storage',storage);window.removeEventListener('txt-reader:local-fonts-changed',changed);window.removeEventListener('txt-reader:local-font-prefs-changed',changed);section.remove();}};
}
