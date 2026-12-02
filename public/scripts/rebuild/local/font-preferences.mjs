import '../../local-appearance-boot.js';
import {updateLocalState} from './library-store.mjs';
const KEY='txt-reader.rebuild.scope.!device-local-library-v1!.prefs';
const defaults={uiFontFamily:'var(--font-ui)',fontFamily:'var(--font-rd)',fontFamilyShared:'var(--font-rd)',fontFamilyDevice:''};
function own(){try{return JSON.parse(localStorage.getItem(KEY)||'{}')||{};}catch{return{};}}
function notify(){globalThis.dispatchEvent?.(new Event('txt-reader:local-font-prefs-changed'));}
let writes=Promise.resolve();
function locked(run){const request=writes.catch(()=>{}).then(()=>globalThis.navigator?.locks?.request?navigator.locks.request('txt-reader-local-font-preferences',run):run());writes=request;return request;}
export function setLocalFontPreferences(patch){return locked(()=>savePreferences(patch));}
async function savePreferences(patch){
 const delta=Object.fromEntries(Object.entries(patch||{}).filter(([key,value])=>key in defaults&&typeof value==='string'&&value.length<=160));
 if(!Object.keys(delta).length)return{success:true,synced:true,localScope:true};
 const localValues=Object.values(delta).filter(value=>/ \[local:[a-f0-9]{8}\]/.test(value));if(localValues.length){const {listLocalFonts}=await import('./font-store.mjs'),items=await listLocalFonts();if(localValues.some(value=>!items.some(item=>JSON.stringify(item.family)===value)))throw new Error('삭제된 글꼴입니다. 목록에서 다시 선택해 주세요.');}
 await updateLocalState('reader-state',current=>({...current,shared:{...current.shared,viewerPrefs:{...current.shared?.viewerPrefs,...delta}},device:{...current.device,prefs:{...current.device?.prefs,...delta}}}));
 const reference=globalThis.TxtReaderLocalAppearance?.resolve()?.prefs||{};localStorage.setItem(KEY,JSON.stringify({...own(),...reference,...delta}));globalThis.TxtReaderLocalAppearance?.setMode('local');notify();return{success:true,synced:true,localScope:true};
}
export function resetDeletedLocalFont(value){return locked(()=>resetPreferences(value));}
async function resetPreferences(value){
 const reset=prefs=>Object.fromEntries(Object.entries(prefs||{}).map(([key,item])=>[key,key in defaults&&item===value?defaults[key]:item]));
 await updateLocalState('reader-state',current=>({...current,shared:{...current.shared,viewerPrefs:reset(current.shared?.viewerPrefs)},device:{...current.device,prefs:reset(current.device?.prefs)}}));
 const prefs=own(),next=reset(prefs);if(JSON.stringify(prefs)!==JSON.stringify(next))localStorage.setItem(KEY,JSON.stringify(next));notify();
}
