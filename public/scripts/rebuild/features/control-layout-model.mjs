import {isLegacyDefault,makeDefaultToolbar} from './control-layout-defaults.mjs';
export const LAYOUT_PROFILES=Object.freeze([
 {id:'phone',label:'모바일',range:'600px 미만',columns:6},
 {id:'tablet',label:'태블릿',range:'600~1023px',columns:10},
 {id:'desktop',label:'넓은 화면',range:'1024px 이상',columns:16}
]);
export const MAX_LAYOUT_ROWS=12;
const integer=(value,min,max,fallback)=>Number.isFinite(Number(value))?Math.max(min,Math.min(max,Math.floor(Number(value)))):fallback;
export function layoutProfile(width){return width<600?'phone':width<1024?'tablet':'desktop';}
export function cleanLayoutButtons(value){
 const seen=new Set();return(Array.isArray(value)?value:[]).filter(item=>item&&typeof item.id==='string'&&/^[\w-]{1,80}$/.test(item.id)&&!seen.has(item.id)&&seen.add(item.id)).slice(0,40).map(item=>({id:item.id,visible:item.visible!==false,slot:integer(item.slot,1,240,null),span:integer(item.span,1,item.id==='toolbar-title'?20:4,1)}));
}
export function normalizeControlLayout(raw){
 const result={version:2,sheet:{buttons:cleanLayoutButtons(raw?.sheet?.buttons)}};
 for(const kind of ['reader','library']){
  result[kind]={profiles:{}};
  for(const profile of LAYOUT_PROFILES){const stored=raw?.[kind]?.profiles?.[profile.id],entry={columns:integer(stored?.columns,4,20,profile.columns),buttons:cleanLayoutButtons(stored?.buttons??raw?.[kind]?.buttons)};entry.preset=stored?.preset==='custom'?'custom':isLegacyDefault(kind,{...entry,preset:stored?.preset},profile.id)?'default':'custom';result[kind].profiles[profile.id]=entry;}
 }
 return result;
}
export function resolveControlSlots(items,columns){
 columns=integer(columns,4,20,6);const occupied=new Set(),placed=[];
 for(const item of items){
  if(item.visible===false)continue;
  const span=integer(item.span,1,Math.min(item.id==='toolbar-title'?20:4,columns),1);let slot=integer(item.slot,1,columns*MAX_LAYOUT_ROWS,null)||1;
  const fits=start=>(start-1)%columns+span<=columns&&Array.from({length:span},(_,i)=>start+i).every(n=>!occupied.has(n));
  const limit=columns*MAX_LAYOUT_ROWS;
  // Keep a wide control at the last slot inside the editable rows. If that
  // region is occupied, find an earlier gap instead of creating an unseen row.
  slot=Math.min(slot,limit-span+1);
  while(!fits(slot)&&slot+span-1<=limit)slot++;
  if(slot+span-1>limit){slot=1;while(!fits(slot))slot++;}
  for(let n=slot;n<slot+span;n++)occupied.add(n);
  placed.push({...item,slot,span,row:Math.floor((slot-1)/columns)+1,column:(slot-1)%columns+1});
 }
 return placed;
}

export function makeToolbarPreset(kind,name,ids,columns){
 if(name==='default')return makeDefaultToolbar(kind,ids,columns);
 const compact=new Set(kind==='reader'?['reader-toolbar-menu-btn','menu-btn','settings-btn','novel-search-btn','bookmark-btn','reader-chapter-toolbar-btn']:['library-toolbar-menu-btn','library-settings-page-btn','library-adult-toggle','library-shortcut-btn','library-local-page-link']);
 return{columns,preset:'custom',buttons:ids.map(id=>({id,visible:id.endsWith('-toolbar-menu-btn')||name!=='compact'||compact.has(id),slot:null,span:id.endsWith('-toolbar-menu-btn')?1:name==='wide'?(kind==='reader'?2:3):(kind==='reader'||id==='library-shortcut-btn'?1:2)}))};
}
export function makeActionPreset(name,ids,subIds=[]){
 const reading=['list-action-open','list-action-favorite','list-action-download','list-action-export-epub','list-action-tags','list-action-cancel'];
 const files=['list-action-open','list-action-multi-select','list-action-download','list-action-export-epub','list-action-metadata','list-action-variants','list-action-rename','list-action-move','list-action-hide','list-action-delete','list-action-cancel'];
 const preferred=name==='reading'?reading:name==='files'?files:ids,order=[...preferred.filter(id=>ids.includes(id)),...ids.filter(id=>!preferred.includes(id))];
 return{buttons:[...order.map(id=>({id,visible:name==='default'||preferred.includes(id)||id==='list-action-cancel'})),...subIds.map(id=>({id,visible:true}))]};
}
