'use strict';
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const {atomicWriteJsonSync}=require('../repositories/json-file-store');
const {builtin,normalize,validate,imageEntry,interpret,interpretLegacy,safeEntry,matchPreset,matchedSuffix,decodePresetText,ruleSchema}=require('../../public/scripts/rebuild/shared/illustrated-preset-rules.mjs');
const hash=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function fail(message){throw Object.assign(new Error(message),{statusCode:400,code:'ILLUSTRATED_PRESET_INVALID'});}
let active=[{...builtin}];
function match(file){return matchPreset(active,file);}
const getActivePresets=()=>structuredClone(active);
function setWorkerPresets(rows){active=validate(rows);}
const ruleRevision=p=>p?.id===builtin.id?'':p?hash(p):'';
const catalogSignature=()=>JSON.stringify(active)===JSON.stringify([builtin])?'txt-illustrated-epub-cbz-documents-imagezip-v1':'illustrated-presets-v1:'+hash(active);
const stripSuffix=value=>{const p=match(value);return p?String(value).slice(0,-matchedSuffix(p,value).length):String(value||'');};
const isImageZipPath=value=>/\.zip$/i.test(String(value||''))&&!match(value);
const comicArchiveExtension=value=>isImageZipPath(value)?'zip':/\.cbz$/i.test(String(value||''))?'cbz':'';
function openRegistry(file){
 let saved;try{const st=fs.statSync(file);if(st.size>128*1024)fail('Preset file too large');const data=JSON.parse(fs.readFileSync(file,'utf8'));if(![1,2].includes(data.schema))fail('Unknown preset schema');saved=validate(data.presets);}catch(e){if(e.code!=='ENOENT')throw e;if(fs.existsSync(file+'.bak'))throw Error('Preset primary missing; restore the intended configuration explicitly');saved=[{...builtin}];}
 active=structuredClone(saved);const activeRevision=hash(active);
 const snapshot=()=>({presets:structuredClone(saved),activePresets:getActivePresets(),revision:hash(saved),activeRevision,schema:ruleSchema(saved),activeSchema:ruleSchema(active),builtin:{...builtin},restartRequired:hash(saved)!==activeRevision});
 return {snapshot,save(rows,revision){if(revision!==hash(saved))throw Object.assign(new Error('Preset revision conflict'),{statusCode:409});const next=validate(rows),schema=ruleSchema(next);if(Buffer.byteLength(JSON.stringify({schema,presets:next},null,2))+1>128*1024)fail("Preset file too large");atomicWriteJsonSync(file,{schema,presets:next},{strictIO:true});saved=next;return snapshot();}};
}
module.exports={builtin,normalize,validate,openRegistry,match,ruleRevision,catalogSignature,stripSuffix,isImageZipPath,comicArchiveExtension,imageEntry,interpret,interpretLegacy,safeEntry,getActivePresets,setWorkerPresets,matchedSuffix,decodePresetText,ruleSchema};
