export function visibleControl(node){return visibleControlInPass(node);}
function visibleControlInPass(node,styles){
  if(!node?.isConnected||node.hidden||node.closest?.('[hidden],[inert],[aria-hidden="true"]')||node.matches?.(':disabled,[aria-disabled="true"]'))return false;
  for(let p=node;p&&p!==globalThis.document?.documentElement;p=p.parentElement){
    const css=styles?.has(p)?styles.get(p):globalThis.getComputedStyle?.(p);if(styles&&!styles.has(p))styles.set(p,css);if(css?.display==='none'||css?.visibility==='hidden'||css?.visibility==='collapse')return false;
  }
  for(let details=node.closest?.('details:not([open])');details;details=details.parentElement?.closest?.('details:not([open])')){
    if(!Array.from(details.children).find(child=>child.tagName==='SUMMARY')?.contains(node))return false;
  }
  return !!(node.getClientRects?.().length||(node.matches?.('input[type="checkbox"],input[type="radio"]')&&Array.from(node.labels||[]).some(label=>label.getClientRects().length&&!label.closest('[hidden],[inert],[aria-hidden="true"]'))));
}
export function focusControls(root,{roving=false}={}){
  // A synchronous navigation pass shares ancestor style reads; never retain
  // styles across actions, theme changes or dialog visibility transitions.
  const styles=new Map();
  return Array.from(root?.querySelectorAll?.('a[href],button,input:not([type="hidden"]),select,textarea,summary,[tabindex],[role="tab"],[role="option"],[role="menuitem"],[role="treeitem"]')||[])
    .filter(node=>visibleControlInPass(node,styles)&&(node.tabIndex>=0||(roving&&['tab','option','menuitem','treeitem'].includes(node.getAttribute('role')))));
}
export function topNativeDialog(doc=globalThis.document){
  return Array.from(doc?.querySelectorAll?.('dialog[open]')||[]).filter(node=>{try{return node.matches(':modal');}catch{return false;}}).at(-1)||null;
}
export function focusNavigationControl(node){
  if(!visibleControl(node))return false;
  node.focus({preventScroll:true});
  const marker=node.matches?.('input[type="checkbox"],input[type="radio"]')?node.labels?.[0]||node:node;
  marker.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'instant'});return true;
}
// Directional navigation is local to the visible dialog; it never chooses a
// background control or wraps from the right edge into the previous row.
function navigationRect(node){const label=node.matches?.('input[type="checkbox"],input[type="radio"]')?node.labels?.[0]:null;return(label||node).getBoundingClientRect();}
export function horizontalFocusTarget(items,active,direction){
  if(!active)return direction>0?items[0]:items.at(-1);
  const a=navigationRect(active),ay=(a.top+a.bottom)/2,ax=(a.left+a.right)/2;
  let best=null,score=Infinity;
  for(const node of items){if(node===active)continue;const r=navigationRect(node),x=((r.left+r.right)/2-ax)*direction,y=Math.abs((r.top+r.bottom)/2-ay);
    if(x<2||y>Math.max(a.height,r.height)*.65)continue;
    const cost=x+y*3;if(cost<score){score=cost;best=node;}
  }
  return best;
}

export function verticalFocusTarget(items,active,direction){
  if(!active?.getBoundingClientRect)return null;
  const a=navigationRect(active),ax=a.left+a.width/2,ay=a.top+a.height/2;
  let best=null,score=Infinity;
  for(const node of items){if(node===active||!node.getBoundingClientRect)continue;const r=navigationRect(node),dy=(r.top+r.height/2-ay)*direction,dx=Math.abs(r.left+r.width/2-ax);
    if(dy<Math.max(2,Math.min(a.height,r.height)*.6))continue;
    const overlap=r.left<a.right&&r.right>a.left,cost=dy+(overlap?0:dx*2+100000);
    if(cost<score){score=cost;best=node;}
  }return best;
}

export function settingNavigationControls(root){
  const items=focusControls(root,{roving:true});
  const steppers=new Set(),rangeRows=new Set(items.filter(node=>node.matches?.('input[type="range"]')).map(node=>node.closest?.('.settings-inline-slider-row,.settings-field-row')).filter(Boolean));
  return items.filter(node=>{
    const stepper=node.closest?.('.font-stepper');if(stepper){if(steppers.has(stepper))return false;steppers.add(stepper);return true;}
    if(!node.matches?.('input[type="number"]'))return true;
    const row=node.closest('.settings-inline-slider-row,.settings-field-row');
    return !rangeRows.has(row);
  });
}
