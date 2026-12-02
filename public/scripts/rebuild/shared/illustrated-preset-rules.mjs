const builtin=Object.freeze({id:'novelpia',name:'Novelpia',enabled:true,suffix:'_TXT+일러스트.zip',textFile:'book.txt',manifestFile:'illustrations.json',arrayField:'illustrations',offsetField:'utf16_offset',fileField:'file',availableField:'available',widthField:'width',heightField:'height',imageDir:'illustrations/',mode:'utf16',base:0});
function fail(message){throw Object.assign(new Error(message),{statusCode:400,code:'ILLUSTRATED_PRESET_INVALID'});}
function safeEntry(v){return typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=200&&!/[\\:\x00-\x1f\x7f]/u.test(v)&&v.split('/').every(p=>p&&p!=='.'&&p!=='..');}
const validPart=v=>/^[a-zA-Z0-9_-]{1,64}$/.test(v)&&!['__proto__','constructor','prototype'].includes(v);
function field(v,optional=false){if(optional&&v==='')return '';if(typeof v!=='string'||v.length>256||v.split('.').length>8||!v.split('.').every(validPart))fail('Invalid JSON field');return v;}
function atPath(value,key){if(!key)return undefined;for(const part of key.split('.')){if(!validPart(part)||!value||typeof value!=='object'||!Object.hasOwn(value,part))return undefined;value=value[part];}return value;}
const suffixValid=s=>typeof s==='string'&&s.length>4&&s.length<=100&&s.toLowerCase().endsWith('.zip')&&!/[\\/:*?"<>|\x00-\x1f]/u.test(s);
function suffixes(p){return [p.suffix,...(p.suffixAliases?p.suffixAliases.split(','):[])];}
function matchedSuffix(p,file){const name=String(file||'').toLowerCase();return suffixes(p).find(s=>name.endsWith(s.toLowerCase()))||'';}
function ruleSchema(rows){return rows.some(p=>p.encoding||p.suffixAliases||p.mode==='marker-json'||['arrayField','offsetField','fileField','availableField','widthField','heightField'].some(k=>p[k]?.includes('.')))?2:1;}
function decodePresetText(p,bytes){return new TextDecoder(p.encoding||'utf-8',{fatal:true}).decode(bytes);}
function normalize(p){
 if(!p||typeof p!=='object'||! /^[a-z0-9_-]{1,64}$/.test(p.id||''))fail('Invalid preset ID');
 if(p.id===builtin.id){if(Object.keys(p).length!==Object.keys(builtin).length||Object.keys(builtin).some(k=>p[k]!==builtin[k]))fail('Built-in preset cannot be edited; duplicate or delete it');return {...builtin};}
 const name=String(p.name||'').trim(),suffix=String(p.suffix||'');
 if(!name||name.length>100||suffix.length>100||suffix.length<=4||!suffix.toLowerCase().endsWith('.zip')||/[\\/:*?"<>|\x00-\x1f]/u.test(suffix))fail('Invalid name or ZIP suffix');
 if(!safeEntry(p.textFile)||!/\.txt$/i.test(p.textFile))fail('Invalid TXT entry');
 const encoding=p.encoding||'utf-8';if(!['utf-8','utf-16le','utf-16be','euc-kr'].includes(encoding))fail('Invalid text encoding');
 const suffixAliases=String(p.suffixAliases||'').split(',').map(x=>x.trim()).filter(Boolean);if(suffixAliases.length>8||suffixAliases.some(x=>!suffixValid(x)))fail('Invalid ZIP suffix aliases');
 const allSuffixes=[suffix,...suffixAliases];if(allSuffixes.some((x,i)=>allSuffixes.some((y,j)=>j!==i&&x.toLowerCase().endsWith(y.toLowerCase()))))fail('Overlapping ZIP suffixes');
 const mode=p.mode;if(!['utf16','codepoint','byte','line','marker','marker-json'].includes(mode))fail('Invalid coordinate mode');
 const marker=mode==='marker'||mode==='marker-json', direct=mode==='marker';
 if(mode==='byte'&&encoding!=='utf-8')fail('Byte offsets require UTF-8');
 const manifestFile=direct?'':p.manifestFile;
 if(!direct&&(!safeEntry(manifestFile)||!/\.json$/i.test(manifestFile)))fail('Invalid JSON entry');
 const imageDir=String(p.imageDir||'');if(imageDir&&(!imageDir.endsWith('/')||!safeEntry(imageDir.slice(0,-1))))fail('Invalid image directory');
 const markerPrefix=marker?String(p.markerPrefix||''):'',markerSuffix=marker?String(p.markerSuffix||''):'';
 if(marker&&(!markerPrefix||!markerSuffix||markerPrefix.length>80||markerSuffix.length>80||markerPrefix===markerSuffix))fail('Invalid marker delimiters');
 if(p.base!==0&&p.base!==1&&!marker)fail('Invalid coordinate base');
 return {id:p.id,name,enabled:p.enabled!==false,suffix,textFile:p.textFile,manifestFile,arrayField:direct?'':field(p.arrayField),offsetField:marker?'':field(p.offsetField),fileField:direct?'':field(p.fileField),availableField:direct?'':field(p.availableField||'',true),widthField:direct?'':field(p.widthField||'',true),heightField:direct?'':field(p.heightField||'',true),imageDir,mode,base:marker?0:p.base,...(marker?{markerPrefix,markerSuffix}:{}),...(mode==='marker-json'?{markerIdField:field(p.markerIdField)}:{}),...(encoding!=='utf-8'?{encoding}:{}),...(suffixAliases.length?{suffixAliases:suffixAliases.join(',')}:{})};
}
function validate(rows){if(!Array.isArray(rows)||rows.length>32)fail('Maximum 32 presets');const clean=rows.map(normalize),ids=new Set();for(const p of clean){if(ids.has(p.id))fail('Duplicate preset ID');ids.add(p.id);if(p.enabled&&clean.some(q=>q!==p&&q.enabled&&suffixes(p).some(a=>suffixes(q).some(b=>a.toLowerCase().endsWith(b.toLowerCase())||b.toLowerCase().endsWith(a.toLowerCase())))))fail('Overlapping ZIP suffixes');}return clean;}
const imageEntry=(p,name)=>safeEntry(name)&&name.startsWith(p.imageDir)&&/\.(?:webp|png|jpe?g|gif|avif)$/i.test(name);
function resolveImage(p,value,entries){if(typeof value!=='string')return '';const name=value.startsWith(p.imageDir)?value:p.imageDir+value;return imageEntry(p,name)&&entries.has(name)?name:'';}
// Convert sorted offsets in a single bounded pass. No arbitrary owner regex/code.
function convertOffsets(raw,offsets,mode){const sorted=[...new Set(offsets)].sort((a,b)=>a-b),out=new Map();let i=0,n=0,k=0;while(k<sorted.length&&i<=raw.length){while(k<sorted.length&&sorted[k]<=n){if(sorted[k]===n)out.set(sorted[k],i);k++;}if(i===raw.length)break;const cp=raw.codePointAt(i),len=cp>0xffff?2:1;if(mode==='line'){if(raw[i]==='\r'){if(raw[i+1]==='\n')i++;n++;}else if(raw[i]==='\n')n++;}else n+=mode==='byte'?(cp<=0x7f?1:cp<=0x7ff?2:cp<=0xffff?3:4):1;i+=len;}return out;}
function interpret(p,raw,manifest,entries){
 const items=[];
 if(p.mode==='marker'||p.mode==='marker-json'){
  const byId=new Map();
  if(p.mode==='marker-json'){
   const rows=atPath(manifest,p.arrayField);if(!Array.isArray(rows)||rows.length>20000)fail('Invalid illustration array');
   for(const row of rows){if(!row||p.availableField&&atPath(row,p.availableField)!==true)continue;
    const id=atPath(row,p.markerIdField),file=resolveImage(p,atPath(row,p.fileField),entries);
    if((typeof id!=='string'&&!Number.isSafeInteger(id))||!String(id).length||String(id).length>200||byId.has(String(id))||!file)fail('Invalid or duplicate marker ID');
    byId.set(String(id),{file,width:atPath(row,p.widthField),height:atPath(row,p.heightField)});
   }
  }
  let pos=0,removed=0,parts=[];while(true){const start=raw.indexOf(p.markerPrefix,pos);if(start<0)break;const end=raw.indexOf(p.markerSuffix,start+p.markerPrefix.length);if(end<0)fail('Unclosed illustration marker');const token=raw.slice(start+p.markerPrefix.length,end),item=p.mode==='marker-json'?byId.get(token):{file:resolveImage(p,token,entries)};if(!item?.file)fail('Marker image not found');if(items.length>=20000)fail('Too many illustrations');parts.push(raw.slice(pos,start));items.push({id:String(items.length),...item,offset:start-removed,index:items.length});pos=end+p.markerSuffix.length;removed+=pos-start;}parts.push(raw.slice(pos));if(!items.length)fail('No illustration markers');return {raw:parts.join(''),items};
 }
 const rows=atPath(manifest,p.arrayField);if(!Array.isArray(rows)||rows.length>20000)fail('Invalid illustration array');
 const available=rows.filter(r=>r&&(!p.availableField||atPath(r,p.availableField)===true));const offsets=available.map(r=>atPath(r,p.offsetField)-p.base).filter(n=>Number.isSafeInteger(n)&&n>=0);const map=p.mode==='utf16'?null:convertOffsets(raw,offsets,p.mode);
 for(const [index,r] of rows.entries()){if(!r||p.availableField&&atPath(r,p.availableField)!==true)continue;const n=atPath(r,p.offsetField);const offset=Number.isSafeInteger(n)?(map?map.get(n-p.base):n-p.base):undefined;const file=resolveImage(p,atPath(r,p.fileField),entries);if(!file||!Number.isSafeInteger(offset)||offset<0||offset>raw.length||offset>0&&offset<raw.length&&/[\uD800-\uDBFF]/.test(raw[offset-1])&&/[\uDC00-\uDFFF]/.test(raw[offset]))fail('Invalid illustration reference or coordinate');items.push({id:String(index),file,offset,index,width:atPath(r,p.widthField),height:atPath(r,p.heightField)});}
 return {raw,items:items.sort((a,b)=>a.offset-b.offset||a.index-b.index)};
}

function matchPreset(rows,file){const name=String(file||'').toLowerCase();return rows.find(p=>p.enabled&&matchedSuffix(p,name))||null;}
function interpretLegacy(raw,manifest,entries){
 if(manifest?.format!=='novelpia-illustrated-txt'||manifest?.version!==1||manifest?.text_file!=='book.txt'||!Array.isArray(manifest.illustrations))fail('Illustration manifest unsupported');
 if(manifest.illustrations.length>20000)fail('Too many illustrations');
 const items=manifest.illustrations.flatMap((item,index)=>{
  const offset=item?.utf16_offset;
  if(item?.available!==true||!Number.isSafeInteger(offset)||offset<0||offset>raw.length||!/^illustrations\/[a-zA-Z0-9_-]{1,100}\.(?:webp|png|jpe?g|gif|avif)$/i.test(item.file||'')||!entries.has(item.file))return [];
  if(offset>0&&offset<raw.length&&/[\uD800-\uDBFF]/.test(raw[offset-1])&&/[\uDC00-\uDFFF]/.test(raw[offset]))return [];
  return [{id:String(item.id||'').slice(0,100),file:item.file,offset,index,width:item.width,height:item.height}];
 }).sort((a,b)=>a.offset-b.offset||a.index-b.index);
 return {raw,items};
}
export {builtin,normalize,validate,imageEntry,interpret,interpretLegacy,safeEntry,matchPreset,matchedSuffix,decodePresetText,ruleSchema};
