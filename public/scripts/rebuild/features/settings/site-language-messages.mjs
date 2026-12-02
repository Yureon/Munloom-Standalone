import {legacyBrandSource,brandedTranslation} from './brand-labels.mjs';
// Message templates preserve interpolated titles, paths, tags, and identifiers.
const TOKEN=/\{([A-Za-z][A-Za-z0-9_]*)\}/g;
const escape=value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const compact=value=>String(value??'').trim().replace(/\s+/g,' ');
let source=null,patterns=[],cache=new Map();
function branchPattern(choice){return choice.split(/\{[A-Za-z][A-Za-z0-9_]*\}/g).map(escape).join('[\\s\\S]*?');}
export function translateMessage(raw,map={},uiSlots={},depth=0,preferTemplate=false) {
  const text=compact(raw);
  const legacy=legacyBrandSource(text);
  if(legacy!==text){
    if(Object.prototype.hasOwnProperty.call(map,text))return brandedTranslation(text,map[text]);
    return brandedTranslation(text,translateMessage(legacy,map,uiSlots,depth,preferTemplate));
  }
  if(!preferTemplate&&Object.prototype.hasOwnProperty.call(map,text))return map[text];
  if(!/[가-힣]/.test(text))return null;
  if(depth<3){const http=/^(HTTP\s+\d{3}\s*[·:]\s*)([\s\S]+)$/u.exec(text);if(http){const parts=/^(.*?)(\s+\((?:error|origin|fetchSite)=.*\))$/u.exec(http[2]);const message=translateMessage(parts?parts[1]:http[2],map,uiSlots,depth+1);if(message!=null)return http[1]+message+(parts?parts[2]:'');}}
  if(source!==map){source=map;cache.clear();patterns=Object.entries(map).filter(([key])=>/\{[A-Za-z][A-Za-z0-9_]*\}/.test(key)).map(([key,value])=>{
    const names=[],slots=uiSlots[key]||{};let index=0,pattern='^',literal='';
    for(const match of key.matchAll(TOKEN)){const part=key.slice(index,match.index),numeric=/^(?:개|화|회|명|권|분|초|대)(?:[^가-힣]|$)/u.test(key.slice(match.index+match[0].length));literal+=part;pattern+=escape(part)+(slots[match[1]]?'('+slots[match[1]].map(branchPattern).join('|')+')':numeric?'([0-9][0-9,.]*)':'([\\s\\S]*?)');names.push(match[1]);index=match.index+match[0].length;}
    literal+=key.slice(index);pattern+=escape(key.slice(index))+'$';
    return {regex:new RegExp(pattern,'u'),names,value,literal,slots,anchor:(literal.match(/[가-힣]+/g)||[]).sort((a,b)=>b.length-a.length)[0]||''};
  }).filter(row=>row.anchor).sort((a,b)=>b.literal.length-a.literal.length || Object.keys(b.slots).length-Object.keys(a.slots).length);}
  const cacheKey=(preferTemplate?'template:':'text:')+text;
  if(cache.has(cacheKey))return cache.get(cacheKey);
  let result=null;
  if(text.length<=12000)for(const row of patterns){if(!text.includes(row.anchor))continue;const match=row.regex.exec(text);if(!match)continue;const values=Object.create(null);row.names.forEach((name,i)=>{
    const value=match[i+1],translated=depth<3&&Object.prototype.hasOwnProperty.call(row.slots,name)?translateMessage(value,map,uiSlots,depth+1):null;
    values[name]=translated==null?value:(value.match(/^\s*/)?.[0]||'')+translated+(value.match(/\s*$/)?.[0]||'');
  });result=row.value.replace(TOKEN,(token,name)=>Object.prototype.hasOwnProperty.call(values,name)?values[name]:token);break;}
  if(cache.size>=1000)cache.delete(cache.keys().next().value);cache.set(cacheKey,result);return result??(Object.prototype.hasOwnProperty.call(map,text)?map[text]:null);
}
