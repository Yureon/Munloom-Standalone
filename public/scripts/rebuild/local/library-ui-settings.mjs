// Local shelf presentation preferences. Never synced to the server or a login account.
export const LOCAL_UI_SETTINGS_KEY='txt-reader.localLibraryUi.v1';
export const CARD_MIN=112;
export const CARD_MAX=224;
export const CARD_STEP=8;
export function clampCardWidth(value,fallback=160){
 const number=Number(value);
 if(!Number.isFinite(number)||value===null||value==='')return fallback;
 return Math.max(CARD_MIN,Math.min(CARD_MAX,Math.round((number-CARD_MIN)/CARD_STEP)*CARD_STEP+CARD_MIN));
}
export function readLocalUiSettings(storage=globalThis.localStorage){
 try{
  const raw=JSON.parse(storage?.getItem(LOCAL_UI_SETTINGS_KEY)||'null');
  if(!raw||raw.version!==1)return{cardWidth:null};
  return{cardWidth:raw.cardWidth==null?null:clampCardWidth(raw.cardWidth,null)};
 }catch{return{cardWidth:null};}
}
export function saveLocalUiSettings(cardWidth,storage=globalThis.localStorage){
 const width=clampCardWidth(cardWidth);
 try{storage?.setItem(LOCAL_UI_SETTINGS_KEY,JSON.stringify({version:1,cardWidth:width}));return true;}
 catch{return false;}
}
