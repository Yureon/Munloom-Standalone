import {getScopedStorageKey} from '../core/storage.mjs';
const KEY='gamepadReaderHandoff.v1222',MAX_AGE=8000;
export function stageGamepadHandoff(win,novelId,pads){
  try{
    const key=getScopedStorageKey(KEY);win.sessionStorage.removeItem(key);
    if(!novelId||!pads.length)return false;
    win.sessionStorage.setItem(key,JSON.stringify({novelId:String(novelId),at:Date.now(),pads:pads.slice(0,16)}));return true;
  }catch{return false;}
}
export function consumeGamepadHandoff(win){
  try{
    const key=getScopedStorageKey(KEY),raw=win.sessionStorage.getItem(key);win.sessionStorage.removeItem(key);
    if(!raw||raw.length>24000)return null;
    const url=new URL(win.location.href),value=JSON.parse(raw),age=Date.now()-value.at;
    if(url.searchParams.get('from')!=='library'||value.novelId!==url.searchParams.get('novelId')||!Number.isFinite(age)||age<0||age>MAX_AGE||!Array.isArray(value.pads))return null;
    const pads=value.pads.slice(0,16).filter(p=>typeof p.identity==='string'&&typeof p.key==='string'&&Array.isArray(p.held)&&p.held.length<=96&&p.held.every(x=>typeof x==='string'&&x.length<=32));
    return pads.length?{pads,expires:value.at+MAX_AGE}:null;
  }catch{return null;}
}
