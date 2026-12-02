import {openIllustratedZip} from './epub-zip.mjs';
import {normalize,imageEntry,interpret,interpretLegacy,matchedSuffix,decodePresetText} from '../shared/illustrated-preset-rules.mjs';
import {comicImageType,rasterSize} from '../shared/comic-source-types.mjs';
const MiB=1024**2,decoder=new TextDecoder('utf-8',{fatal:true});
// Conservative mobile budgets; never silently drop referenced images.
const TEXT_LIMIT=32*MiB,JSON_LIMIT=16*MiB,IMAGE_LIMIT=24*MiB,TOTAL_IMAGES=128*MiB;
function invalid(){return Error('Illustrated TXT ZIP has invalid or oversized entries');}
export function normalizeLocalOffsets(raw,items){
 // Local TXT staging removes leading BOM and normalizes CRLF/CR. Map all
 // placements in one pass before handing the normalized text to that store.
 const leading=/^\uFEFF*/.exec(raw)[0].length;
 let removed=leading,pos=leading;
 const placements=items.map(item=>{
  while(pos<item.offset){if(raw[pos]==='\n'&&raw[pos-1]==='\r')removed++;pos++;}
  return {...item,offset:Math.max(0,item.offset-removed)};
 });
 return {text:raw.slice(leading).replace(/\r\n?/g,'\n'),placements};
}
async function prepareIllustratedZip(file,preset,{signal}={}){
 const p=normalize(preset);if(!p.enabled||!matchedSuffix(p,file.name))throw invalid();
 const zip=await openIllustratedZip(file,name=>name===p.textFile||name===p.manifestFile||imageEntry(p,name),{signal});
 const read=async(name,limit)=>{if(!zip.sizeOf(name)||Math.max(zip.sizeOf(name),zip.packedSizeOf(name))>limit)throw invalid();return zip.read(name,limit,{signal});};
 const raw=decodePresetText(p,await read(p.textFile,TEXT_LIMIT));
 const manifest=p.manifestFile?JSON.parse(decoder.decode(await read(p.manifestFile,JSON_LIMIT))):null;
 const entries=new Set(zip.names),parsed=p.id==='novelpia'?interpretLegacy(raw,manifest,entries):interpret(p,raw,manifest,entries);
 const {text,placements}=normalizeLocalOffsets(parsed.raw,parsed.items),descriptors=[],illustrations=[],loaded=new Map();
 let bytes=0;
 for(const item of placements){
  signal?.throwIfAborted();let index=loaded.get(item.file);
  if(index===undefined){
   const mime=comicImageType(item.file)||(/\.avif$/i.test(item.file)?'image/avif':''),size=zip.sizeOf(item.file);
   if(!mime||!size||descriptors.length>=2000||bytes+size>TOTAL_IMAGES||Math.max(size,zip.packedSizeOf(item.file))>IMAGE_LIMIT)throw invalid();
   bytes+=size;index=descriptors.length;descriptors.push({file:item.file,mime,size});loaded.set(item.file,index);
  }
  illustrations.push({offset:item.offset,index});
 }
 const assetSource={sizes:descriptors.map(d=>d.size),async read(index){
  signal?.throwIfAborted();const d=descriptors[index];if(!d)throw invalid();
  const data=await read(d.file,IMAGE_LIMIT),[w,h]=rasterSize(data,d.mime);
  if(!w||!h||w>32768||h>32768||w*h>80_000_000)throw invalid();
  return new Blob([data],{type:d.mime});
 }};
 signal?.throwIfAborted();return {name:file.name.slice(0,-matchedSuffix(p,file.name).length)||file.name,text,assetSource,illustrations};
}
export async function extractIllustratedZip(file,preset,{signal}={}){
 const {name,text,assetSource,illustrations}=await prepareIllustratedZip(file,preset,{signal}),assets=[];
 for(let i=0;i<assetSource.sizes.length;i++)assets.push(await assetSource.read(i));
 return {name,text,assets,illustrations};
}
export async function importLocalIllustratedZip(file,preset,{signal,store}={}){
 // Existing injected store contract stays compatible; the actual IDB path
 // stages one validated image at a time and never retains the complete array.
 if(store){
  const {name,text,assets,illustrations}=await extractIllustratedZip(file,preset,{signal});
  return store(new File([text],name+'.txt',{type:'text/plain;charset=utf-8'}),'utf-8',{signal,assets,illustrations,relativePath:file.webkitRelativePath});
 }
 const {name,text,assetSource,illustrations}=await prepareIllustratedZip(file,preset,{signal});
 const save=(await import('./library-store.mjs')).importLocalFile;
 signal?.throwIfAborted();return save(new File([text],name+'.txt',{type:'text/plain;charset=utf-8'}),'utf-8',{signal,assetSource,illustrations,relativePath:file.webkitRelativePath});
}
