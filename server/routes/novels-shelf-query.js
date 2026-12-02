'use strict';

const {match:matchPreset}=require('../services/illustrated-presets');
const {createShelfFacetIndex}=require('../services/library-shelf-facet-index');
const {set:bitmapSet,clear:bitmapClear}=require('../services/library-shelf-bitmap');
const {normalizeMetadataProviderId,metadataProviderIdFromApplied}=require('../services/metadata-filter-service');
const {shelfIndexDelta}=require('../services/library-shelf-index-revision');
const { buildShelfTitleIndex } = require('./novels-shelf-title-index');

const NOVELS_SHELF_QUERY_HELPERS_PASS = 'v838-novels-shelf-query-helpers-pass';

const { normalizeQueryListWith,normalizeFolderFacetPathWith,folderFacetPrefixesWith } = require('./novels-shelf-query-normalization');

function createNovelsShelfQueryHelpers(options = {}) {
  const {
    normalizeFacetText, shelfText, shelfPublicationStatus, shelfCategories, shelfFilterTags, shelfGroupKind,
    getMetadataCollectionState = () => ({ failed:false, review:false }), getMetadataCollectionRevision = () => '',
    metadataProviderMatchesFilter, variantIdsForNovel, userTagsForNovel, createUserTagContext, getSharedStateForAuth,
    buildShelfStateRevisions, shelfSearchIndex, getShelfSelectionMembership, stableHash, selectionSnapshotPass,
    getShelfSelectionSnapshotCache, setShelfSelectionSnapshotCache
  } = options;
  const required = { normalizeFacetText, shelfText, shelfPublicationStatus, shelfCategories, shelfFilterTags, shelfGroupKind,
    metadataProviderMatchesFilter, variantIdsForNovel, userTagsForNovel, createUserTagContext, getSharedStateForAuth,
    buildShelfStateRevisions, shelfSearchIndex, getShelfSelectionMembership, stableHash, getShelfSelectionSnapshotCache,
    setShelfSelectionSnapshotCache };
  for (const [name, value] of Object.entries(required)) {
    const valid = name === 'shelfSearchIndex'
      ? value && typeof value.filterBase === 'function' && typeof value.mergeAliasIds === 'function'
      : typeof value === 'function';
    if (!valid) throw new Error(`novels shelf query helper dependency missing: ${name}`);
  }
  const normalizeQueryList = (value, maxItems = 24, maxLength = 160) => normalizeQueryListWith(normalizeFacetText, value, maxItems, maxLength);
  const normalizeFolderFacetPath = value => normalizeFolderFacetPathWith(normalizeFacetText, value);

  const hasIllustration = novel => novel?.hasIllustrations === true
      || !!matchPreset(novel?.singlePath)
      || !!novel?.variants?.some(variant => !!matchPreset(variant?.relativePath));
  const facetIndex=createShelfFacetIndex((name,novel)=>{
    switch(name) {
      case 'publication':return [shelfPublicationStatus(novel)];
      case 'illustrated':return hasIllustration(novel)?['illustrated']:[];
      case 'authors':return [normalizeFacetText(novel?.author,160)];
      case 'categories':return shelfCategories(novel);
      case 'tags':return shelfFilterTags(novel,null);
      case 'groupKinds':return [shelfGroupKind(novel)];
      case 'metadata':return [novel?.metadata && typeof novel.metadata==='object'?'applied':'missing'];
      case 'providers':return [metadataProviderIdFromApplied(novel?.metadata && typeof novel.metadata==='object'?novel.metadata:null)];
      case 'folders': {
        const folder=normalizeFolderFacetPath(novel?.categoryPath);if(!folder)return [];
        const prefixes=[folder];let cursor=folder.length;
        while(cursor>0){const split=folder.lastIndexOf('/',cursor-1);if(split<0)break;prefixes.push(folder.slice(0,split));cursor=split;}
        return prefixes;
      }
      default:return [];
    }
  },{enabled:options.indexedFacets===true,getMetadataChanges:options.getMetadataChanges});
  function buildIndexedFacetMask(items,query,userTagContext,revision) {
    const clauses=[];let residual=false;
    const add=(name,values,exclude=false)=>{if(values.length)clauses.push({name,values,exclude});};
    add('publication',query.publicationStatuses.filter(v=>v!=='illustrated'));
    if(query.publicationStatuses.includes('illustrated'))add('illustrated',['illustrated']);
    add('publication',query.excludedPublicationStatuses.filter(v=>v!=='illustrated'),true);
    if(query.excludedPublicationStatuses.includes('illustrated'))add('illustrated',['illustrated'],true);
    for(const name of ['authors','categories','groupKinds','folders'])add(name,query[name]);
    add('folders',query.excludedFolders,true);
    // User tags precede static tags in the case-insensitive de-duplication and
    // per-source caps. Never assume they are a simple union with static tags.
    if(query.tags.length||query.excludedTags.length) {
      const assignedIds=userTagContext?.definitions?.size?Object.keys(userTagContext.assignments||{}):[];
      if(!assignedIds.length){add('tags',query.tags);add('tags',query.excludedTags,true);}
      else {
        const rows=facetIndex.assignedRows(items,String(revision||''),assignedIds,variantIdsForNovel);
        if(!rows)residual=true;
        else {
          const overrides=Array.from(rows,row=>[row,shelfFilterTags(items[row],userTagsForNovel(userTagContext,items[row]))]);
          for(const [values,exclude] of [[query.tags,false],[query.excludedTags,true]])if(values.length) {
            const requested=new Set(values);
            clauses.push({name:'tags',values,exclude,correct:mask=>{
              for(const [row,tags] of overrides)(tags.some(tag=>requested.has(tag))?bitmapSet:bitmapClear)(mask,row);
              return overrides.length;
            }});
          }
        }
      }
    }
    if(query.metadataStatuses.some(v=>v==='failed'||v==='review'))residual=true;
    else add('metadata',query.metadataStatuses);
    add('providers',query.metadataProviderIds.map(normalizeMetadataProviderId).filter(Boolean));
    const result=facetIndex.buildMask(items,String(revision||''),clauses);
    if(result && residual)result.complete=false;
    return result;
  }
  function getIndexedFacetMembership(items,query,userTagContext,revision) {
    const mask=buildIndexedFacetMask(items,query,userTagContext,revision);
    return mask?.complete?mask.contains:null;
  }

  function normalizeShelfQuery(query = {}) {
    const scope = ['all', 'favorites', 'recent'].includes(String(query.scope || '')) ? String(query.scope) : 'all';
    const search = String(query.search || query.q || query.query || '').trim().toLocaleLowerCase('ko-KR').slice(0, 160);
    const sort = ['title', 'recent', 'random'].includes(String(query.sort || '')) ? String(query.sort) : (scope === 'recent' ? 'recent' : 'title');
    const focusNovelId = String(query.focusNovelId || query.focus || '').trim();
    const randomSeed = shelfText(query.randomSeed || '', 48).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    const collectionFilter = normalizeQueryList(query.metadataStatuses || query.metadataStatus || query.metadata, 4, 16).some(value => value === 'failed' || value === 'review');
    return { scope, search, sort, randomSeed, focusNovelId,
      ...(collectionFilter ? { metadataCollectionRevision:String(getMetadataCollectionRevision()) } : {}),
      publicationStatuses:normalizeQueryList(query.publicationStatuses || query.status, 4, 32).filter(value => ['complete', 'ongoing', 'illustrated'].includes(value)),
      authors:normalizeQueryList(query.authors || query.author, 24, 160), categories:normalizeQueryList(query.categories || query.category, 24, 120),
      tags:normalizeQueryList(query.tags || query.tag, 40, 100),
      groupKinds:normalizeQueryList(query.groupKinds || query.group, 8, 32).filter(value => ['single', 'series', 'sequence', 'variants'].includes(value)),
      metadataStatuses:normalizeQueryList(query.metadataStatuses || query.metadataStatus || query.metadata, 4, 16).filter(value => ['applied', 'missing', 'failed', 'review'].includes(value)),
      metadataProviderIds:normalizeQueryList(query.metadataProviderIds || query.metadataProvider || query.provider, 24, 120),
      excludedPublicationStatuses:normalizeQueryList(query.excludedPublicationStatuses || query.excludeStatus, 4, 32).filter(value => ['complete', 'ongoing', 'illustrated'].includes(value)),
      excludedTags:normalizeQueryList(query.excludedTags || query.excludeTag, 40, 100),
      excludedFolders:normalizeQueryList(query.excludedFolders || query.excludeFolder, 24, 480).map(normalizeFolderFacetPath).filter(Boolean),
      folders:normalizeQueryList(query.folders || query.folder, 24, 480).map(normalizeFolderFacetPath).filter(Boolean) };
  }
  // Compile facet membership once per request, not once for each of 80k works.
  // Never attach a Set to the serialized query: snapshot keys must stay stable.
  function prepareShelfFacetQuery(query) {
    const set = name => new Set(query[name] || []);
    const publication = set('publicationStatuses');
    const excludedPublication = set('excludedPublicationStatuses');
    const metadata = set('metadataStatuses');
    return {
      publication, excludedPublication, authors:set('authors'), categories:set('categories'),
      tags:set('tags'), excludedTags:set('excludedTags'), groupKinds:set('groupKinds'),
      metadata, folders:set('folders'), excludedFolders:set('excludedFolders'),
      hasRegularPublication:publication.has('complete') || publication.has('ongoing'),
      needsIllustrations:publication.has('illustrated') || excludedPublication.has('illustrated'),
      needsCollection:metadata.has('failed') || metadata.has('review')
    };
  }
  function matchesFolderScope(folderPath, requested) {
    if (!folderPath || !requested.size) return false;
    if (requested.has(folderPath)) return true;
    let cursor=folderPath.length;
    while (cursor > 0) {
      const split=folderPath.lastIndexOf('/',cursor - 1);
      if (split < 0) break;
      if (requested.has(folderPath.slice(0,split))) return true;
      cursor=split;
    }
    return false;
  }
  function matchesShelfFacets(novel, query, options = {}) {
    const compiled=options.preparedQuery || prepareShelfFacetQuery(query);
    const hasIllustrations = compiled.needsIllustrations && hasIllustration(novel);
    if (compiled.excludedPublication.size && compiled.excludedPublication.has(shelfPublicationStatus(novel))) return false;
    if (compiled.excludedPublication.has('illustrated') && hasIllustrations) return false;
    const filterTags = query.tags.length || query.excludedTags.length ? shelfFilterTags(novel, options.userTags) : [];
    if (compiled.excludedTags.size && filterTags.some(value => compiled.excludedTags.has(value))) return false;
    const folderPath = query.folders.length || query.excludedFolders.length ? normalizeFolderFacetPath(novel && novel.categoryPath) : '';
    if (matchesFolderScope(folderPath,compiled.excludedFolders)) return false;
    if (compiled.hasRegularPublication && !compiled.publication.has(shelfPublicationStatus(novel))) return false;
    if (compiled.publication.has('illustrated') && !hasIllustrations) return false;
    if (compiled.authors.size && !compiled.authors.has(normalizeFacetText(novel && novel.author, 160))) return false;
    if (compiled.categories.size && !shelfCategories(novel).some(value => compiled.categories.has(value))) return false;
    if (compiled.tags.size && !filterTags.some(value => compiled.tags.has(value))) return false;
    if (compiled.groupKinds.size && !compiled.groupKinds.has(shelfGroupKind(novel))) return false;
    const metadata = novel && novel.metadata && typeof novel.metadata === 'object' ? novel.metadata : null;
    const hasMetadata = !!metadata;
    if (query.metadataStatuses.length) {
      const collection = compiled.needsCollection ? getMetadataCollectionState(novel) : {};
      if (!query.metadataStatuses.some(value => value === 'applied' ? hasMetadata : value === 'missing' ? !hasMetadata : collection[value] === true)) return false;
    }
    if (!metadataProviderMatchesFilter(metadata, query.metadataProviderIds)) return false;
    if (compiled.folders.size && !matchesFolderScope(folderPath,compiled.folders)) return false;
    return true;
  }
  function shelfSearchValueMatches(value, search, maxLength = 4000) {
    const raw = String(value || '').slice(0, Math.max(0, Number(maxLength) || 0));
    if (!raw) return false;
    if (raw.includes(search)) return true;
    return raw.toLocaleLowerCase('ko-KR').replace(/\s+/g, ' ').includes(search);
  }
  function userTagSearchAliasIds(context = {}, search = '') {
    if (!search) return new Set();
    const definitions = context.definitions instanceof Map ? context.definitions : new Map();
    const assignments = context.assignments && typeof context.assignments === 'object' && !Array.isArray(context.assignments) ? context.assignments : {};
    const matchingKeys = new Set();
    for (const [key, value] of definitions) if (shelfSearchValueMatches(value, search, 100)) matchingKeys.add(String(key || ''));
    if (!matchingKeys.size) return new Set();
    const aliases = new Set();
    for (const [novelId, values] of Object.entries(assignments)) for (const value of Array.isArray(values) ? values : []) {
      const key = normalizeFacetText(value, 40).toLocaleLowerCase('ko-KR');
      if (!matchingKeys.has(key)) continue;
      aliases.add(String(novelId || '')); break;
    }
    return aliases;
  }
  function selectShelfNovels(filtered, auth, query = {}, selectionOptions = {}) {
    const normalizedQuery = normalizeShelfQuery(query); const { scope, search, sort, focusNovelId } = normalizedQuery;
    const shared = selectionOptions.shared || getSharedStateForAuth(auth);
    const stateRevisions = selectionOptions.stateRevisions || buildShelfStateRevisions(shared);
    const userTagContext = selectionOptions.userTagContext || createUserTagContext(shared);
    const membership = getShelfSelectionMembership(filtered, shared, stateRevisions);
    const isFavoriteNovel = novel => variantIdsForNovel(novel).some(id => membership.favoriteIds.has(id));
    // Recent scope sorts many times; memoize each work's variant-derived rank
    // only for this request. Never retain membership data across accounts.
    const recentRanks = scope === 'recent' && sort === 'recent' ? new WeakMap() : null;
    const recentRankForNovel = novel => {
      if (recentRanks?.has(novel)) return recentRanks.get(novel);
      let rank = Number.MAX_SAFE_INTEGER;
      for (const id of variantIdsForNovel(novel)) rank = Math.min(rank, membership.recentOrder.get(id) ?? Number.MAX_SAFE_INTEGER);
      recentRanks?.set(novel, rank);
      return rank;
    };
    const isRecentNovel = novel => recentRankForNovel(novel) !== Number.MAX_SAFE_INTEGER;
    const titleCatalog = sort === 'title' && Array.isArray(selectionOptions.titleCatalog) ? selectionOptions.titleCatalog : null;
    const catalog = titleCatalog || filtered;
    const indexRevision=String(selectionOptions.searchRevision || '');
    let items = catalog; const needsUserTagDecoration = !!search || normalizedQuery.tags.length > 0 || normalizedQuery.excludedTags.length > 0;
    if (search) { const searchRevision = String(selectionOptions.searchRevision || ''); const baseMatches = shelfSearchIndex.filterBase(items, search, { revision:searchRevision });
      items = shelfSearchIndex.mergeAliasIds(items, baseMatches, userTagSearchAliasIds(userTagContext, search), { revision:searchRevision }); }
    if (scope === 'favorites') items = items.filter(isFavoriteNovel); if (scope === 'recent') items = items.filter(isRecentNovel);
    if (normalizedQuery.publicationStatuses.length || normalizedQuery.authors.length || normalizedQuery.categories.length || normalizedQuery.tags.length || normalizedQuery.groupKinds.length || normalizedQuery.metadataStatuses.length || normalizedQuery.metadataProviderIds.length || normalizedQuery.folders.length || normalizedQuery.excludedPublicationStatuses.length || normalizedQuery.excludedTags.length || normalizedQuery.excludedFolders.length) {
      const indexed=items.length>=128?buildIndexedFacetMask(catalog,normalizedQuery,userTagContext,indexRevision):null;
      if(indexed)items=indexed.filter(items);
      const preparedQuery=prepareShelfFacetQuery(normalizedQuery);
      if(!indexed?.complete)items = items.filter(novel => matchesShelfFacets(novel, normalizedQuery, { preparedQuery, userTags:needsUserTagDecoration && (normalizedQuery.tags.length || normalizedQuery.excludedTags.length) ? userTagsForNovel(userTagContext, novel) : null })); }
    if (sort === 'recent') {
      const compare=(a,b)=>(scope === 'recent' ? recentRankForNovel(a)-recentRankForNovel(b) : (Number(b.modifiedAt)||0)-(Number(a.modifiedAt)||0)) || String(a.id||'').localeCompare(String(b.id||''));
      items=(scope==='recent'?null:facetIndex.sortRecent(catalog,indexRevision,items,compare)) || items.slice().sort(compare);
    }
    else if (sort === 'random') {
      // A fixed per-query seed keeps cursor pages and cached selection snapshots stable.
      const seed = normalizedQuery.randomSeed || 'default';
      items = items.map(item => ({ item, rank:stableHash(`${seed}:${String(item.id || '')}`) }))
        .sort((a,b)=>a.rank.localeCompare(b.rank) || String(a.item.id||'').localeCompare(String(b.item.id||'')))
        .map(entry => entry.item);
    } else if (!titleCatalog) items = items.slice().sort((a,b)=>{
      const c=String(a.title||'').localeCompare(String(b.title||''),'ko',{numeric:true,sensitivity:'base'}); return c || String(a.categoryPath||'').localeCompare(String(b.categoryPath||''),'ko',{numeric:true,sensitivity:'base'}); });
    const focusIndex = focusNovelId ? items.findIndex(novel => variantIdsForNovel(novel).includes(focusNovelId)) : -1;
    return { items, scope, sort, search, favoriteCount:membership.favoriteCount, recentCount:membership.recentCount, shared, stateRevisions, userTagContext, focusNovelId, focusIndex, filters:normalizedQuery };
  }
  function shelfSelectionSnapshotKey(revisionBundle, normalizedQuery, stateRevisions) { return stableHash({ pass:selectionSnapshotPass,
    snapshotRevision:String(revisionBundle && (revisionBundle.selectionScope || revisionBundle.snapshotRevision) || ''), favoritesRevision:String(stateRevisions && stateRevisions.favorites || ''),
    recentsRevision:String(stateRevisions && stateRevisions.recents || ''), treeRevision:String(stateRevisions && stateRevisions.tree || ''), query:normalizedQuery || {} }); }
  const selectionMetrics={builds:0,hits:0,metadataReuses:0};
  function canReuseSelection(query,from,to) {
    // Collection state can change independently of applied metadata. Its
    // generation is not covered by the display journal.
    if(query.metadataCollectionRevision != null || query.metadataStatuses?.some(v=>v==='failed'||v==='review'))return false;
    const delta=shelfIndexDelta(options.getMetadataChanges,from,to);
    if(!delta)return false;
    if(query.search && delta.searchIds.size)return false;
    if((query.tags?.length || query.excludedTags?.length) && delta.dimensions.has('tags'))return false;
    if((query.publicationStatuses?.length || query.excludedPublicationStatuses?.length) && delta.dimensions.has('publication'))return false;
    if(query.metadataStatuses?.length && delta.dimensions.has('metadata'))return false;
    if(query.metadataProviderIds?.length && delta.dimensions.has('providers'))return false;
    return true;
  }
  function getOrBuildShelfSelectionSnapshot(presentation, auth, normalizedQuery, opts = {}) {
    const bundle=opts.revisionBundle || {};
    // Selection/token routes may await a newer presentation. Do not cache a
    // mismatched generation under the requested scope (nor index it as old).
    const revision=String(presentation.metadataRevision ?? bundle.metadataRevision ?? '');
    const mismatched=['metadataRevision','fingerprintRevision','preferenceRevision'].some(key=>presentation[key]!=null && String(presentation[key])!==String(bundle[key]));
    const collection=normalizedQuery.metadataCollectionRevision != null || normalizedQuery.metadataStatuses?.some(v=>v==='failed'||v==='review');
    const effective=mismatched?{...bundle,selectionScope:null,snapshotRevision:stableHash([bundle.snapshotRevision,presentation.metadataRevision,presentation.fingerprintRevision,presentation.preferenceRevision])}:collection?{...bundle,selectionScope:null}:bundle;
    const cacheKey=shelfSelectionSnapshotKey(effective,normalizedQuery,opts.stateRevisions);
    const cached=getShelfSelectionSnapshotCache(cacheKey);
    // Weak identity avoids retaining an extra full catalog for small selections.
    // A regroup replaces the array; display-only patches mutate existing rows.
    if(cached?.catalog?.deref()===presentation.items && (cached.metadataRevision===revision || (effective.selectionScope && canReuseSelection(normalizedQuery,cached.metadataRevision,revision)))) {
      if(cached.metadataRevision!==revision){cached.metadataRevision=revision;selectionMetrics.metadataReuses++;}
      else selectionMetrics.hits++;
      return {...cached,cacheKey,cacheHit:true};
    }
    selectionMetrics.builds++;
    const selected=selectShelfNovels(presentation.items,auth,normalizedQuery,{shared:opts.shared,stateRevisions:opts.stateRevisions,titleCatalog:presentation.items,searchRevision:revision});
    // A page boundary depends on the ordered work ids. Metadata, reading state,
    // or sample revisions alone must not invalidate an unchanged list.
    const orderRevision=stableHash({pass:'v990-shelf-order-revision-pass',ids:selected.items.map(item=>{const ids=variantIdsForNovel(item);return ids.length>1?[String(item.id||''),ids.slice().sort()]:String(item.id||'');})});
    // Only the tag context is needed to decorate cached pages. Avoid retaining
    // the entire account snapshot (progress, bookmarks, preferences, etc.).
    delete selected.shared;
    selected.titleIndex = selected.sort === 'title' ? buildShelfTitleIndex(selected.items) : [];
    const entry={selected,orderRevision,createdAt:Date.now(),catalog:new WeakRef(presentation.items),metadataRevision:revision}; setShelfSelectionSnapshotCache(cacheKey,entry); return{...entry,cacheKey,cacheHit:false}; }
  return { pass:NOVELS_SHELF_QUERY_HELPERS_PASS, normalizeShelfQuery, prepareShelfFacetQuery, matchesShelfFacets, selectShelfNovels, getOrBuildShelfSelectionSnapshot, getIndexedFacetMembership, getShelfFacetIndexStatus:facetIndex.getStatus, getShelfSelectionReuseStatus:()=>({...selectionMetrics}) };
}
module.exports={NOVELS_SHELF_QUERY_HELPERS_PASS,normalizeQueryListWith,normalizeFolderFacetPathWith,folderFacetPrefixesWith,createNovelsShelfQueryHelpers};
