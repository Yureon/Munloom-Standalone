'use strict';

const GROUPS={publicationStatuses:['publicationStatuses','excludedPublicationStatuses'],tags:['tags','excludedTags'],folders:['folders','excludedFolders']};

function readFacetContext(value,normalize) {
  if(value==null || value==='')return normalize({});
  let context;
  try {
    if(typeof value!=='string' || value.length>65536)throw Error();
    context=JSON.parse(value);
    if(!context || typeof context!=='object' || Array.isArray(context))throw Error();
  }catch{throw Object.assign(Error('Invalid shelf facet context'),{code:'SHELF_FACET_CONTEXT_INVALID',statusCode:400});}
  const filters=context.filters && typeof context.filters==='object'?context.filters:{};
  const query=normalize({...filters,scope:context.scope,search:context.query,sort:'title',folders:filters.folderPaths || filters.folders,excludedFolders:filters.excludedFolderPaths || filters.excludedFolders});
  for(const value of Object.values(query))if(Array.isArray(value))value.sort();
  return query;
}

// Each work is described once. A work failing two independent groups cannot
// contribute to any cross-filter count; one failure contributes only to its
// own group, whose current selection is intentionally ignored.
function buildContextualShelfFacets(items,query,deps) {
  const {normalize,matches,describe,userTags,folderPrefixes,providerId,illustrated,sorted,summarize}=deps;
  const empty=normalize({}),groups=Object.entries(GROUPS).map(([key,fields])=>({key,query:{...empty,...Object.fromEntries(fields.map(field=>[field,query[field]]))},active:fields.some(field=>query[field].length)})).filter(group=>group.active);
  // Group filters do not change while counting 80k works. Avoid rebuilding
  // eleven membership Sets for every work in each active group.
  if(typeof deps.prepare==='function')for(const group of groups)group.preparedQuery=deps.prepare(group.query);
  if(typeof deps.groupMembership==='function')for(const group of groups)group.membership=deps.groupMembership(group.query);
  const maps=Object.fromEntries(['authors','categories','folders','tags','publicationStatuses','groupKinds','metadataStatuses','metadataProviderIds'].map(key=>[key,new Map()]));
  for(const value of ['complete','ongoing','illustrated'])maps.publicationStatuses.set(value,0);
  let total=0;
  const add=(key,values,maxLength=160)=>{
    const counts=maps[key];
    const count=raw=>{const value=deps.text(raw,maxLength);if(value)counts.set(value,(counts.get(value)||0)+1);};
    if(!Array.isArray(values)){count(values);return;}
    if(values.length===1){count(values[0]);return;}
    if(values.length<2)return;
    // Only multi-valued facets need per-work canonical deduplication.
    const seen=new Set();
    for(const raw of values){
      const value=deps.text(raw,maxLength),canonical=value.toLocaleLowerCase('ko-KR');
      if(!value || seen.has(canonical))continue;
      seen.add(canonical);counts.set(value,(counts.get(value)||0)+1);
    }
  };
  for(const item of items){
    let tags,loadedTags=false,failed=null,skip=false;
    for(const group of groups){
      let accepted;
      if(group.membership)accepted=group.membership(item);
      else {
        if(!loadedTags){tags=userTags(item);loadedTags=true;}
        accepted=matches(item,group.query,{userTags:tags,preparedQuery:group.preparedQuery});
      }
      if(!accepted){if(failed){skip=true;break;}failed=group.key;}
    }
    if(skip)continue;
    if(!loadedTags)tags=userTags(item);
    const derived=describe(item,{userTags:tags});
    if(!failed)total++;
    if(!failed || failed==='tags')add('tags',derived.filterTags,100);
    if(!failed || failed==='folders')add('folders',folderPrefixes(item),480);
    if(!failed || failed==='publicationStatuses'){
      add('publicationStatuses',derived.publicationStatus);
      if(illustrated(item))add('publicationStatuses','illustrated');
    }
    if(!failed){
      add('authors',derived.author);add('categories',derived.categories);add('groupKinds',derived.groupKind);
      const metadata=item?.metadata && typeof item.metadata==='object'?item.metadata:null;
      add('metadataStatuses',metadata?'applied':'missing');if(metadata)add('metadataProviderIds',providerId(metadata));
    }
  }
  const entries=Object.fromEntries(Object.entries(maps).map(([key,map])=>[key,sorted(map)]));
  return {total,facetBundle:{facets:{authors:entries.authors.slice(0,120),categories:entries.categories.slice(0,160),folders:entries.folders.slice(0,500),tags:entries.tags.slice(0,500),publicationStatuses:entries.publicationStatuses,groupKinds:entries.groupKinds,metadataStatuses:entries.metadataStatuses,metadataProviderIds:entries.metadataProviderIds.slice(0,64)},facetEntries:{authors:entries.authors,categories:entries.categories,metadataProviderIds:entries.metadataProviderIds,folderPaths:entries.folders},tagEntries:entries.tags,folderEntries:entries.folders,tagDistribution:summarize(entries.tags)}};
}

module.exports={GROUPS,readFacetContext,buildContextualShelfFacets};
