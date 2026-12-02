import { createState } from '../../public/scripts/rebuild/state/app-state.mjs';
import { setStorageScope } from '../../public/scripts/rebuild/core/storage.mjs';
import { libraryAccessSignature, libraryShelfQueryKey } from '../../public/scripts/rebuild/features/library-return-state.mjs';
import { loadLibraryCatalogRuntime } from '../../public/scripts/rebuild/features/library-catalog-loader.mjs';
import { loadLibraryShelfPageRuntime } from '../../public/scripts/rebuild/features/library-shelf-runtime.mjs';
import { restoreShelfScrollView } from '../../public/scripts/rebuild/features/library-shelf-scroll-view.mjs';

export class MemoryStorage {
  data=new Map(); get length(){return this.data.size;}
  key(i){return [...this.data.keys()][i]??null;}
  getItem(k){return this.data.get(String(k))??null;}
  setItem(k,v){this.data.set(String(k),String(v));}
  removeItem(k){this.data.delete(String(k));}
}
export function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};}
export async function until(check){for(let i=0;i<100;i++){if(check())return;await new Promise(resolve=>setImmediate(resolve));}throw Error('fixture condition did not settle');}
export function items(count=80){return Array.from({length:count},(_,index)=>({id:`n${5000+index}`,title:`작품 ${5000+index}`,isMultiFile:false,episodes:[],progressAliases:[`n${5000+index}`]}));}
export function makeApp({userId='return-user',width=768,source=items(),api={},state:providedState=null}={}) {
  setStorageScope(userId);
  const state=providedState || createState({profile:'library'});
  Object.assign(state,{userId,userStorageScope:userId,userAccessSnapshot:{ok:true,userId,accessVersion:4,accessSignature:`${userId}:4:all`,allNovelsAccessible:true,libraryAccessAllowed:true,libraryAccess:{mode:'all'}},
    libraryAdultPreferenceReady:true,libraryShowAdultWorks:false,libraryAdultPolicyRevision:'policy-7',libraryShelfItems:source,novels:source.slice(),novelById:new Map(source.map(n=>[n.id,n])),
    libraryShelfDroppedCount:5000,libraryShelfLoadedCount:5000+source.length,libraryShelfTotal:80000,libraryShelfCounts:{all:80000},libraryShelfNextCursor:'fixture-next',libraryShelfSnapshotRevision:'snapshot-old'});
  state.libraryShelfLoadedKey=libraryShelfQueryKey(state);state.libraryShelfAccessSignature=libraryAccessSignature(state);
  const columns=width<500?2:width<1000?3:6;
  const box={scrollTop:600,clientHeight:600,dataset:{},classList:{remove(){}},get scrollHeight(){return Math.max(600,Math.ceil(state.libraryShelfItems.length/columns)*200);},
    getBoundingClientRect:()=>({top:0,bottom:600}),querySelector:selector=>selector==='.library-shelf-grid'?{}:null,dispatchEvent(){},
    querySelectorAll(selector){if(!String(selector).includes('library-shelf-card'))return[];return state.libraryShelfItems.map((novel,index)=>({dataset:{novelId:novel.id},getBoundingClientRect:()=>({top:Math.floor(index/columns)*200-box.scrollTop,bottom:Math.floor(index/columns)*200+200-box.scrollTop})}));}
  };
  const renders=[];
  const app={profile:'library',state,api,els:{novelList:box}};
  const render=(_app,options={})=>{renders.push({source:options.source,count:state.libraryShelfItems.length,options});if(options.shelfScrollView)restoreShelfScrollView(box,options.shelfScrollView,{preferAnchor:true});};
  app.library={render:options=>render(app,options),captureScrollAnchor:()=>({key:'novel:n5009',offset:0,scrollTop:600}),
    load:options=>loadLibraryCatalogRuntime(app,options,{loadShelfPage:(target,opts)=>loadLibraryShelfPageRuntime(target,opts,{renderLibrary:render,syncLibraryChrome(){},toast(){}})})};
  return {app,box,renders};
}
