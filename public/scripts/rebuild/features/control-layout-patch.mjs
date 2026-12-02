export function mergeLayoutPatch(base={},delta={}){
 const next={...base,...delta};
 for(const kind of ['reader','library'])if(delta[kind])next[kind]={profiles:{...base[kind]?.profiles,...delta[kind].profiles}};
 return next;
}
