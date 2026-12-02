'use strict';
const {createInvertedIndex,BUCKETS,MAX_BYTES}=require('./library-shelf-inverted-index');
const {performance}=require('node:perf_hooks');
const {shelfIndexDelta}=require('./library-shelf-index-revision');

const LIBRARY_SHELF_SEARCH_INDEX_PASS = 'v834-library-shelf-search-index-pass';
const LIBRARY_SHELF_SEARCH_MEMORY_BUDGET_PASS = 'v844-library-shelf-search-memory-budget-pass';
const LIBRARY_SHELF_SEARCH_PROBE_PASS = 'v847-library-shelf-search-probe-pass';
const SEARCH_HAYSTACK_TOTAL_MAX_CHARS = 4096;
const SEARCH_LONG_TEXT_SNIPPET_MAX_CHARS = 512;
const SEARCH_EXTENDED_FIELD_MAX_CHARS = 4000;

function bounded(value, fallback, min, max) {
  const parsed = Number(value);
  return Math.max(min, Math.min(max, Number.isFinite(parsed) ? Math.floor(parsed) : fallback));
}

function normalizeSearchValue(value, maxLength = 4000) {
  return String(value || '')
    .slice(0, Math.max(0, Number(maxLength) || 0))
    .toLocaleLowerCase('ko-KR')
    .replace(/\s+/gu, ' ');
}

function pushBoundedSearchPart(parts, seen, value, maxLength, remainingRef) {
  if (remainingRef.value <= 0) return;
  const text = normalizeSearchValue(value, Math.min(maxLength, remainingRef.value));
  if (!text || seen.has(text)) return;
  seen.add(text);
  parts.push(text);
  remainingRef.value -= text.length + 1;
}

function pushPreNormalizedSearchPart(parts, seen, value, maxLength, remainingRef) {
  if (remainingRef.value <= 0) return;
  const text = String(value || '').slice(0, Math.min(maxLength, remainingRef.value));
  if (!text || seen.has(text)) return;
  seen.add(text);
  parts.push(text);
  remainingRef.value -= text.length + 1;
}

function buildSearchHaystack(novel) {
  const parts = [];
  const seen = new Set();
  const remaining = { value:SEARCH_HAYSTACK_TOTAL_MAX_CHARS };
  // shelfSearchKey is produced by the library/variant layer already lower-cased
  // and whitespace-compacted. Reusing it directly avoids repeating expensive
  // locale normalization for the largest core field on every search catalog build.
  const shelfSearchKey = String(novel && novel.shelfSearchKey || '');
  if (shelfSearchKey) pushPreNormalizedSearchPart(parts, seen, shelfSearchKey, 3000, remaining);
  const coreValues = [
    novel && novel.title,
    novel && novel.author,
    ...(Array.isArray(novel && novel.tags) ? novel.tags : []),
    ...(Array.isArray(novel && novel.genres) ? novel.genres : [])
  ];
  if (!shelfSearchKey) {
    coreValues.push(novel && novel.categoryPath, ...(Array.isArray(novel && novel.category) ? novel.category : []));
  }
  for (const value of coreValues) pushBoundedSearchPart(parts, seen, value, 1000, remaining);
  // Long description/synopsis text is intentionally excluded from the resident
  // haystack. Exact coverage is preserved by the on-demand extended scan below,
  // while avoiding duplicate normalized copies for every library item.
  return parts.join('\u0000');
}

function buildExtendedSearchProbes(search, maxProbes = 4) {
  const query = String(search || '');
  const runs = [];
  let current = '';
  for (const char of Array.from(query)) {
    const invariant = !!char
      && !/\s/u.test(char)
      && char.toLocaleLowerCase('ko-KR') === char
      && char.toLocaleUpperCase('ko-KR') === char;
    if (invariant) {
      current += char;
      continue;
    }
    if (current) runs.push(current);
    current = '';
  }
  if (current) runs.push(current);
  // Longer invariant runs (Hangul, numbers, CJK, punctuation) are much more
  // selective than single-character probes and are still no-false-negative:
  // lower-casing/whitespace folding cannot synthesize a missing invariant run.
  const ordered = Array.from(new Set(runs.filter(Boolean))).sort((a, b) => b.length - a.length);
  const probes = ordered.slice(0, Math.max(0, Number(maxProbes) || 0));
  if (probes.length >= maxProbes) return probes;
  const seen = new Set(probes);
  for (let index = query.length - 1; index >= 0 && probes.length < maxProbes; index -= 1) {
    const char = query[index];
    if (!char || /\s/u.test(char) || seen.has(char)) continue;
    if (char.toLocaleLowerCase('ko-KR') !== char || char.toLocaleUpperCase('ko-KR') !== char) continue;
    seen.add(char);
    probes.push(char);
  }
  return probes;
}

