export const LIBRARY_LOAD_STATE_HELPER_PASS = 'v227-library-load-state-helper-pass';

function normalizeEpisodeRecord(episode = {}) {
  const id = String(episode?.id || '').trim();
  return {
    ...episode,
    id,
    title: String(episode?.title || episode?.fileName || id || 'Untitled'),
    fileName: String(episode?.fileName || episode?.title || id || '')
  };
}

export function normalizeLibraryCatalog(payload = [], options = {}) {
  const source = Array.isArray(payload) ? payload : Array.isArray(payload?.novels) ? payload.novels : [];
  const compactFocused = options?.compactFocused === true;
  return source
    .filter(item => item && typeof item === 'object')
    .map((item) => {
      const id = String(item.id || '').trim();
      const episodes = Array.isArray(item.episodes) ? item.episodes.map(normalizeEpisodeRecord).filter(ep => ep.id) : [];
      const progressAliases = (Array.isArray(item.progressAliases) ? item.progressAliases : [id]).map(String).filter(Boolean);
      if (compactFocused) {
        // Tree/Explorer focused-folder rows only need navigation, progress aliases,
        // lazy-episode state, and duplicate hints. Do not retain shelf metadata,
        // descriptions, covers, provider payloads, or duplicate variant arrays for
        // tens of thousands of focused rows.
        const compact = {
          id,
          ...(item.workKey ? {workKey:String(item.workKey)} : {}),
          title:String(item.title || item.fileName || id || 'Untitled'),
          fileName:String(item.fileName || item.title || id || ''),
          categoryPath:String(item.categoryPath || ''),
          isMultiFile:!!item.isMultiFile,
          episodeCount:Number(item.episodeCount || episodes.length || (item.isMultiFile ? 0 : 1)) || 0,
          ...(item.extent ? {extent:item.extent} : {}),
          episodesLoaded:item.episodesLoaded === true || !item.isMultiFile
        };
        // Avoid per-row empty arrays/strings on huge focused folders. All consumers
        // already fall back to id/categoryPath/[] for the common case. Preserve only
        // semantically non-default data needed for aliases, virtual groups or the
        // duplicate badge.
        if (progressAliases.length !== 1 || progressAliases[0] !== id) compact.progressAliases = progressAliases;
        const variantMemberIds = (Array.isArray(item.variantMemberIds) ? item.variantMemberIds : progressAliases).map(String).filter(Boolean);
        if (variantMemberIds.length !== 1 || variantMemberIds[0] !== id) compact.variantMemberIds = variantMemberIds;
        const duplicateRepresentativeId = String(item.duplicateRepresentativeId || '');
        if (duplicateRepresentativeId) compact.duplicateRepresentativeId = duplicateRepresentativeId;
        const duplicateGroupId = String(item.duplicateGroupId || '');
        if (duplicateGroupId) compact.duplicateGroupId = duplicateGroupId;
        const duplicateRelation = String(item.duplicateRelation || '');
        if (duplicateRelation) compact.duplicateRelation = duplicateRelation;
        if (item.duplicateIsRepresentative) compact.duplicateIsRepresentative = true;
        // Multi-file shell compatibility: callers use [] to distinguish a lazy
        // episode shell from a malformed payload. Single-file rows do not need it.
        if (item.isMultiFile) compact.episodes = [];
        if (item.isVirtualEpisodeGroup) compact.isVirtualEpisodeGroup = true;
        if (item.duplicateEstimated) {
          compact.duplicateEstimated = true;
          compact.duplicateCount = Math.max(2, Number(item.duplicateCount) || 2);
        }
        return compact;
      }
      return {
        ...item,
        id,
        title: String(item.title || item.fileName || id || 'Untitled'),
        fileName: String(item.fileName || item.title || id || ''),
        categoryPath: String(item.categoryPath || ''),
        category: Array.isArray(item.category) ? item.category : [],
        isMultiFile: !!item.isMultiFile,
        episodeCount: Number(item.episodeCount || episodes.length || (item.isMultiFile ? 0 : 1)) || 0,
        isVirtualEpisodeGroup: !!item.isVirtualEpisodeGroup,
        episodeGroupingKind: String(item.episodeGroupingKind || ''),
        episodeGroupingPass: String(item.episodeGroupingPass || ''),
        episodeSearchText: String(item.episodeSearchText || ''),
        variantGroupId:String(item.variantGroupId || ''),
        variantPreferenceKey:String(item.variantPreferenceKey || ''),
        variantManualRepresentativeId:String(item.variantManualRepresentativeId || ''),
        variantCount:Math.max(1, Number(item.variantCount) || 1),
        hiddenVariantCount:Math.max(0, Number(item.hiddenVariantCount) || 0),
        isVariantGroup:!!item.isVariantGroup,
        progressAliases,
        variantMemberIds:(Array.isArray(item.variantMemberIds) ? item.variantMemberIds : (Array.isArray(item.progressAliases) ? item.progressAliases : [id])).map(String).filter(Boolean),
        variants:Array.isArray(item.variants) ? item.variants.filter(value => value && typeof value === 'object') : [],
        duplicateEstimated:!!item.duplicateEstimated,
        duplicateGroupId:String(item.duplicateGroupId || ''),
        duplicateCount:Math.max(0, Number(item.duplicateCount) || 0),
        duplicateRepresentativeId:String(item.duplicateRepresentativeId || ''),
        duplicateRelation:String(item.duplicateRelation || ''),
        duplicateIsRepresentative:!!item.duplicateIsRepresentative,
        episodes
      };
    })
    .filter(item => item.id);
}

