import {loadLocal,saveLocal,getScopedStorageKey} from '../core/storage.mjs';
import {captureShelfScrollView,restoreShelfScrollView} from './library-shelf-scroll-view.mjs';
export const LIBRARY_CARD_PRESETS=Object.freeze({small:192,default:240,large:288});
export const CARD_WIDTH_KEY='libraryCardWidth.v1077';
export const CARD_LAYOUT_KEY='libraryCardLayout.v1222';
export const clampLibraryCardWidth=value=>Math.round(Math.max(128,Math.min(320,Number(value)||240))/8)*8;
export const normalizeLibraryCardLayout=value=>['auto','detail','compact','horizontal'].includes(value)?value:'auto';
export const effectiveLibraryCardLayout=(value,narrow)=>normalizeLibraryCardLayout(value)==='auto'?(narrow?'compact':'detail'):normalizeLibraryCardLayout(value);
export function installLibraryCardSize(app,on){
 const slider=document.getElementById('library-card-size'),output=document.getElementById('library-card-size-value');if(!slider)return;
 const presets=[...document.querySelectorAll('[data-library-card-preset]')];
 const layouts=[...document.querySelectorAll('[data-library-card-layout]')].filter(button=>button.tagName==='BUTTON');
 const narrow=globalThis.matchMedia('(max-width:600px)');
 const fallback=()=>({compact:192,default:240,large:288})[app.state.libraryShelfDensity]||240;
 const scrollBox=()=>app.state.libraryLocalOpen?app.els?.libraryLocalPanel:app.els?.novelList;
 const preserve=change=>{const box=scrollBox();const snapshot=box&&box.scrollTop>0?captureShelfScrollView(box):null;change();if(snapshot){snapshot.anchorOffset=Math.max(0,snapshot.anchorOffset);snapshot.fallbackAnchorOffset=Math.max(0,snapshot.fallbackAnchorOffset);restoreShelfScrollView(box,snapshot,{preferAnchor:true});}};
 function apply(value){const width=clampLibraryCardWidth(value);app.state.libraryCustomCardWidth=width;slider.value=String(width);if(output)output.textContent=width+'px 기준';presets.forEach(button=>button.setAttribute('aria-pressed',String(LIBRARY_CARD_PRESETS[button.dataset.libraryCardPreset]===width)));document.body.dataset.libraryCardCustom='true';document.body.style.setProperty('--library-custom-card-width',width+'px');}
 function applyLayout(value){const mode=normalizeLibraryCardLayout(value);app.state.libraryCardLayout=mode;document.body.dataset.libraryCardLayout=effectiveLibraryCardLayout(mode,narrow.matches);layouts.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.libraryCardLayout===mode)));}
 apply(loadLocal(CARD_WIDTH_KEY,null)??fallback());applyLayout(loadLocal(CARD_LAYOUT_KEY,'auto'));
 for(const button of layouts)on(button,'click',()=>{preserve(()=>applyLayout(button.dataset.libraryCardLayout));saveLocal(CARD_LAYOUT_KEY,app.state.libraryCardLayout);});
 for(const button of presets)on(button,'click',()=>{preserve(()=>apply(LIBRARY_CARD_PRESETS[button.dataset.libraryCardPreset]));saveLocal(CARD_WIDTH_KEY,app.state.libraryCustomCardWidth);});
 // Keep the slider responsive; do not scan the card DOM for every input event.
 on(slider,'input',()=>apply(slider.value));
 on(slider,'change',()=>{apply(slider.value);saveLocal(CARD_WIDTH_KEY,app.state.libraryCustomCardWidth);});
 on(narrow,'change',()=>{if(app.state.libraryCardLayout==='auto')preserve(()=>applyLayout('auto'));});
 on(globalThis,'storage',event=>{if(event.key===getScopedStorageKey(CARD_WIDTH_KEY))preserve(()=>apply(loadLocal(CARD_WIDTH_KEY,null)??fallback()));if(event.key===getScopedStorageKey(CARD_LAYOUT_KEY))preserve(()=>applyLayout(loadLocal(CARD_LAYOUT_KEY,'auto')));});
}
