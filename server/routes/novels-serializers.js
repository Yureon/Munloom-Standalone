const path = require('path');
const { libraryExtent } = require('../services/library-extent');
const { novelIsAdult } = require('../services/adult-content-tags');
const { isIllustratedBundle, isComicArchive } = require('../services/illustrated-bundle-service');
const { readingWorkKey } = require('../services/work-reading-identity');
const { documentSourceExtension } = require('../../public/scripts/rebuild/shared/document-source-types.mjs');
const { isImageZipPath, match:matchPreset,ruleRevision } = require('../services/illustrated-presets');
function sourceFields(novel) {
  const preset=!novel?.isMultiFile&&matchPreset(novel?.singlePath);
  if(preset&&ruleRevision(preset))return {illustrationPresetRevision:ruleRevision(preset)};
  const sourceExtension = novel && !novel.isMultiFile ? documentSourceExtension(novel.singlePath) : '';
  return sourceExtension ? {sourceExtension} : !novel?.isMultiFile && isImageZipPath(novel?.singlePath) ? {comicExtension:'zip'} : {};
}

function createNovelsSerializers({ LIBRARY_EPISODE_BOUNDARY_PAYLOAD_PASS, LIBRARY_VARIANT_VIEW_CONTRACT_PASS, LIBRARY_FOCUSED_FOLDER_COMPACT_PAYLOAD_PASS, LIBRARY_VARIANT_GROUPING_PASS, LIBRARY_VARIANT_COMPARE_ROUTE_PASS }) {
  function mutationPermissionPathForFilePath(value) {
    const normalized = String(value || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!normalized) return '';
    const parent = path.posix.dirname(normalized);
    return parent === '.' || parent === '/' ? '' : parent.replace(/^\/+|\/+$/g, '');
  }

  function novelMutationPermissionPath(novel) {
    if (!novel) return '';
    if (novel.isMultiFile) {
      const episode = (Array.isArray(novel.episodes) ? novel.episodes : []).find(item => item && item.path);
      return mutationPermissionPathForFilePath(episode && episode.path);
    }
    return mutationPermissionPathForFilePath(novel.singlePath);
  }

  function serializeNovelMeta(novel) {
    const extent=libraryExtent(novel);
    return {
      id: novel.id,
      workKey:readingWorkKey(novel),
      modifiedAt:Math.max(0, Number(novel.modifiedAt) || 0),
      title: novel.title,
      fileName: novel.isMultiFile ? novel.title : path.basename(novel.singlePath || '', '.txt'),
      categoryPath: novel.categoryPath || '',
      mutationPermissionPath: shelfText(novelMutationPermissionPath(novel), 720),
      category: novel.category || [],
      isMultiFile: novel.isMultiFile,
      ...sourceFields(novel),
      ...(!novel.isMultiFile && isComicArchive(novel.singlePath) ? {isComic:true} : {}),
      isAdult:novelIsAdult(novel),
      hasIllustrations: !novel.isMultiFile && isIllustratedBundle(novel.singlePath),
      ...(extent ? {extent} : {}),
      episodeCount: novel.isMultiFile ? novel.episodes.length : 1,
      episodes: novel.isMultiFile ? novel.episodes.map(e => ({
        id: e.id,
        title: e.title,
        fileName: path.basename(e.path || '', '.txt'),
      })) : [],
      isVirtualEpisodeGroup: !!novel.isVirtualEpisodeGroup,
      episodeGroupingKind: shelfText(novel.episodeGroupingKind, 48),
      episodeGroupingPass: shelfText(novel.episodeGroupingPass, 96),
      coverUrl: shelfCoverUrl(novel.coverUrl || novel.cover || ''),
      author: shelfText(novel.author, 160),
      description: shelfText(novel.description || novel.synopsis, 500),
      genres: (Array.isArray(novel.genres) ? novel.genres : []).slice(0, 24).map(value => shelfText(value, 100)).filter(Boolean),
      tags: (Array.isArray(novel.tags) ? novel.tags : []).slice(0, 40).map(value => shelfText(value, 100)).filter(Boolean),
      userTags: (Array.isArray(novel.userTags) ? novel.userTags : []).slice(0, 20).map(value => shelfText(value, 40)).filter(Boolean),
      publicationStatus:shelfText(novel.publicationStatus, 80),
      publicationYear: Number.isFinite(Number(novel.publicationYear)) ? Number(novel.publicationYear) : null,
      metadata: novel.metadata || null
    };
  }

  function shelfText(value, maxLength = 240) {
    return String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, Math.max(0, Number(maxLength) || 0));
  }

  function shelfCoverUrl(value) {
    const raw = shelfText(value, 2048);
    if (!raw) return '';
    if (raw.startsWith('/') && !raw.startsWith('//')) return raw;
    return '';
  }

  function normalizeFacetText(value, maxLength = 160) {
    return shelfText(value, maxLength).replace(/\s+/g, ' ').trim();
  }


  function hasCompleteMarker(novel) {
    if (Array.isArray(novel && novel.variants) && novel.variants.some(item => item && item.complete)) return true;
    const source = [novel && novel.title, novel && novel.fileName, novel && novel.singlePath]
      .map(value => String(value || ''))
      .join(' ');
    return /(?:^|[\s._()\[\]-])(?:완결|완|完)(?=$|[\s._()\[\]-])/u.test(source);
  }

  function shelfGroupKind(novel) {
    if (Number(novel && novel.hiddenVariantCount) > 0 || novel && novel.isVariantGroup) return 'variants';
    if (novel && novel.isVirtualEpisodeGroup) return 'sequence';
    if (novel && novel.isMultiFile) return 'series';
    return 'single';
  }

  const facetLowerCache=new Map();
  function lowerFacet(value){
    if(facetLowerCache.has(value))return facetLowerCache.get(value);
    const key=value.toLocaleLowerCase('ko-KR');
    if(facetLowerCache.size<4096)facetLowerCache.set(value,key);
    return key;
  }

  function shelfPublicationStatus(novel) {
    const explicitStatus = lowerFacet(normalizeFacetText(novel && novel.publicationStatus, 80));
    return /완결|complete|completed|finished|end/.test(explicitStatus)
      ? 'complete'
      : /연재|ongoing|serial|publishing/.test(explicitStatus)
        ? 'ongoing'
        : hasCompleteMarker(novel) ? 'complete' : 'ongoing';
  }

  function shelfCategories(novel) {
    return (Array.isArray(novel && novel.category) ? novel.category : String(novel && novel.categoryPath || '').split('>'))
      .map(value => normalizeFacetText(value, 120)).filter(Boolean).slice(0, 24);
  }

  function shelfFilterTags(novel, userTags = null) {
    const filterTags = [];
    const seenFilterTags = new Set();
    const appendFilterTags = (values, maxItems) => {
      let appended = 0;
      for (const raw of Array.isArray(values) ? values : []) {
        const value = normalizeFacetText(raw, 100);
        const key = lowerFacet(value);
        if (!value || seenFilterTags.has(key)) continue;
        seenFilterTags.add(key);
        filterTags.push(value);
        appended += 1;
        if (appended >= maxItems) break;
      }
    };
    // User-defined tags are resolved lazily from the immutable per-user shelf
    // snapshot. This avoids cloning the complete catalog merely to run filters.
    appendFilterTags(userTags, 20);
    appendFilterTags(novel && novel.userTags, 20);
    appendFilterTags(novel && novel.tags, 40);
    appendFilterTags(novel && novel.genres, 24);
    return filterTags;
  }

  function deriveShelfFacets(novel, options = {}) {
    return {
      publicationStatus:shelfPublicationStatus(novel),
      author:normalizeFacetText(novel && novel.author, 160),
      categories:shelfCategories(novel),
      filterTags:shelfFilterTags(novel, options.userTags),
      groupKind:shelfGroupKind(novel)
    };
  }

  function buildTreeEpisodeSearchText(novel) {
    if (!novel || !novel.isMultiFile || !Array.isArray(novel.episodes)) return '';
    const maxChars = 32768;
    const labels = [];
    let used = 0;
    for (const item of novel.episodes) {
      const title = shelfText(item && item.title, 240);
      const fileName = shelfText(path.basename(item && item.path || '', '.txt'), 240);
      const value = title && fileName && title !== fileName ? `${title} ${fileName}` : title || fileName;
      if (!value) continue;
      const remaining = maxChars - used - (labels.length ? 1 : 0);
      if (remaining <= 0) break;
      labels.push(value.slice(0, remaining));
      used += Math.min(value.length, remaining) + (labels.length > 1 ? 1 : 0);
      if (used >= maxChars) break;
    }
    return labels.join(' ').toLocaleLowerCase('ko-KR');
  }

  function serializeTreeNovel(novel, duplicateInfo = null, options = {}) {
    const extent=libraryExtent(novel);
    const duplicate = duplicateInfo && duplicateInfo.count > 1 ? duplicateInfo : null;
    const base = {
      id:String(novel && novel.id || ''),
      title:shelfText(novel && novel.title, 240),
      fileName:shelfText(novel && novel.isMultiFile ? novel.title : path.basename(novel && novel.singlePath || '', '.txt'), 240),
      categoryPath:shelfText(novel && novel.categoryPath, 480),
      mutationPermissionPath:shelfText(novelMutationPermissionPath(novel), 720),
      category:(Array.isArray(novel && novel.category) ? novel.category : []).slice(0, 24).map(value => shelfText(value, 120)).filter(Boolean),
      isMultiFile:!!(novel && novel.isMultiFile),
      ...sourceFields(novel),
      ...(!novel?.isMultiFile && isComicArchive(novel?.singlePath) ? {isComic:true} : {}),
      isAdult:novelIsAdult(novel),
      hasIllustrations:!!(novel && !novel.isMultiFile && isIllustratedBundle(novel.singlePath)),
      ...(extent ? {extent} : {}),
      episodeCount:novel && novel.isMultiFile ? Math.max(0, Number((novel.episodes || []).length) || 0) : 1,
      episodes:[],
      episodesLoaded:!(novel && novel.isMultiFile),
      episodeSearchText:options.includeEpisodeSearchText === false ? '' : buildTreeEpisodeSearchText(novel),
      episodeBoundaryPass:novel && novel.isMultiFile ? LIBRARY_EPISODE_BOUNDARY_PAYLOAD_PASS : '',
      progressAliases:Array.from(new Set([
        novel && novel.id,
        ...(Array.isArray(novel && novel.progressAliases) ? novel.progressAliases : []),
        ...(Array.isArray(duplicate && duplicate.progressAliases) ? duplicate.progressAliases : [])
      ].map(value => String(value || '')).filter(Boolean))),
      variantMemberIds:Array.from(new Set([
        novel && novel.id,
        ...(Array.isArray(duplicate && duplicate.variantMemberIds) ? duplicate.variantMemberIds : []),
        ...(Array.isArray(duplicate && duplicate.progressAliases) ? duplicate.progressAliases : [])
      ].map(value => String(value || '')).filter(Boolean))),
      isVirtualEpisodeGroup:!!(novel && novel.isVirtualEpisodeGroup),
      episodeGroupingKind:shelfText(novel && novel.episodeGroupingKind, 48),
      episodeGroupingPass:shelfText(novel && novel.episodeGroupingPass, 96),
      duplicateEstimated:!!duplicate,
      duplicateGroupId:duplicate ? shelfText(duplicate.groupId, 80) : '',
      duplicateCount:duplicate ? Math.max(2, Number(duplicate.count) || 2) : 0,
      duplicateRepresentativeId:duplicate ? String(duplicate.representativeId || '') : '',
      duplicateRelation:duplicate ? shelfText(duplicate.relation, 40) : '',
      duplicateIsRepresentative:!!(duplicate && String(duplicate.representativeId || '') === String(novel && novel.id || '')),
      duplicateViewContractPass:LIBRARY_VARIANT_VIEW_CONTRACT_PASS
    };
    if (options.focusedCompact === true) return { ...base, focusedCompactPayloadPass:LIBRARY_FOCUSED_FOLDER_COMPACT_PAYLOAD_PASS };
    return {
      ...base,
      author:shelfText(novel && novel.author, 160),
      description:shelfText(novel && (novel.description || novel.synopsis), 500),
      tags:[...(Array.isArray(novel && novel.tags) ? novel.tags : []), ...(Array.isArray(novel && novel.genres) ? novel.genres : [])].slice(0,40).map(value => shelfText(value,100)).filter(Boolean),
      userTags:(Array.isArray(novel && novel.userTags) ? novel.userTags : []).slice(0,20).map(value => shelfText(value,40)).filter(Boolean),
      coverUrl:shelfCoverUrl(novel && (novel.coverUrl || novel.cover || '')),
      metadata:novel && novel.metadata || null
    };
  }


  function serializeShelfNovel(novel, options = {}) {
    const deferVariantMembers = options.deferVariantMembers === true && !!novel.isVariantGroup && Array.isArray(novel.variants) && novel.variants.length>=2;
    const deferVariantDetails = options.deferVariantDetails === true || deferVariantMembers;
    const extent=libraryExtent(novel);
    const aliases = (Array.isArray(novel.progressAliases) ? novel.progressAliases : [novel.id])
      .map(value => String(value || '')).filter(Boolean);
    const variants = (deferVariantMembers ? [] : Array.isArray(novel.variants) ? novel.variants : []).slice(0, 128).map(item => ({
      isAdult:novelIsAdult(novel),
      id:String(item && item.id || ''),
      title:shelfText(item && item.title, 240),
      fileName:shelfText(item && item.fileName, 240),
      categoryPath:shelfText(item && item.categoryPath, 480),
      relativePath:shelfText(item && item.relativePath, 720),
      author:shelfText(item && item.author, 160),
      rangeStart:item && item.rangeStart != null && Number.isFinite(Number(item.rangeStart)) ? Number(item.rangeStart) : null,
      rangeEnd:item && item.rangeEnd != null && Number.isFinite(Number(item.rangeEnd)) ? Number(item.rangeEnd) : null,
      isMultiFile:!!(item && item.isMultiFile),
      isVirtualEpisodeGroup:!!item?.isVirtualEpisodeGroup,
      episodeCount:Math.max(0, Number(item && item.episodeCount) || 0),
      rangeUnit:shelfText(item && item.rangeUnit, 16),
      complete:!!(item && item.complete),
      explicitCopy:!!(item && item.explicitCopy),
      relation:shelfText(item && item.relation, 40),
      similarity:!deferVariantDetails && item && item.similarity ? {
        score:Number.isFinite(Number(item.similarity.score)) ? Number(item.similarity.score) : null,
        confidence:shelfText(item.similarity.confidence, 24),
        manualIncluded:!!item.similarity.manualIncluded,
        exactContent:!!item.similarity.exactContent,
        folderTitleMatch:!!item.similarity.folderTitleMatch,
        titleOnlyMatch:!!item.similarity.titleOnlyMatch,
        metadataStrong:!!item.similarity.metadataStrong,
        contentStrong:!!item.similarity.contentStrong,
        contentIdentityStrong:!!item.similarity.contentIdentityStrong,
        breakdown:item.similarity.breakdown && typeof item.similarity.breakdown === 'object' ? {
          title:item.similarity.breakdown.title != null && Number.isFinite(Number(item.similarity.breakdown.title)) ? Number(item.similarity.breakdown.title) : null,
          author:item.similarity.breakdown.author != null && Number.isFinite(Number(item.similarity.breakdown.author)) ? Number(item.similarity.breakdown.author) : null,
          synopsis:item.similarity.breakdown.synopsis != null && Number.isFinite(Number(item.similarity.breakdown.synopsis)) ? Number(item.similarity.breakdown.synopsis) : null,
          prefix:item.similarity.breakdown.prefix != null && Number.isFinite(Number(item.similarity.breakdown.prefix)) ? Number(item.similarity.breakdown.prefix) : null,
          middle:item.similarity.breakdown.middle != null && Number.isFinite(Number(item.similarity.breakdown.middle)) ? Number(item.similarity.breakdown.middle) : null,
          range:item.similarity.breakdown.range != null && Number.isFinite(Number(item.similarity.breakdown.range)) ? Number(item.similarity.breakdown.range) : null
        } : null
      } : null
    }));
    return {
      id: String(novel.id || ''),
      workKey:readingWorkKey(novel),
      modifiedAt:Math.max(0, Number(novel.modifiedAt) || 0),
      title: shelfText(novel.title, 240),
      fileName: shelfText(novel.isMultiFile ? novel.title : path.basename(novel.singlePath || '', '.txt'), 240),
      categoryPath: shelfText(novel.categoryPath, 480),
      mutationPermissionPath: shelfText(novelMutationPermissionPath(novel), 720),
      category: (Array.isArray(novel.category) ? novel.category : []).slice(0, 24).map(value => shelfText(value, 120)).filter(Boolean),
      isMultiFile: !!novel.isMultiFile,
      ...sourceFields(novel),
      ...(!novel.isMultiFile && isComicArchive(novel.singlePath) ? {isComic:true} : {}),
      hasIllustrations: !!((!novel.isMultiFile && isIllustratedBundle(novel.singlePath)) ||
        (Array.isArray(novel.variants) && novel.variants.some(item => item && !item.isMultiFile && isIllustratedBundle(item.relativePath)))),
      ...(extent ? {extent} : {}),
      episodeCount: novel.isMultiFile ? (novel.episodes || []).length : 1,
      episodesLoaded: !novel.isMultiFile,
      isVirtualEpisodeGroup: !!novel.isVirtualEpisodeGroup,
      episodeGroupingKind: shelfText(novel.episodeGroupingKind, 48),
      episodeGroupingPass: shelfText(novel.episodeGroupingPass, 96),
      coverUrl: shelfCoverUrl(novel.coverUrl || novel.cover || ''),
      author: shelfText(novel.author, 160),
      description: shelfText(novel.description || novel.synopsis, 360),
      synopsis: shelfText(novel.synopsis || novel.description, 360),
      genres: (Array.isArray(novel.genres) ? novel.genres : []).slice(0, 24).map(value => shelfText(value, 100)).filter(Boolean),
      tags: (Array.isArray(novel.tags) ? novel.tags : []).slice(0, 40).map(value => shelfText(value, 100)).filter(Boolean),
      userTags: (Array.isArray(novel.userTags) ? novel.userTags : []).slice(0, 20).map(value => shelfText(value, 40)).filter(Boolean),
      publicationStatus:shelfText(novel.publicationStatus, 80),
      publicationYear: Number.isFinite(Number(novel.publicationYear)) ? Number(novel.publicationYear) : null,
      sourceLanguage: shelfText(novel.sourceLanguage, 24),
      metadata: novel.metadata || null,
      groupKind:shelfGroupKind(novel),
      variantGroupId:shelfText(novel.variantGroupId, 80),
      variantPreferenceKey:shelfText(novel.variantPreferenceKey, 80),
      variantManualRepresentativeId:String(novel.variantManualRepresentativeId || ''),
      variantGroupMode:shelfText(novel.variantGroupMode, 24),
      variantManualGroupId:shelfText(novel.variantManualGroupId, 80),
      variantReviewCandidateCount:Math.max(0, Number(novel.variantReviewCandidateCount) || 0),
      variantCount:Math.max(1, Number(novel.variantCount) || aliases.length || 1),
      hiddenVariantCount:Math.max(0, Number(novel.hiddenVariantCount) || 0),
      isVariantGroup:!!novel.isVariantGroup,
      variantTitleOnly:!!novel.variantTitleOnly,
      progressAliases:aliases,
      variantMemberIds:aliases,
      variants,
      ...(deferVariantDetails && (variants.length || deferVariantMembers) ? {variantDetailsDeferred:true} : {}),
      ...(deferVariantMembers ? {variantMembersDeferred:true} : {}),
      variantGroupingPass:LIBRARY_VARIANT_GROUPING_PASS
    };
  }

  function serializeVariantQuality(quality) {
    if (!quality || typeof quality !== 'object') return null;
    return {
      score:Number.isFinite(Number(quality.score)) ? Number(quality.score) : null,
      manual:!!quality.manual,
      rangeSpan:Math.max(0, Number(quality.rangeSpan) || 0),
      rangeUnit:shelfText(quality.rangeUnit, 16),
      rangeStart:quality.rangeStart != null && Number.isFinite(Number(quality.rangeStart)) ? Number(quality.rangeStart) : null,
      rangeEnd:quality.rangeEnd != null && Number.isFinite(Number(quality.rangeEnd)) ? Number(quality.rangeEnd) : null,
      complete:!!quality.complete,
      bytes:Math.max(0, Number(quality.bytes) || 0),
      mtimeMs:Math.max(0, Number(quality.mtimeMs) || 0),
      metadataCompleteness:Math.max(0, Math.min(3, Number(quality.metadataCompleteness) || 0)),
      reasons:(Array.isArray(quality.reasons) ? quality.reasons : []).slice(0, 8).map(value => shelfText(value, 80)).filter(Boolean)
    };
  }

  function serializeVariantCandidateNovel(novel) {
    const serialized = serializeShelfNovel(novel);
    serialized.variantCompare = serializeVariantQuality(novel && novel.representativeQuality);
    const sourceVariants = Array.isArray(novel && novel.variants) ? novel.variants : [];
    serialized.variants = serialized.variants.map((item, index) => ({
      ...item,
      variantCompare:serializeVariantQuality(sourceVariants[index] && sourceVariants[index].representativeQuality)
    }));
    serialized.variantComparePass = LIBRARY_VARIANT_COMPARE_ROUTE_PASS;
    return serialized;
  }

  return { mutationPermissionPathForFilePath, novelMutationPermissionPath, serializeNovelMeta, shelfText, normalizeFacetText, shelfGroupKind, shelfPublicationStatus, shelfCategories, shelfFilterTags, deriveShelfFacets, serializeTreeNovel, serializeShelfNovel, serializeVariantCandidateNovel };
}

module.exports = { createNovelsSerializers };