export function indexLibraryCatalogById(novels = []) {
  return new Map((Array.isArray(novels) ? novels : []).map(novel => [novel.id, novel]));
}



const LIBRARY_METADATA_PATCH_FIELDS = Object.freeze([
  'title','author','description','synopsis','genres','tags','publicationStatus',
  'publicationYear','sourceLanguage','coverUrl','metadata'
]);

export function applyLibraryNovelPatch(state = {}, patch = {}) {
  if (!state || typeof state !== 'object' || !patch || typeof patch !== 'object') return { updated:0, ids:[] };
  const ids = new Set([
    patch.id,
    ...(Array.isArray(patch.progressAliases) ? patch.progressAliases : [])
  ].map(value => String(value || '')).filter(Boolean));
  if (!ids.size) return { updated:0, ids:[] };
  const matches = novel => {
    if (!novel || typeof novel !== 'object') return false;
    if (ids.has(String(novel.id || ''))) return true;
    return (Array.isArray(novel.progressAliases) ? novel.progressAliases : []).some(alias => ids.has(String(alias || '')));
  };
  const touched = new Set();
  const candidates = [
    ...(Array.isArray(state.libraryShelfItems) ? state.libraryShelfItems : []),
    ...(Array.isArray(state.novels) ? state.novels : []),
    ...Array.from(state.novelById instanceof Map ? state.novelById.values() : []),
    state.current && state.current.novel
  ];
  for (const novel of candidates) {
    if (!matches(novel) || touched.has(novel)) continue;
    touched.add(novel);
    for (const field of LIBRARY_METADATA_PATCH_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(patch, field)) continue;
      const value = patch[field];
      novel[field] = Array.isArray(value) ? value.slice() : value;
    }
    const aliases = Array.from(new Set([
      novel.id,
      ...(Array.isArray(novel.progressAliases) ? novel.progressAliases : []),
      ...(Array.isArray(patch.progressAliases) ? patch.progressAliases : [])
    ].map(value => String(value || '')).filter(Boolean)));
    novel.progressAliases = aliases;
    if (Array.isArray(novel.variantMemberIds)) novel.variantMemberIds = Array.from(new Set([...novel.variantMemberIds.map(String), ...aliases]));
  }
  if (state.novelById instanceof Map) {
    for (const [key, novel] of state.novelById.entries()) {
      if (matches(novel) && touched.has(novel)) state.novelById.set(key, novel);
    }
  }
  state.libraryShelfCardRevision=null;
  resetLibraryDerivedCaches(state);
  state.libraryMetadataPatchSerial = Math.max(0, Number(state.libraryMetadataPatchSerial) || 0) + 1;
  return { updated:touched.size, ids:Array.from(ids), pass:'v648-library-metadata-item-patch-pass' };
}

export function resetLibraryDerivedCaches(state = {}) {
  if (!state || typeof state !== 'object') return;
  state.libraryFilteredNovelsCache = null;
  state.libraryVirtualRowsCache = null;
  state.libraryVirtualWindowRenderCache = null;
  state.libraryVirtualGateCache = null;
  state.libraryVirtualLastRenderSkip = null;
  state.libraryTreeModelCache = null;
  state.libraryNovelIdentityIndexCache = null;
}

export function applyLibraryCatalogState(state = {}, payload = []) {
  const novels = normalizeLibraryCatalog(payload);
  state.novels = novels;
  state.novelById = indexLibraryCatalogById(novels);
  resetLibraryDerivedCaches(state);
  return { novels, novelById: state.novelById, pass: LIBRARY_LOAD_STATE_HELPER_PASS };
}