function extendedSearchMayMatch(novel, probes) {
  if (!Array.isArray(probes) || !probes.length) return true;
  const description = String(novel && novel.description || '');
  const synopsis = String(novel && novel.synopsis || '');
  for (const probe of probes) {
    if (!description.includes(probe) && !synopsis.includes(probe)) return false;
  }
  return true;
}

function buildExtendedSearchText(novel) {
  const values = [novel && novel.description, novel && novel.synopsis];
  const normalized = [];
  const seen = new Set();
  for (const value of values) {
    const text = normalizeSearchValue(value, SEARCH_EXTENDED_FIELD_MAX_CHARS);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    normalized.push(text);
  }
  return normalized.join('\u0000');
}

function createLibraryShelfSearchIndex(options = {}) {
  const getAliases = typeof options.getAliases === 'function'
    ? options.getAliases
    : (novel => [String(novel && novel.id || '')].filter(Boolean));
  const maxQueriesPerCatalog = bounded(options.maxQueriesPerCatalog, 12, 2, 64);
  const catalogs = new WeakMap();
  const maxCatalogs = bounded(options.maxCatalogs, 2, 1, 8);
  const maxQueryRefs = bounded(options.maxQueryRefs, 320000, 1, 4000000);
  const maxCatalogRows = bounded(options.maxCatalogRows, 240000, 1, 1000000);
  const invertedOptions = options.invertedOptions;
  // Weak LRU: do not pin presentations that have been released by the caller.
  const resident = new Set();
  // Multiple small access-scoped tables may coexist, but their total binary
  // allocation must not exceed the former single-table budget.
  const invertedResident=new Set();
  const maxInvertedBytes=bounded(options.maxInvertedBytes,MAX_BYTES,1,MAX_BYTES);
  const invertedEnabled = options.invertedEnabled !== false && process.env.LIBRARY_SHELF_INVERTED_INDEX !== '0';
  const metrics = {
    catalogBuilds:0,
    haystackBuilds:0,
    queries:0,
    queryCacheHits:0,
    prefixReuseHits:0,
    scannedItems:0,
    aliasIndexBuilds:0, catalogEvictions:0, invertedEvictions:0, queryEvictions:0, queryOversizeBypasses:0, revisionReuses:0, refreshedHaystacks:0,
    extendedTextScans:0,
    extendedTextProbeRejects:0,
    extendedTextHits:0, invertedBuilds:0, invertedIndexedItems:0, invertedCandidates:0, invertedQueries:0, invertedBytes:0, invertedChars:0, invertedBuildMsTotal:0, invertedBuildMsMax:0
  };

  function createCatalog(items, revision) {
    const list = Array.isArray(items) ? items : [];
    const catalog = {
      revision:String(revision || ''),
      items:list,
      size:list.length,
      coldQueries:0, inverted:null,
      haystacks:list.map(item => {
        metrics.haystackBuilds += 1;
        return buildSearchHaystack(item);
      }),
      positions:null,
      queryCache:new Map(), queryRefs:0,
      aliasIndex:null
    };
    metrics.catalogBuilds += 1;
    catalogs.set(list, catalog);
    return catalog;
  }

  function releaseCatalog(catalog) {
    if (catalogs.get(catalog.items) === catalog) catalogs.delete(catalog.items);
    dropInverted(catalog);catalog.queryCache.clear();catalog.queryRefs=0;
    catalog.aliasIndex=null;catalog.positions=null;catalog.haystacks=[];
    resident.delete(catalog.ref);
  }
  function touchCatalog(catalog) {
    if (!catalog.ref) catalog.ref=new WeakRef(catalog);
    resident.delete(catalog.ref);resident.add(catalog.ref);
    let rows=0;
    for(const ref of resident){const entry=ref.deref();if(!entry)resident.delete(ref);else rows+=entry.size;}
    while(resident.size>1&&(resident.size>maxCatalogs||rows>maxCatalogRows)){
      const oldest=resident.values().next().value.deref();
      if(!oldest) {resident.delete(resident.values().next().value);continue;}
      rows-=oldest.size;releaseCatalog(oldest);metrics.catalogEvictions++;
    }
  }
  function liveInvertedBytes() {
    let bytes=0;
    for(const ref of invertedResident){const entry=ref.deref();if(!entry?.inverted)invertedResident.delete(ref);else bytes+=entry.inverted.bytes;}
    metrics.invertedBytes=bytes;return bytes;
  }
  function dropInverted(catalog) {
    catalog.inverted=null;invertedResident.delete(catalog.ref);liveInvertedBytes();
    if(!invertedResident.size)metrics.invertedIndexedItems=0;
  }
  function ensureInverted(catalog,config) {
    if(catalog.inverted){invertedResident.delete(catalog.ref);invertedResident.add(catalog.ref);return catalog.inverted;}
    const bytes=Math.ceil(catalog.size/32)*BUCKETS*4;
    if(!bytes||bytes>maxInvertedBytes||bytes>(config?.maxBytes??MAX_BYTES))return null;
    let total=liveInvertedBytes();
    while(total+bytes>maxInvertedBytes&&invertedResident.size){
      const ref=invertedResident.values().next().value;
      const entry=ref.deref();
      if(entry?.inverted){total-=entry.inverted.bytes;entry.inverted=null;metrics.invertedEvictions++;}
      invertedResident.delete(ref);
    }
    catalog.inverted=createInvertedIndex(catalog.size,config);
    if(catalog.inverted){invertedResident.add(catalog.ref);metrics.invertedBuilds++;}
    liveInvertedBytes();return catalog.inverted;
  }
  function getCatalog(items, revision = '') {
    const list = Array.isArray(items) ? items : [];
    let current = catalogs.get(list);
    const token = String(revision || '');
    if(current && current.size===list.length && current.revision!==token){
      const delta=shelfIndexDelta(options.getMetadataChanges,current.revision,token);
      if(delta){
        let refreshed=0;
        if(delta.searchIds.size){
          for(let i=0;i<list.length;i++)if(delta.searchIds.has(String(list[i]?.id||''))){
            current.haystacks[i]=buildSearchHaystack(list[i]);refreshed++;
          }
        }
        if(refreshed){
          current.queryCache.clear();current.queryRefs=0;dropInverted(current);current.coldQueries=0;
          metrics.haystackBuilds+=refreshed;metrics.refreshedHaystacks+=refreshed;
        }
        current.revision=token;metrics.revisionReuses++;
      }
    }
    if (!current || current.revision !== token || current.size !== list.length) {
      if(current)releaseCatalog(current);
      current=createCatalog(list,token);
    }
    touchCatalog(current);
    return current;
  }

  function touchQueryCache(catalog, key, value) {
    const old=catalog.queryCache.get(key);
    if(old){catalog.queryCache.delete(key);catalog.queryRefs-=old.indexes.length+old.items.length;}
    const refs=value.indexes.length+value.items.length;
    if(refs>maxQueryRefs){metrics.queryOversizeBypasses++;return;}
    catalog.queryCache.set(key,value);catalog.queryRefs+=refs;
    while(catalog.queryCache.size>maxQueriesPerCatalog||catalog.queryRefs>maxQueryRefs){
      const first=catalog.queryCache.keys().next().value;
      const entry=catalog.queryCache.get(first);catalog.queryRefs-=entry.indexes.length+entry.items.length;
      catalog.queryCache.delete(first);metrics.queryEvictions++;
    }
  }

  function longestReusablePrefix(catalog, search) {
    let best = '';
    let value = null;
    for (const [cachedSearch, cached] of catalog.queryCache) {
      if (!cachedSearch || cachedSearch.length >= search.length || !search.startsWith(cachedSearch)) continue;
      if (cachedSearch.length <= best.length) continue;
      best = cachedSearch;
      value = cached;
    }
    return value ? { search:best, value } : null;
  }

  function filterBase(items, search, options = {}) {
    const list = Array.isArray(items) ? items : [];
    const query = String(search || '');
    if (!query) return list;
    const catalog = getCatalog(list, options.revision);
    metrics.queries += 1;
    const exact = catalog.queryCache.get(query);
    if (exact) {
      metrics.queryCacheHits += 1;
      touchQueryCache(catalog, query, exact);
      return exact.items;
    }
    const reusable = longestReusablePrefix(catalog, query);
    let candidates = reusable ? reusable.value.indexes : null;
    let unindexedStart=list.length;
    if (!reusable && invertedEnabled && query.length>=3 && list.length>=128) {
      catalog.coldQueries++;
      // First cold search remains on the cheap legacy path. Subsequent distinct
      // queries amortize construction in bounded character slices, no timers.
      if (catalog.coldQueries>=2) {
        if(ensureInverted(catalog,options.invertedOptions??invertedOptions)) {
          if(catalog.inverted.indexed<list.length){
            const started=performance.now();
            metrics.invertedChars+=catalog.inverted.advance(catalog.haystacks,list,buildExtendedSearchText);
            const elapsed=performance.now()-started;
            metrics.invertedBuildMsTotal+=elapsed;
            metrics.invertedBuildMsMax=Math.max(metrics.invertedBuildMsMax,elapsed);
          }
          const selection=catalog.inverted.candidates(query);
          if(selection){candidates=selection.matches;unindexedStart=selection.unindexedStart;}
          metrics.invertedIndexedItems=catalog.inverted.indexed;
          liveInvertedBytes();
          metrics.invertedQueries++;
          metrics.invertedCandidates+=selection?.count??list.length;
        } else {metrics.invertedIndexedItems=0;}
      }
    }
    if (reusable) metrics.prefixReuseHits += 1;
    const matchedIndexes = [];
    const extendedProbes = buildExtendedSearchProbes(query);
    // Scan the source indexes directly for a cold query: materializing an 80k
    // integer array per new search only creates garbage for the GC.
    const candidateCount = candidates ? candidates.length+list.length-unindexedStart : list.length;
    for (let candidate = 0; candidate < candidateCount; candidate += 1) {
      const index = candidates ? (candidate<candidates.length?candidates[candidate]:unindexedStart+candidate-candidates.length) : candidate;
      metrics.scannedItems += 1;
      if (catalog.haystacks[index].includes(query)) {
        matchedIndexes.push(index);
        continue;
      }
      if (!extendedSearchMayMatch(list[index], extendedProbes)) {
        metrics.extendedTextProbeRejects += 1;
        continue;
      }
      metrics.extendedTextScans += 1;
      if (buildExtendedSearchText(list[index]).includes(query)) {
        metrics.extendedTextHits += 1;
        matchedIndexes.push(index);
      }
    }
    const matchedItems=matchedIndexes.map(index=>list[index]);
    if(matchedIndexes.length*2>maxQueryRefs){metrics.queryOversizeBypasses++;return matchedItems;}
    const result = { indexes:Uint32Array.from(matchedIndexes), items:matchedItems };
    touchQueryCache(catalog, query, result);
    return result.items;
  }

  function ensureAliasIndex(catalog) {
    if (catalog.aliasIndex) return catalog.aliasIndex;
    const aliases = new Map();
    for (const item of catalog.items) {
      for (const aliasValue of getAliases(item)) {
        const alias = String(aliasValue || '');
        if (alias && !aliases.has(alias)) aliases.set(alias, item);
      }
    }
    catalog.aliasIndex = aliases;
    metrics.aliasIndexBuilds += 1;
    return aliases;
  }

  function mergeAliasIds(items, baseItems, aliasIds, options = {}) {
    const ids = aliasIds instanceof Set ? aliasIds : new Set(Array.isArray(aliasIds) ? aliasIds.map(String) : []);
    if (!ids.size) return Array.isArray(baseItems) ? baseItems : [];
    const catalog = getCatalog(items, options.revision);
    const aliasIndex = ensureAliasIndex(catalog);
    const merged = new Set(Array.isArray(baseItems) ? baseItems : []);
    for (const id of ids) {
      const item = aliasIndex.get(String(id || ''));
      if (item) merged.add(item);
    }
    if(!catalog.positions){catalog.positions=new Map();for(let i=0;i<catalog.items.length;i++)catalog.positions.set(catalog.items[i],i);}
    return Array.from(merged).sort((left, right) => (catalog.positions.get(left) ?? Number.MAX_SAFE_INTEGER) - (catalog.positions.get(right) ?? Number.MAX_SAFE_INTEGER));
  }

  function getStatus() {
    liveInvertedBytes();
    return {
      pass:LIBRARY_SHELF_SEARCH_INDEX_PASS,
      memoryBudgetPass:LIBRARY_SHELF_SEARCH_MEMORY_BUDGET_PASS,
      maxQueriesPerCatalog, maxCatalogs, maxCatalogRows, maxQueryRefs, maxInvertedBytes,
      residentCatalogs:Array.from(resident,ref=>ref.deref()).filter(Boolean).map(c=>({rows:c.size,queryRefs:c.queryRefs,queries:c.queryCache.size,positionIndex:!!c.positions,aliasIndex:!!c.aliasIndex,invertedBytes:c.inverted?.bytes||0})),
      searchHaystackMaxChars:SEARCH_HAYSTACK_TOTAL_MAX_CHARS,
      longTextSnippetMaxChars:SEARCH_LONG_TEXT_SNIPPET_MAX_CHARS,
      metrics:{ ...metrics }
    };
  }

  return { pass:LIBRARY_SHELF_SEARCH_INDEX_PASS, filterBase, mergeAliasIds, getStatus };
}

module.exports = {
  LIBRARY_SHELF_SEARCH_INDEX_PASS,
  LIBRARY_SHELF_SEARCH_MEMORY_BUDGET_PASS,
  LIBRARY_SHELF_SEARCH_PROBE_PASS,
  SEARCH_HAYSTACK_TOTAL_MAX_CHARS,
  SEARCH_LONG_TEXT_SNIPPET_MAX_CHARS,
  SEARCH_EXTENDED_FIELD_MAX_CHARS,
  normalizeSearchValue,
  buildSearchHaystack,
  buildExtendedSearchProbes,
  extendedSearchMayMatch,
  buildExtendedSearchText,
  createLibraryShelfSearchIndex
};
