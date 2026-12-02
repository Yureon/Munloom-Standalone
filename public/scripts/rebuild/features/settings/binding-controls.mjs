import { createEl } from '../../core/utils.mjs';

const armed = new WeakMap();
export function cancelBindingRemoval(root, {restoreFocus=false}={}) {
  const entry=root && armed.get(root);
  if(!entry)return false;
  armed.delete(root);entry.reset();
  if(restoreFocus && entry.button.isConnected)entry.button.focus({preventScroll:true});
  return true;
}
export function isBindingRemovalButton(root, target) {
  return !!(root && armed.get(root)?.button.contains(target));
}

// Both editors share individual binding controls; the surrounding action is a group.
export function bindingControls({id,kind,values,format,recordingIndex=null,waiting,onEdit,onRemove}) {
  const controls=createEl('div',{class:'hardware-bindings'});
  const actionKey=kind+'Action',indexKey=kind+'Index';
  values.forEach((value,index)=>{
    const button=createEl('button',{type:'button',class:'sc-key-btn'+(recordingIndex===index?' recording':''),text:recordingIndex===index?waiting:format(value),dataset:{[actionKey]:id,[indexKey]:String(index)}});
    const scope=()=>controls.closest('#shortcut-panel') || controls;
    button.addEventListener('click',()=>{cancelBindingRemoval(scope());onEdit(index);});
    const icon=createEl('span',{'aria-hidden':'true',text:'⋯'});
    const remove=createEl('button',{type:'button',class:'binding-remove','aria-label':'설정','aria-description':format(value),'aria-pressed':'false',dataset:{[kind+'Remove']:id,[indexKey]:String(index)}},[icon]);
    const reset=()=>{remove.classList.remove('armed');remove.setAttribute('aria-pressed','false');remove.setAttribute('aria-label','설정');icon.textContent='⋯';};
    remove.addEventListener('click',()=>{
      const root=scope();
      if(armed.get(root)?.button===remove){cancelBindingRemoval(root);onRemove(index,value);return;}
      cancelBindingRemoval(root);armed.set(root,{button:remove,reset});remove.classList.add('armed');remove.setAttribute('aria-pressed','true');remove.setAttribute('aria-label','해제');icon.textContent='×';
    });
    controls.append(createEl('div',{class:'hardware-binding'},[button,remove]));
  });
  const add=createEl('button',{type:'button',class:'sc-key-btn binding-add'+(recordingIndex===-1?' recording':''),text:recordingIndex===-1?waiting:'추가',dataset:{[kind+'Add']:id,...(!values.length?{[actionKey]:id,[indexKey]:'-1'}:{})}});
  add.addEventListener('click',()=>{cancelBindingRemoval(controls.closest('#shortcut-panel') || controls);onEdit(-1);});controls.append(add);
  return controls;
}
