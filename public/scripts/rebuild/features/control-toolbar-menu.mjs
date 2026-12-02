const label=node=>node.getAttribute('aria-label')||node.title||node.textContent.trim()||node.id;
export function createToolbarMenu(root,kind,{edit}={}){
 const button=document.createElement('button');button.type='button';button.id=kind+'-toolbar-menu-btn';
 button.className=kind==='reader'?'tbtn control-toolbar-menu-button':'library-header-link control-toolbar-menu-button';
 button.textContent='☰';button.title=kind==='reader'?'리더 메뉴':'서재 메뉴';button.setAttribute('aria-label',button.title);button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-expanded','false');root.prepend(button);
 let dialog=null,sources=[],renderSignature='';
 function close(focus=false){
  if(!dialog)return;
  const opened=dialog;dialog=null;renderSignature='';
  window.removeEventListener('resize',onViewport);
  window.visualViewport?.removeEventListener('resize',onViewport);
  window.visualViewport?.removeEventListener('scroll',onViewport);
  if(opened.open)opened.close();
  opened.remove();button.setAttribute('aria-expanded','false');if(focus&&button.isConnected)button.focus({preventScroll:true});
 }
 function render(){
  if(!dialog)return;const signature=JSON.stringify(sources.map(node=>[node.id,node.dataset.controlHidden,node.hidden,node.disabled,node.getAttribute('aria-checked'),label(node)]));if(signature===renderSignature)return;renderSignature=signature;const list=dialog.querySelector('.control-toolbar-menu-list'),focused=document.activeElement?.dataset?.sourceId;
  list.replaceChildren();const file=sources.find(node=>node.id==='toolbar-title');if(file){const heading=document.createElement('p');heading.className='control-toolbar-file';heading.textContent=file.textContent;list.append(heading);}
  const hidden=sources.filter(node=>node!==button&&node.matches('button,a')&&node.dataset.controlHidden==='true'&&!node.hidden&&!node.closest('[hidden]'));
  if(!hidden.length){const empty=document.createElement('p');empty.className='control-toolbar-menu-empty';empty.textContent='모든 메뉴가 상단바에 표시되어 있습니다.';list.append(empty);}
  for(const source of hidden){
   const item=document.createElement(source.tagName==='A'?'a':'button');item.className='control-toolbar-menu-item';item.dataset.sourceId=source.id;item.textContent=label(source);
   if(source.tagName==='A'){item.href=source.href;if(source.target)item.target=source.target;if(source.rel)item.rel=source.rel;}else item.type='button';
   item.disabled=source.disabled===true;
   if(source.getAttribute('role')==='switch'){item.setAttribute('role','switch');item.setAttribute('aria-checked',source.getAttribute('aria-checked')||'false');}
   item.addEventListener('click',event=>{if(source.hidden||source.closest('[hidden]')||source.disabled)return;if(source.tagName==='A'&&(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)){close();return;}event.preventDefault();close();source.click();});list.append(item);
  }
  const target=[...list.children].find(node=>node.dataset.sourceId===focused);target?.focus({preventScroll:true});
 }
 function open(){
  if(dialog?.open){close(true);return;}
  if(dialog)close();
  dialog=document.createElement('dialog');dialog.className='control-toolbar-menu';dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label',button.title);
  const header=document.createElement('div');header.className='control-toolbar-menu-head';const title=document.createElement('strong');title.textContent=button.title;
  const dismiss=document.createElement('button');dismiss.type='button';dismiss.className='control-toolbar-menu-close';dismiss.textContent='✕';dismiss.setAttribute('aria-label','메뉴 닫기');dismiss.addEventListener('click',()=>close(true));header.append(title,dismiss);
  const list=document.createElement('div');list.className='control-toolbar-menu-list';
  const settings=document.createElement('button');settings.type='button';settings.className='control-toolbar-menu-edit';settings.textContent='상단바 편집';settings.addEventListener('click',()=>{close();edit?.();});
  dialog.append(header,list,settings);document.body.append(dialog);render();
  const opened=dialog;
  opened.addEventListener('close',()=>{if(dialog===opened)close(true);},{once:true});
  dialog.addEventListener('cancel',event=>{event.preventDefault();close(true);});
  dialog.addEventListener('click',event=>{if(event.target!==dialog)return;const rect=dialog.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)close(true);});
  dialog.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close(true);return;}if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key)||event.altKey||event.ctrlKey||event.metaKey)return;const items=[...dialog.querySelectorAll('.control-toolbar-menu-item:not(:disabled),.control-toolbar-menu-edit')];if(!items.length)return;event.preventDefault();const index=items.indexOf(document.activeElement),next=event.key==='Home'?0:event.key==='End'?items.length-1:(index+(event.key==='ArrowDown'?1:-1)+items.length)%items.length;items[next].focus();});
  dialog.showModal();button.setAttribute('aria-expanded','true');
  window.addEventListener('resize',onViewport);
  window.visualViewport?.addEventListener('resize',onViewport,{passive:true});
  window.visualViewport?.addEventListener('scroll',onViewport,{passive:true});
  const rect=button.getBoundingClientRect(),viewport=window.visualViewport,left=viewport?.offsetLeft||0,top=viewport?.offsetTop||0,width=viewport?.width||innerWidth,height=viewport?.height||innerHeight;
  const box=dialog.getBoundingClientRect();dialog.style.left=Math.max(left+8,Math.min(rect.right-box.width,left+width-box.width-8))+'px';dialog.style.top=Math.max(top+8,Math.min(rect.bottom+6,top+height-box.height-8))+'px';
  (dialog.querySelector('.control-toolbar-menu-item:not(:disabled)')||settings).focus();
 }
 const onViewport=()=>close();button.addEventListener('click',open);
 return{button,update(nodes){sources=nodes;render();},dispose(){close();button.removeEventListener('click',open);button.remove();}};
}
