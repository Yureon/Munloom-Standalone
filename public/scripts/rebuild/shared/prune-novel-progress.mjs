export function positionBelongsToNovel(key,id,knownIds=[id]){
  const candidates=[...knownIds].filter(value=>key.startsWith(`pos-${value}-`)).sort((a,b)=>b.length-a.length);
  return candidates[0]===id;
}
export function pruneNovelProgress(progress,id){
  const next={...progress,byNovel:{...progress.byNovel},readMeta:{...progress.readMeta},positions:{...progress.positions}};
  const known=new Set([id,...Object.keys(next.byNovel),...Object.values(next.readMeta).map(item=>item?.novelId).filter(Boolean)]);
  delete next.byNovel[id];if(next.lastRead?.novelId===id)next.lastRead=null;
  for(const [key,item]of Object.entries(next.readMeta))if(item?.novelId===id)delete next.readMeta[key];
  for(const key of Object.keys(next.positions))if(positionBelongsToNovel(key,id,known))delete next.positions[key];
  if(progress.workAnchors){const referenced=new Set([...Object.values(next.byNovel),...Object.values(next.readMeta)].map(item=>item?.workKey).filter(Boolean));next.workAnchors=Object.fromEntries(Object.entries(progress.workAnchors).filter(([key,item])=>item?.novelId!==id||referenced.has(key)));}
  return next;
}
