const { builtinDefinitionDefaults } = require('./metadata-provider-definition-defaults');
const { withMetadataWriteAuthority } = require('./metadata-write-authority');
const { trackMetadataCollection } = require('./metadata-work-collection-state');
const path = require('path');
const crypto = require('crypto');
const { cleanMetadataSearchTitle } = require('./metadata-search-terms');
const { metadataTitleSimilarity } = require('./metadata-site-adapters');
const { getMetadataProvider: getBuiltinMetadataProvider, listMetadataProviders: listBuiltinMetadataProviders, resolveDirectMetadataTarget } = require('./metadata-provider-registry');
const { createConfigurableProvider, createBuiltinRequestOverrideProvider, normalizeDefinition, CONFIGURABLE_PROVIDER_PASS } = require('./metadata-configurable-provider');
const { createMetadataQueueService } = require('./metadata-queue-service');
const { createMetadataBrowserCaptureService } = require('./metadata-browser-capture-service');
const { createMetadataBulkJobCoordinator, METADATA_BULK_JOB_COORDINATOR_PASS } = require('./metadata-bulk-job-coordinator');
const { createMetadataProviderCollectionCoordinator, METADATA_PROVIDER_COLLECTION_COORDINATOR_PASS } = require('./metadata-provider-collection-coordinator');
const {
  cleanProviderCandidateTitle,
  extractProviderCandidateTitleBadges,
  isEditionBadge,
  normalizeTitleNormalizationSettings
} = require('./metadata-title-normalization');

const METADATA_COLLECTION_PASS = 'v579-metadata-live-recovery-pass';
const BULK_JOB_TYPE = 'collect-bulk';
const METADATA_BULK_RESTART_RESUME_PASS = 'v614-metadata-bulk-restart-resume-pass';
const METADATA_BULK_COLLECTED_SKIP_PASS = 'v614-metadata-bulk-collected-skip-pass';
const METADATA_AUTO_APPLY_RECOVERY_PASS = 'v614-metadata-auto-apply-recovery-pass';
const METADATA_SCORE_FIRST_LIVE_COMPETITION_PASS = 'v627-metadata-score-first-live-competition-pass';
const METADATA_ABORT_SAFE_PACING_PASS = 'v627-metadata-abort-safe-pacing-pass';
const METADATA_LOW_CPU_COLLECTION_PASS = 'v672-metadata-low-cpu-collection-pass';
const METADATA_AUTO_APPLY_POLICY_PASS = 'v619-metadata-auto-apply-score-priority-pass';
const METADATA_BULK_APPLY_PASS = 'v619-metadata-bulk-apply-pass';
const METADATA_EQUIVALENT_GROUP_PASS = 'v638-metadata-equivalent-group-pass';
const METADATA_CROSS_PROVIDER_COVER_COMPOSITION_PASS = 'v683-metadata-cross-provider-cover-composition-pass';
const METADATA_CROSS_PROVIDER_FIELD_COMPOSITION_PASS = 'v687-metadata-cross-provider-field-composition-pass';
const METADATA_BULK_REFRESH_COMPOSITION_PASS = 'v688-metadata-bulk-refresh-composition-pass';
const METADATA_BULK_REDISCOVER_ALL_PASS = 'v689-metadata-bulk-rediscover-all-pass';
const METADATA_COMPOSITION_SAFETY_PASS = 'v720-metadata-composition-safety-pass';
const METADATA_PROVIDER_TITLE_BADGE_PASS = 'v769-metadata-provider-title-badge-pass';
const METADATA_COVER_HYDRATION_PASS = 'v769-metadata-cover-hydration-pass';
const METADATA_EDITION_VARIANT_PRIMARY_PASS = 'v773-metadata-edition-variant-primary-quality-pass';
const APPLY_PENDING_JOB_TYPE = 'apply-pending-bulk';
const { METADATA_PROVIDER_COMPLETION_COOLDOWN_PASS, REQUEST_DELAY_MIN_MULTIPLIER, REQUEST_DELAY_MAX_MULTIPLIER, sleep, clean, snapshotNovel, publicMetadataData, publicMetadataSourceUrl, publicProviderCandidateData, publicCandidate, publicApplied, candidateFields, computeRandomRequestDelayMs, createProviderCompletionCooldownCoordinator, classifyProviderFailure, looksLikeJavascriptShell, normalizeProviderIds } = require('./metadata-provider-runtime-utils');

function createMetadataService(options = {}) {
  const store = options.store;
  const transport = options.transport;
  const coverService = options.coverService;
  const logger = options.logger || console;
  const playwrightService = options.playwrightService || null;
  const queuePath = options.queuePath;
  const bulkDir = path.resolve(String(options.bulkDir || path.join(path.dirname(queuePath || '.'), 'metadata-batches')));
  const enabled = options.enabled !== false;
  const requestIntervalMs = Math.max(3000, Math.min(60000, Number(options.requestIntervalMs) || 3000));
  const searchLimit = Math.max(1, Math.min(10, Number(options.searchLimit) || 5));
  const autoApplyThreshold = Math.max(0.7, Math.min(1, Number(options.autoApplyThreshold) || 0.95));
  const random = typeof options.random === 'function' ? options.random : Math.random;
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const delay = typeof options.delay === 'function' ? options.delay : sleep;
  const jobSearchTextCache = new WeakMap();

  if (!store || !transport || !coverService || !queuePath) throw new Error('metadata service dependencies are required');

  const builtinProviderIds = new Set(listBuiltinMetadataProviders().map(provider => String(provider.id || '')).filter(Boolean));

  function providerDefinition(providerId) {
    return typeof store.getProviderDefinition === 'function' ? store.getProviderDefinition(providerId) : null;
  }

  function runtimeProvider(providerId) {
    const id = String(providerId || '');
    const base = getBuiltinMetadataProvider(id);
    const definition = providerDefinition(id);
    if (base) {
      if (definition) {
        try { return definition.mode === 'selector' ? createConfigurableProvider(definition, base) : createBuiltinRequestOverrideProvider(definition, base); }
        catch (error) { logger?.warn?.(`metadata builtin provider override ignored (${id}):`, error && error.message || error); }
      }
      return { ...base, providerKind:'builtin', definitionMode:'builtin', definition:null };
    }
    if (!definition || definition.kind !== 'custom') return null;
    try { return createConfigurableProvider(definition); }
    catch (error) {
      logger?.warn?.(`metadata custom provider ignored (${id}):`, error && error.message || error);
      return null;
    }
  }

  function listRuntimeProviders() {
    const result = [];
    for (const descriptor of listBuiltinMetadataProviders()) {
      const provider = runtimeProvider(descriptor.id);
      if (provider) result.push(provider);
    }
    const definitions = typeof store.listProviderDefinitions === 'function' ? store.listProviderDefinitions() : [];
    for (const definition of definitions) {
      if (!definition || definition.kind !== 'custom' || builtinProviderIds.has(String(definition.id || ''))) continue;
      const provider = runtimeProvider(definition.id);
      if (provider) result.push(provider);
    }
    return result;
  }

  function resolveRuntimeDirectMetadataTarget(value) {
    const builtinTarget = resolveDirectMetadataTarget(String(value || ''));
    if (builtinTarget) {
      const provider = runtimeProvider(builtinTarget.providerId);
      return provider ? { ...builtinTarget, provider } : null;
    }
    let parsed;
    try { parsed = new URL(String(value || '')); } catch { return null; }
    if (parsed.protocol !== 'https:') return null;
    for (const provider of listRuntimeProviders()) {
      if (provider.providerKind !== 'custom' && provider.definitionMode !== 'selector') continue;
      const hosts = Array.from(new Set([...(provider.searchHosts || []), ...(provider.detailHosts || [])]));
      if (!hosts.includes(parsed.hostname.toLowerCase())) continue;
      const allowed = (provider.allowedPathPrefixes || []).some(prefix => parsed.pathname.startsWith(prefix));
      if (!allowed) continue;
      const remoteId = parsed.searchParams.get('id') || parsed.searchParams.get('productNo') || parsed.pathname.split('/').filter(Boolean).reverse().find(part => /\d/u.test(part)) || crypto.createHash('sha256').update(parsed.href).digest('hex').slice(0,20);
      return { providerId:provider.id, provider, canonicalUrl:parsed.href, remoteId:String(remoteId), adapterKey:provider.adapterKey };
    }
    return null;
  }

  function effectiveProviderSettings(providerId) {
    const settings = store.getProviderSettings(providerId) || {};
    return {
      ...settings,
      autoApplyThreshold:settings.autoApplyThreshold == null ? autoApplyThreshold : Math.max(0.7, Math.min(1, Number(settings.autoApplyThreshold) || autoApplyThreshold)),
      requestIntervalMs:settings.requestIntervalMs == null ? requestIntervalMs : Math.max(3000, Math.min(60000, Number(settings.requestIntervalMs) || requestIntervalMs)),
      searchLimit:settings.searchLimit == null ? searchLimit : Math.max(1, Math.min(10, Math.floor(Number(settings.searchLimit) || searchLimit)))
    };
  }

  function titleNormalizationForProvider(providerId) {
    return normalizeTitleNormalizationSettings(effectiveProviderSettings(providerId).titleNormalization || {});
  }

  function publicCandidateWithSettings(candidate) {
    return publicCandidate(candidate, titleNormalizationForProvider(candidate && candidate.providerId));
  }

  function candidateEffectiveTitle(candidate) {
    const raw = candidate && candidate.data && candidate.data.title;
    return cleanProviderCandidateTitle(raw, titleNormalizationForProvider(candidate && candidate.providerId)) || clean(raw, 300);
  }

  function providerDescriptor(provider) {
    const settings = effectiveProviderSettings(provider.id);
    const configuredPriority = settings.priority == null || settings.priority === '' ? Number.NaN : Number(settings.priority);
    return {
      id:provider.id,
      name:provider.name,
      adapterKey:provider.adapterKey,
      revision:provider.revision,
      autoApplyMinAdapterRevision:Number(provider.autoApplyMinAdapterRevision) || 0,
      description:provider.description,
      priority:Number.isFinite(configuredPriority) ? configuredPriority : provider.priority,
      enabled:enabled && settings.enabled !== false,
      autoApply:settings.autoApply !== false,
      autoApplyThreshold:settings.autoApplyThreshold,
      autoApplyThresholdPercent:Math.round(settings.autoApplyThreshold * 1000) / 10,
      supportsSearch:provider.supportsSearch !== false,
      supportsDirect:provider.supportsDirect !== false,
      browserCaptureRecommended:!!provider.browserCaptureRecommended,
      browserVerificationHint:clean(provider.browserVerificationHint, 500),
      loginUrl:provider.loginUrl,
      browserProfileSupported:!!provider.browserProfileSupported,
      extensionCaptureSupported:provider.providerKind !== 'custom',
      providerKind:provider.providerKind || 'builtin',
      definitionMode:provider.definitionMode || 'builtin',
      definition:provider.definition || null,
      definitionDefaults:builtinDefinitionDefaults(getBuiltinMetadataProvider(provider.id) || provider),
      canEditDefinition:true,
      canDelete:provider.providerKind === 'custom',
      definitionPass:provider.definition ? CONFIGURABLE_PROVIDER_PASS : null,
      baseCollectionCooldownMs:settings.requestIntervalMs,
      collectionCooldownRangeMs:[
        Math.round(settings.requestIntervalMs * REQUEST_DELAY_MIN_MULTIPLIER),
        Math.round(settings.requestIntervalMs * REQUEST_DELAY_MAX_MULTIPLIER)
      ],
      // Compatibility aliases for older admin clients. requestIntervalMs now means
      // the same-provider cooldown that begins after one work collection finishes.
      baseRequestIntervalMs:settings.requestIntervalMs,
      searchLimit:settings.searchLimit,
      titleNormalization:settings.titleNormalization,
      requestDelayRangeMs:[
        Math.round(settings.requestIntervalMs * REQUEST_DELAY_MIN_MULTIPLIER),
        Math.round(settings.requestIntervalMs * REQUEST_DELAY_MAX_MULTIPLIER)
      ],
      browserProfile:provider.browserProfileSupported && playwrightService ? playwrightService.describe(provider.id) : { supported:false, status:'unsupported', configured:false }
    };
  }

  function listProviders() {
    return listRuntimeProviders().map(providerDescriptor).sort((a,b) => a.priority - b.priority || a.name.localeCompare(b.name, 'ko'));
  }
  function buildCandidateGroups(novel, candidatesInput = null) {
    const candidates = Array.isArray(candidatesInput) ? candidatesInput : store.listCandidatesForNovel(novel, 100);
    const providerMap = new Map(listProviders().map(provider => [String(provider.id || ''), provider]));
    const groups = new Map();
    for (const candidate of candidates) {
      if (!candidate || !candidate.id) continue;
      const fingerprint = typeof store.metadataEquivalenceFingerprint === 'function'
        ? store.metadataEquivalenceFingerprint(candidate.data || {})
        : crypto.createHash('sha256').update(JSON.stringify(publicMetadataData(candidate.data || {}))).digest('hex');
      const groupId = `mg_${fingerprint}`;
      const members = groups.get(groupId) || [];
      members.push(candidate);
      groups.set(groupId, members);
    }
    return Array.from(groups.entries()).map(([groupId, members]) => {
      const sorted = members.slice().sort((left,right) => {
        const leftProvider = providerMap.get(String(left.providerId || '')) || {};
        const rightProvider = providerMap.get(String(right.providerId || '')) || {};
        const leftPriorityValue = Number(leftProvider.priority);
        const leftPriority = Number.isFinite(leftPriorityValue) ? leftPriorityValue : 999;
        const rightPriorityValue = Number(rightProvider.priority);
        const rightPriority = Number.isFinite(rightPriorityValue) ? rightPriorityValue : 999;
        const leftCover = Number(!!(left.data && left.data.coverAssetId && left.data.coverUrl));
        const rightCover = Number(!!(right.data && right.data.coverAssetId && right.data.coverUrl));
        return Number(right.matchScore || 0) - Number(left.matchScore || 0)
          || leftPriority - rightPriority
          || rightCover - leftCover
          || String(right.updatedAt || right.createdAt || '').localeCompare(String(left.updatedAt || left.createdAt || ''))
          || String(right.id || '').localeCompare(String(left.id || ''));
      });
      const representative = sorted[0];
      const coverRepresentative = sorted.find(candidate => candidate.data && candidate.data.coverAssetId && candidate.data.coverUrl) || representative;
      const providers = sorted.map(candidate => {
        const descriptor = providerMap.get(String(candidate.providerId || '')) || {};
        return {
          candidateId:String(candidate.id || ''),
          providerId:String(candidate.providerId || ''),
          providerName:String(candidate.providerName || descriptor.name || candidate.providerId || ''),
          priority:Number.isFinite(Number(descriptor.priority)) ? Number(descriptor.priority) : 999,
          matchScore:Math.max(0, Math.min(1, Number(candidate.matchScore) || 0)),
          sourceUrl:publicMetadataSourceUrl(candidate.sourceUrl),
          hasCover:!!(candidate.data && candidate.data.coverAssetId && candidate.data.coverUrl)
        };
      });
      const coverVariants = new Set(sorted.map(candidate => String(candidate.data && (candidate.data.coverAssetId || candidate.data.coverUrl || candidate.data.coverRemoteUrl) || '')).filter(Boolean));
      return {
        id:groupId,
        pass:METADATA_EQUIVALENT_GROUP_PASS,
        count:sorted.length,
        grouped:sorted.length > 1,
        representativeId:String(representative.id || ''),
        coverError:coverRepresentative.data?.coverAssetId ? '' : (representative.coverError || ''),
        coverRetryCandidateId:sorted.find(item => item.coverError && (item.data?.coverRemoteUrl || item.data?.coverRemoteUrls?.length))?.id || '',
        coverRepresentativeId:String(coverRepresentative && coverRepresentative.id || ''),
        matchScore:Math.max(...sorted.map(candidate => Math.max(0, Math.min(1, Number(candidate.matchScore) || 0)))),
        data:publicProviderCandidateData({
          ...(representative.data || {}),
          ...(coverRepresentative && coverRepresentative.data && coverRepresentative.data.coverAssetId && coverRepresentative.data.coverUrl ? {
            coverAssetId:coverRepresentative.data.coverAssetId,
            coverUrl:coverRepresentative.data.coverUrl
          } : {})
        }),
        providers,
        sourceCount:new Set(providers.map(provider => provider.sourceUrl).filter(Boolean)).size,
        coverVariantCount:coverVariants.size,
        updatedAt:sorted.map(candidate => String(candidate.updatedAt || candidate.createdAt || '')).sort().reverse()[0] || '',
        _candidateIds:sorted.map(candidate => String(candidate.id || '')),
        _representative:representative,
        _coverRepresentative:coverRepresentative
      };
    }).sort((left,right) => Number(right.matchScore || 0) - Number(left.matchScore || 0)
      || Number(right.count || 0) - Number(left.count || 0)
      || String(right.updatedAt || '').localeCompare(String(left.updatedAt || ''))
      || String(left.id || '').localeCompare(String(right.id || '')));
  }

  function publicCandidateGroup(group) {
    if (!group) return null;
    const { _candidateIds, _representative, _coverRepresentative, ...safe } = group;
    return safe;
  }

  function findCandidateGroup(novel, groupId) {
    const id = String(groupId || '');
    const group = buildCandidateGroups(novel).find(item => item.id === id) || null;
    if (!group) throw Object.assign(new Error('metadata candidate group not found'), { code:'METADATA_CANDIDATE_GROUP_NOT_FOUND' });
    return group;
  }

  function getEnabledProvider(providerId) {
    const provider = runtimeProvider(providerId);
    if (!provider) throw Object.assign(new Error('metadata provider not found'), { code:'METADATA_PROVIDER_NOT_FOUND' });
    const desc = providerDescriptor(provider);
    if (!desc.enabled) throw Object.assign(new Error(`${desc.name} provider가 비활성화되어 있습니다.`), { code:'METADATA_PROVIDER_DISABLED' });
    return { ...provider, ...desc };
  }

  function autoApplyAssessment(novel, candidate, candidates = []) {
    if (!candidate || !candidate.id) return { eligible:false, reason:'candidate_missing' };
    const rawProvider = runtimeProvider(candidate.providerId);
    if (!rawProvider) return { eligible:false, reason:'provider_missing', candidate };
    const provider = providerDescriptor(rawProvider);
    if (!provider.enabled || provider.autoApply === false) return { eligible:false, reason:'provider_auto_apply_disabled', candidate, provider };
    const currentAdapterRevision = Number(rawProvider && rawProvider.adapter && rawProvider.adapter.revision || rawProvider && rawProvider.revision || 0);
    const candidateAdapterRevision = Number(candidate.adapterRevision || 0);
    const minimumAutoApplyRevision = Math.max(0, Number(rawProvider && rawProvider.autoApplyMinAdapterRevision || provider.autoApplyMinAdapterRevision || 0));
    if (minimumAutoApplyRevision > 0 && candidateAdapterRevision > 0 && candidateAdapterRevision < minimumAutoApplyRevision) {
      return { eligible:false, reason:'adapter_revision_stale', candidate, provider, currentAdapterRevision, candidateAdapterRevision, minimumAutoApplyRevision, pass:METADATA_COMPOSITION_SAFETY_PASS };
    }
    const fields = candidateFields(candidate);
    if (!fields.length) return { eligible:false, reason:'fields_missing', candidate, provider, fields };

    const titleScore = metadataTitleSimilarity(novel && novel.title, candidateEffectiveTitle(candidate));
    const expectedAuthor = clean(novel && novel.author, 300);
    const candidateAuthor = cleanAutoCompositionAuthor(candidate.data && candidate.data.author);
    const authorScore = expectedAuthor && candidateAuthor ? metadataTitleSimilarity(expectedAuthor, candidateAuthor) : 1;
    const matchScore = Math.max(0, Math.min(1, Number(candidate.matchScore) || 0));
    const exactTitle = titleScore >= 0.999;
    const providerThreshold = Math.max(0.7, Math.min(1, Number(provider.autoApplyThreshold) || autoApplyThreshold));
    const exactTitleCandidates = (Array.isArray(candidates) ? candidates : [])
      .filter(item => item && item.id && metadataTitleSimilarity(novel && novel.title, candidateEffectiveTitle(item)) >= 0.999);
    const explicitAuthors = exactTitleCandidates
      .map(item => cleanAutoCompositionAuthor(item && item.data && item.data.author))
      .filter(Boolean);
    let conflictingExactTitleAuthors = false;
    for (let i = 0; i < explicitAuthors.length && !conflictingExactTitleAuthors; i += 1) {
      for (let j = i + 1; j < explicitAuthors.length; j += 1) {
        if (metadataTitleSimilarity(explicitAuthors[i], explicitAuthors[j]) < 0.55) {
          conflictingExactTitleAuthors = true;
          break;
        }
      }
    }
    const exactTitleIsUnique = exactTitleCandidates.length <= 1;
    const authorConflict = !!(expectedAuthor && candidateAuthor && authorScore < 0.55);
    const authorIdentitySafe = expectedAuthor
      ? (candidateAuthor ? !authorConflict : exactTitleIsUnique)
      : !conflictingExactTitleAuthors;
    // A title-only 0.95 score is not authoritative when the same exact title has
    // conflicting authors. Keep such candidates for manual review rather than
    // letting provider priority silently choose one work over another.
    const identitySafe = !authorConflict && (!exactTitle || authorIdentitySafe);
    const strongThresholdMatch = matchScore >= providerThreshold && identitySafe;
    const exactTitleUnambiguous = exactTitle && identitySafe && (exactTitleIsUnique || !conflictingExactTitleAuthors);
    const eligible = strongThresholdMatch || exactTitleUnambiguous;
    return {
      eligible,
      reason:authorConflict ? 'author_conflict' : conflictingExactTitleAuthors && !expectedAuthor ? 'exact_title_author_ambiguous' : strongThresholdMatch ? `confidence_${Math.round(providerThreshold * 1000) / 10}` : exactTitleUnambiguous ? 'exact_title' : 'manual_review',
      candidate,
      provider,
      fields,
      titleScore,
      authorScore,
      matchScore,
      threshold:providerThreshold,
      exactTitleIsUnique,
      conflictingExactTitleAuthors,
      currentAdapterRevision,
      candidateAdapterRevision,
      minimumAutoApplyRevision,
      compositionSafetyPass:METADATA_COMPOSITION_SAFETY_PASS,
      pass:METADATA_AUTO_APPLY_POLICY_PASS
    };
  }

  function candidateEditionVariantRisk(candidate) {
    const normalization = titleNormalizationForProvider(candidate && candidate.providerId);
    const badges = Array.from(new Set([
      ...(Array.isArray(candidate && candidate.sourceTitleBadges)
        ? candidate.sourceTitleBadges.map(value => clean(value, 40).normalize('NFKC').toLocaleLowerCase('ko-KR'))
        : []),
      ...extractProviderCandidateTitleBadges(candidate && candidate.data && candidate.data.title, normalization)
    ])).filter(Boolean);
    const editionBadges = badges.filter(value => isEditionBadge(value, normalization));
    const hasCachedCover = hasCachedCandidateCover(candidate);
    const hasRemoteCover = !!(candidate && candidate.data && candidate.data.coverRemoteUrl);
    return {
      risky:editionBadges.length > 0 && !hasCachedCover && !hasRemoteCover,
      editionBadges,
      coverAvailability:hasCachedCover ? 2 : hasRemoteCover ? 1 : 0,
      pass:METADATA_EDITION_VARIANT_PRIMARY_PASS
    };
  }

  function autoApplySelectionScore(assessment) {
    const raw = Math.max(0, Math.min(1, Number(assessment && assessment.matchScore) || 0));
    const quality = candidateEditionVariantRisk(assessment && assessment.candidate);
    // Preserve score-first selection globally. Only a commerce/edition variant that
    // has no cover signal at all receives a bounded 0.06 primary-selection penalty.
    // This lets a >=95% clean, cover-bearing equivalent beat a 100% [단행본] shell,
    // while a materially weaker candidate still cannot displace the stronger match.
    return Math.max(0, raw - (quality.risky ? 0.06 : 0));
  }

  function selectAutoApplyCandidate(novel, candidates = []) {
    const assessments = (Array.isArray(candidates) ? candidates : [])
      .map(candidate => autoApplyAssessment(novel, candidate, candidates))
      .filter(item => item.eligible)
      .sort((left, right) => {
        const leftPriorityValue = Number(left.provider && left.provider.priority);
        const leftPriority = Number.isFinite(leftPriorityValue) ? leftPriorityValue : 999;
        const rightPriorityValue = Number(right.provider && right.provider.priority);
        const rightPriority = Number.isFinite(rightPriorityValue) ? rightPriorityValue : 999;
        const selectionScoreDelta = autoApplySelectionScore(right) - autoApplySelectionScore(left);
        if (Math.abs(selectionScoreDelta) > 1e-9) return selectionScoreDelta;
        return Number(right.matchScore) - Number(left.matchScore)
          || leftPriority - rightPriority
          || Number(candidateEditionVariantRisk(right.candidate).coverAvailability) - Number(candidateEditionVariantRisk(left.candidate).coverAvailability)
          || Number(right.titleScore) - Number(left.titleScore)
          || Number(right.authorScore) - Number(left.authorScore)
          || String(right.candidate && right.candidate.updatedAt || '').localeCompare(String(left.candidate && left.candidate.updatedAt || ''));
      });
    return assessments[0] || null;
  }

  function hasCachedCandidateCover(candidate) {
    return !!(candidate && candidate.data && candidate.data.coverAssetId && candidate.data.coverUrl);
  }

  function normalizedCompositionTitle(value) {
    const raw = clean(value, 300);
    return cleanMetadataSearchTitle(raw) || raw;
  }

  function coverCompositionCompatibility(novel, primary, candidate, assessment = null) {
    if (!candidate || !candidate.data) return { compatible:false };
    const novelTitle = normalizedCompositionTitle(novel && novel.title);
    const primaryTitle = normalizedCompositionTitle(primary && primary.data && primary.data.title);
    const candidateTitle = normalizedCompositionTitle(candidate.data.title);
    const novelTitleScore = metadataTitleSimilarity(novelTitle, candidateTitle);
    const primaryTitleScore = primaryTitle ? metadataTitleSimilarity(primaryTitle, candidateTitle) : novelTitleScore;
    const matchScore = Math.max(0, Math.min(1, Number(assessment && assessment.matchScore != null ? assessment.matchScore : candidate.matchScore) || 0));
    const strictTitle = novelTitleScore >= 0.985 && primaryTitleScore >= 0.985;
    const highConfidenceTitle = novelTitleScore >= 0.95 && primaryTitleScore >= 0.95 && matchScore >= 0.95;
    const novelAuthor = cleanAutoCompositionAuthor(novel && novel.author);
    const primaryAuthor = cleanAutoCompositionAuthor(primary && primary.data && primary.data.author);
    const candidateAuthor = cleanAutoCompositionAuthor(candidate.data.author);
    const novelAuthorScore = !novelAuthor || !candidateAuthor ? 1 : metadataTitleSimilarity(novelAuthor, candidateAuthor);
    const primaryAuthorScore = !primaryAuthor || !candidateAuthor ? 1 : metadataTitleSimilarity(primaryAuthor, candidateAuthor);
    const authorCompatible = novelAuthorScore >= (highConfidenceTitle && !strictTitle ? 0.7 : 0.55)
      && primaryAuthorScore >= (highConfidenceTitle && !strictTitle ? 0.7 : 0.55);
    return {
      compatible:(strictTitle || highConfidenceTitle) && authorCompatible,
      strictTitle,
      highConfidenceTitle,
      novelTitleScore,
      primaryTitleScore,
      novelAuthorScore,
      primaryAuthorScore,
      matchScore
    };
  }

  let cacheCandidateCover = null;

  async function hydrateCompatibleCoverCandidate(novel, primaryAssessment, candidates = [], context = null) {
    const primary = primaryAssessment && primaryAssessment.candidate;
    if (!primary || hasCachedCandidateCover(primary)) return primary || null;
    const safeContext = context && typeof context.assertNotCancelled === 'function'
      ? context
      : { signal:null, assertNotCancelled() {} };
    // If the selected primary itself advertises a remote cover, cache it before
    // searching secondary providers. v769 only hydrated secondary candidates,
    // which could leave a newly promoted clean primary without its own cover.
    if (primary.data && primary.data.coverRemoteUrl && !primary.coverError) {
      const rawPrimaryProvider = runtimeProvider(primary.providerId);
      if (rawPrimaryProvider) {
        const primaryProvider = { ...rawPrimaryProvider, ...providerDescriptor(rawPrimaryProvider) };
        const hydratedPrimary = await cacheCandidateCover(primaryProvider, primary, safeContext);
        if (hasCachedCandidateCover(hydratedPrimary)) return hydratedPrimary;
      }
    }
    const ranked = (Array.isArray(candidates) ? candidates : [])
      .map(candidate => ({ candidate, assessment:autoApplyAssessment(novel, candidate, candidates) }))
      .filter(item => item.candidate && item.candidate.id !== primary.id
        && item.candidate.data && item.candidate.data.coverRemoteUrl
        && !hasCachedCandidateCover(item.candidate)
        && !item.candidate.coverError
        && item.assessment.provider
        && item.assessment.provider.enabled
        && item.assessment.provider.autoApply !== false
        && item.assessment.reason !== 'adapter_revision_stale'
        && item.assessment.reason !== 'exact_title_author_ambiguous'
        && coverCompositionCompatibility(novel, primary, item.candidate, item.assessment).compatible)
      .sort((left, right) => {
        const leftPriority = Number.isFinite(Number(left.assessment.provider && left.assessment.provider.priority)) ? Number(left.assessment.provider.priority) : 999;
        const rightPriority = Number.isFinite(Number(right.assessment.provider && right.assessment.provider.priority)) ? Number(right.assessment.provider.priority) : 999;
        return Number(right.assessment.matchScore) - Number(left.assessment.matchScore)
          || leftPriority - rightPriority
          || String(right.candidate.updatedAt || right.candidate.createdAt || '').localeCompare(String(left.candidate.updatedAt || left.candidate.createdAt || ''));
      });
    for (const item of ranked.slice(0, 3)) {
      safeContext.assertNotCancelled();
      const rawProvider = runtimeProvider(item.candidate.providerId);
      if (!rawProvider) continue;
      const provider = { ...rawProvider, ...providerDescriptor(rawProvider) };
      const updated = await cacheCandidateCover(provider, item.candidate, safeContext);
      if (hasCachedCandidateCover(updated)) return updated;
    }
    return null;
  }

  function compositionCandidatePool(novel, primaryAssessment, candidates = []) {
    const primary = primaryAssessment && primaryAssessment.candidate;
    if (!primary) return [];
    const primaryTitle = clean(primary.data && primary.data.title, 300);
    const primaryAuthor = cleanAutoCompositionAuthor(primary.data && primary.data.author);
    const novelAuthor = clean(novel && novel.author, 300);
    const ranked = (Array.isArray(candidates) ? candidates : [])
      .map(candidate => ({ candidate, assessment:autoApplyAssessment(novel, candidate, candidates) }))
      .filter(item => item.candidate && item.candidate.id && item.assessment.provider
        && item.assessment.provider.enabled
        && item.assessment.provider.autoApply !== false
        && item.assessment.reason !== 'adapter_revision_stale'
        && item.assessment.reason !== 'exact_title_author_ambiguous')
      .filter(item => {
        if (item.candidate.id === primary.id) return true;
        const candidateTitle = clean(item.candidate.data && item.candidate.data.title, 300);
        const candidateAuthor = cleanAutoCompositionAuthor(item.candidate.data && item.candidate.data.author);
        const titleCompatible = metadataTitleSimilarity(novel && novel.title, candidateTitle) >= 0.985
          && (!primaryTitle || metadataTitleSimilarity(primaryTitle, candidateTitle) >= 0.985);
        const novelAuthorCompatible = !novelAuthor || !candidateAuthor || metadataTitleSimilarity(novelAuthor, candidateAuthor) >= 0.55;
        const primaryAuthorCompatible = !primaryAuthor || !candidateAuthor || metadataTitleSimilarity(primaryAuthor, candidateAuthor) >= 0.55;
        const threshold = Math.max(0.7, Math.min(1, Number(item.assessment.threshold) || autoApplyThreshold));
        const enrichmentConfidence = item.assessment.eligible
          || Number(item.assessment.matchScore) >= Math.max(0.9, threshold - 0.05);
        return titleCompatible && novelAuthorCompatible && primaryAuthorCompatible && enrichmentConfidence;
      })
      .sort((left, right) => {
        if (left.candidate.id === primary.id) return -1;
        if (right.candidate.id === primary.id) return 1;
        const leftPriority = Number.isFinite(Number(left.assessment.provider && left.assessment.provider.priority)) ? Number(left.assessment.provider.priority) : 999;
        const rightPriority = Number.isFinite(Number(right.assessment.provider && right.assessment.provider.priority)) ? Number(right.assessment.provider.priority) : 999;
        return Number(right.assessment.matchScore) - Number(left.assessment.matchScore)
          || leftPriority - rightPriority
          || Number(right.assessment.titleScore) - Number(left.assessment.titleScore)
          || Number(right.assessment.authorScore) - Number(left.assessment.authorScore)
          || String(right.candidate.updatedAt || right.candidate.createdAt || '').localeCompare(String(left.candidate.updatedAt || left.candidate.createdAt || ''));
      });
    return ranked;
  }

  function cleanAutoCompositionAuthor(value) {
    const author = clean(value, 300)
      .replace(/^(?:작가|글쓴이|저자|원작|글|writer|author)\s*(?:[:：|·/-]\s*)?/iu, '')
      .replace(/\s+(?:선호\s*작(?:품)?(?:\s*(?:알림|등록|추가))?|관심\s*작품(?:\s*(?:등록|추가))?|관심\s*작가|작품\s*정보|상세\s*정보|작품\s*소개|작가\s*(?:홈|정보|프로필)|연재본\s*보기|무료로\s*첫\s*권\s*보기|첫\s*화\s*보기|알림\s*(?:설정|받기)|구독\s*(?:하기)?|찜\s*(?:하기)?|좋아요(?:\s*\d+)?|관심(?:\s*\d+)?\s+공유|연관\s*콘텐츠|세트\s*보기|단행본\s*보기)(?:\s+.*)?$/iu, '')
      .trim();
    if (!author) return '';
    if (/연재본\s*보기|무료로\s*첫\s*권\s*보기|작품\s*정보|상세\s*정보|선호\s*작(?:품)?\s*알림/iu.test(author)) return '';
    if (/(?:^|\s)관심(?:\s*\d+)?\s+공유(?:\s|$)/iu.test(author)) return '';
    return author;
  }

  function synopsisQuality(candidate) {
    const text = clean(candidate && candidate.data && candidate.data.synopsis, 8000);
    if (!text) return -1;
    const compactLength = text.replace(/\s+/g, '').length;
    const boilerplatePenalty = /(?:로그인|이용권|쿠키|javascript|서비스 이용|다운로드)/iu.test(text) ? 2000 : 0;
    return Math.min(8000, compactLength) - boilerplatePenalty;
  }

  function buildAutoCompositionPlan(novel, primaryAssessment, candidates = []) {
    const primary = primaryAssessment && primaryAssessment.candidate;
    if (!primary) return null;
    const pool = compositionCandidatePool(novel, primaryAssessment, candidates);
    if (!pool.length) return null;
    const primaryEntry = pool.find(item => item.candidate.id === primary.id) || pool[0];
    const plan = {};
    const fields = [];
    const chooseScalar = (field, options = {}) => {
      let entries = pool.filter(item => {
        const value = item.candidate.data && item.candidate.data[field];
        if (field === 'author') return !!cleanAutoCompositionAuthor(value);
        return value != null && String(value).trim() !== '';
      });
      if (!entries.length) return;
      if (options.primaryFirst !== false) {
        const primaryValue = primary.data && primary.data[field];
        const primaryValueUsable = field === 'author' ? !!cleanAutoCompositionAuthor(primaryValue) : (primaryValue != null && String(primaryValue).trim() !== '');
        if (primaryValueUsable) entries = [primaryEntry, ...entries.filter(item => item.candidate.id !== primary.id)];
      }
      if (field === 'synopsis') {
        entries = [...entries].sort((left, right) => synopsisQuality(right.candidate) - synopsisQuality(left.candidate)
          || Number(right.assessment.matchScore) - Number(left.assessment.matchScore));
      }
      plan[field] = entries[0].candidate.id;
      fields.push(field);
    };

    chooseScalar('title');
    chooseScalar('author');
    chooseScalar('synopsis', { primaryFirst:false });
    for (const field of ['genres','tags']) {
      const ids = pool.filter(item => Array.isArray(item.candidate.data && item.candidate.data[field]) && item.candidate.data[field].length)
        .map(item => item.candidate.id);
      if (ids.length) { plan[field] = ids; fields.push(field); }
    }
    for (const field of ['publicationStatus','publicationYear','sourceLanguage']) chooseScalar(field);

    const coverCandidate = selectAutoApplyCoverCandidate(novel, primaryAssessment, candidates) || null;
    if (hasCachedCandidateCover(coverCandidate)) { plan.cover = coverCandidate.id; fields.push('cover'); }
    return {
      primary,
      pool,
      plan,
      fields:Array.from(new Set(fields)),
      coverCandidate,
      providerIds:Array.from(new Set(pool.map(item => String(item.candidate.providerId || '')).filter(Boolean))),
      pass:METADATA_CROSS_PROVIDER_FIELD_COMPOSITION_PASS
    };
  }

  function compositionRichness(composition, novel) {
    const candidates = composition && composition.pool ? composition.pool.map(item => item.candidate) : [];
    const plan = composition && composition.plan || {};
    const listCount = field => {
      const ids = Array.isArray(plan[field]) ? plan[field] : [];
      const seen = new Set();
      for (const candidateId of ids) {
        const candidate = candidates.find(item => item.id === candidateId);
        for (const raw of Array.isArray(candidate && candidate.data && candidate.data[field]) ? candidate.data[field] : []) {
          const key = clean(raw, 100).normalize('NFKC').toLocaleLowerCase('ko-KR');
          if (key) seen.add(key);
        }
      }
      return seen.size;
    };
    const synopsisCandidate = candidates.find(item => item.id === plan.synopsis);
    const synopsisLength = clean(synopsisCandidate && synopsisCandidate.data && synopsisCandidate.data.synopsis, 8000).replace(/\s+/g, '').length;
    const hasAuthor = !clean(novel && novel.author, 300) || !!plan.author;
    const score = [plan.title, hasAuthor, synopsisLength >= 120, plan.cover, listCount('genres') >= 1, listCount('tags') >= 3, plan.publicationStatus]
      .filter(Boolean).length;
    return {
      saturated:score >= 7,
      score,
      synopsisLength,
      genreCount:listCount('genres'),
      tagCount:listCount('tags'),
      hasCover:!!plan.cover,
      hasStatus:!!plan.publicationStatus
    };
  }

  function selectAutoApplyCoverCandidate(novel, primaryAssessment, candidates = []) {
    const primary = primaryAssessment && primaryAssessment.candidate;
    if (!primary) return null;
    if (hasCachedCandidateCover(primary)) return primary;
    const ranked = (Array.isArray(candidates) ? candidates : [])
      .map(candidate => ({ candidate, assessment:autoApplyAssessment(novel, candidate, candidates) }))
      // Cover composition has a narrower safety contract than full metadata auto-apply.
      // A secondary provider may have a trustworthy cached cover even when its overall
      // candidate matchScore is below that provider's auto-apply threshold. Keep the
      // provider enabled/auto-apply policy gate, but do not require assessment.eligible;
      // title/author compatibility below is the authority for cross-provider cover use.
      .filter(item => item.assessment.provider
        && item.assessment.provider.enabled
        && item.assessment.provider.autoApply !== false
        && item.assessment.reason !== 'adapter_revision_stale'
        && item.assessment.reason !== 'exact_title_author_ambiguous'
        && hasCachedCandidateCover(item.candidate))
      .filter(item => coverCompositionCompatibility(novel, primary, item.candidate, item.assessment).compatible)
      .sort((left, right) => {
        const leftPriority = Number.isFinite(Number(left.assessment.provider && left.assessment.provider.priority)) ? Number(left.assessment.provider.priority) : 999;
        const rightPriority = Number.isFinite(Number(right.assessment.provider && right.assessment.provider.priority)) ? Number(right.assessment.provider.priority) : 999;
        return Number(right.assessment.matchScore) - Number(left.assessment.matchScore)
          || leftPriority - rightPriority
          || String(right.candidate.updatedAt || right.candidate.createdAt || '').localeCompare(String(left.candidate.updatedAt || left.candidate.createdAt || ''));
      });
    return ranked[0] && ranked[0].candidate || null;
  }

  function staleCompositionFields(novel, composition, candidates = []) {
    const existing = store.getAppliedForNovel(novel);
    if (!existing || String(existing.providerId || '') === 'manual') return [];
    const currentIds = new Set((Array.isArray(candidates) ? candidates : []).map(item => String(item && item.id || '')).filter(Boolean));
    if (!currentIds.size) return [];
    const planned = new Set(composition && Array.isArray(composition.fields) ? composition.fields : []);
    const previousFields = Array.isArray(existing.fields) ? existing.fields : [];
    const sourceIdsForField = field => {
      const raw = existing.fieldSources && existing.fieldSources[field];
      const entries = Array.isArray(raw) ? raw : raw ? [raw] : [];
      const ids = entries.map(item => String(item && item.id || '')).filter(Boolean);
      if (ids.length) return ids;
      if (field === 'cover' && existing.coverCandidateId) return [String(existing.coverCandidateId)];
      return existing.candidateId ? [String(existing.candidateId)] : [];
    };
    return previousFields.filter(field => {
      if (!field || planned.has(field)) return false;
      const sourceIds = sourceIdsForField(field);
      return sourceIds.length > 0 && sourceIds.every(id => currentIds.has(id));
    });
  }

  function applyAutoAssessment(novel, assessment, candidates = []) {
    if (!assessment || !assessment.candidate || assessment.eligible !== true) return null;
    const composition = buildAutoCompositionPlan(novel, assessment, candidates);
    if (composition && composition.fields.length && typeof store.applyCandidateComposition === 'function') {
      const clearFields = staleCompositionFields(novel, composition, candidates);
      const applied = store.applyCandidateComposition(novel, assessment.candidate.id, composition.plan, composition.fields, { clearFields });
      return { applied, coverCandidate:composition.coverCandidate || assessment.candidate, fields:composition.fields, clearFields, composition };
    }
    const coverCandidate = selectAutoApplyCoverCandidate(novel, assessment, candidates) || assessment.candidate;
    const fields = Array.from(new Set([
      ...(Array.isArray(assessment.fields) ? assessment.fields : []),
      ...(hasCachedCandidateCover(coverCandidate) ? ['cover'] : [])
    ]));
    const applied = typeof store.applyCandidateGroup === 'function'
      ? store.applyCandidateGroup(novel, assessment.candidate.id, coverCandidate.id, fields)
      : store.applyCandidate(novel, assessment.candidate.id, fields);
    return { applied, coverCandidate, fields, composition:null };
  }

  async function autoApplyBestCandidate(novel, candidates = [], options = {}) {
    const existing = store.getAppliedForNovel(novel);
    const availableCandidates = Array.isArray(candidates) ? candidates.filter(item => item && item.id) : [];
    if (existing) {
      if (options.refreshExisting !== true || String(existing.providerId || '') === 'manual') {
        return { applied:existing, reused:true, refreshed:false, assessment:null, candidate:null, composition:null };
      }
      const existingPrimary = availableCandidates.find(candidate => String(candidate.id || '') === String(existing.candidateId || ''));
      if (!existingPrimary) return { applied:existing, reused:true, refreshed:false, assessment:null, candidate:null, composition:null };
      const assessment = autoApplyAssessment(novel, existingPrimary, availableCandidates);
      if (!assessment || assessment.eligible !== true) {
        return { applied:existing, reused:true, refreshed:false, assessment, candidate:null, composition:null, compositionSafetyPass:METADATA_COMPOSITION_SAFETY_PASS };
      }
      const composed = applyAutoAssessment(novel, assessment, availableCandidates);
      if (!composed) return { applied:existing, reused:true, refreshed:false, assessment, candidate:null, composition:null, compositionSafetyPass:METADATA_COMPOSITION_SAFETY_PASS };
      if (options.flush === true) await store.flush();
      return {
        applied:composed.applied,
        candidate:existingPrimary,
        coverCandidate:composed.coverCandidate,
        assessment,
        composition:composed.composition || null,
        reused:false,
        refreshed:true,
        pass:METADATA_AUTO_APPLY_RECOVERY_PASS,
        coverCompositionPass:METADATA_CROSS_PROVIDER_COVER_COMPOSITION_PASS,
        fieldCompositionPass:composed.composition ? METADATA_CROSS_PROVIDER_FIELD_COMPOSITION_PASS : null
      };
    }
    const assessment = selectAutoApplyCandidate(novel, availableCandidates);
    if (!assessment) return null;
    const composed = applyAutoAssessment(novel, assessment, availableCandidates);
    if (!composed) return null;
    if (options.flush === true) await store.flush();
    return {
      applied:composed.applied,
      candidate:assessment.candidate,
      coverCandidate:composed.coverCandidate,
      assessment,
      composition:composed.composition || null,
      reused:false,
      refreshed:false,
      pass:METADATA_AUTO_APPLY_RECOVERY_PASS,
      coverCompositionPass:METADATA_CROSS_PROVIDER_COVER_COMPOSITION_PASS,
      fieldCompositionPass:composed.composition ? METADATA_CROSS_PROVIDER_FIELD_COMPOSITION_PASS : null
    };
  }
  const browserCapture = createMetadataBrowserCaptureService({
    store,
    coverService,
    describeProviders:listProviders,
    finalizeImport:async (novel,candidate) => {
      const result = await autoApplyBestCandidate(novel, [candidate]);
      store.recordCollectionOutcome?.(novel, false);
      return {
        applied:publicApplied(result && result.applied),
        autoApplied:!!(result && result.candidate),
        autoApplyReason:result && result.assessment && result.assessment.reason || null,
        autoApplyPass:METADATA_AUTO_APPLY_POLICY_PASS
      };
    },
    synopsisMax:8000
  });

  const providerCollectionCoordinator = createMetadataProviderCollectionCoordinator({
    store,
    transport,
    coverService,
    logger,
    playwrightService,
    searchLimit,
    autoApplyThreshold,
    random,
    now,
    delay,
    effectiveProviderSettings,
    resolveRuntimeDirectMetadataTarget,
    getEnabledProvider,
    listProviders,
    runtimeProvider,
    providerDescriptor,
    selectAutoApplyCandidate,
    hasCachedCandidateCover,
    hydrateCompatibleCoverCandidate,
    buildAutoCompositionPlan,
    compositionRichness,
    autoApplyBestCandidate,
    liveCompetitionPass:METADATA_SCORE_FIRST_LIVE_COMPETITION_PASS,
    autoApplyPolicyPass:METADATA_AUTO_APPLY_POLICY_PASS
  });
  const {
    collectDirect,
    processSearchJob:untrackedSearchJob,
    probeProvider
  } = providerCollectionCoordinator;
  const processSearchJob = (job, context) => trackMetadataCollection(store, job.novel, () => untrackedSearchJob(job, context), context);
  cacheCandidateCover = providerCollectionCoordinator.cacheCandidateCover;

  const bulkCoordinator = createMetadataBulkJobCoordinator({
    bulkDir,
    store,
    enrichNovel:novel => store.enrichNovel(novel),
    processSearchJob,
    autoApplyBestCandidate,
    autoApplyAssessment,
    selectAutoApplyCandidate,
    hasCachedCandidateCover,
    hydrateCompatibleCoverCandidate,
    applyAutoAssessment,
    bulkJobType:BULK_JOB_TYPE,
    applyPendingJobType:APPLY_PENDING_JOB_TYPE,
    passes:{
      bulkApply:METADATA_BULK_APPLY_PASS,
      restartResume:METADATA_BULK_RESTART_RESUME_PASS,
      collectedSkip:METADATA_BULK_COLLECTED_SKIP_PASS,
      autoApplyRecovery:METADATA_AUTO_APPLY_RECOVERY_PASS,
      refreshComposition:METADATA_BULK_REFRESH_COMPOSITION_PASS,
      rediscoverAll:METADATA_BULK_REDISCOVER_ALL_PASS
    }
  });
  const {
    writeBulkBatch,
    writePendingApplyBatch,
    removeBulkBatch,
    processBulkJob,
    processPendingApplyJob
  } = bulkCoordinator;


  async function processJob(job, context) {
    if (!enabled) throw Object.assign(new Error('METADATA_FETCH_ENABLED=0 상태입니다.'), { code:'METADATA_FETCH_DISABLED' });
    try {
      if (job.type === BULK_JOB_TYPE) return await processBulkJob(job, context);
      if (job.type === APPLY_PENDING_JOB_TYPE) return await processPendingApplyJob(job, context);
      if (job.mode === 'cover-retry') return await coverRetryJobs.processCoverRetry(job, context);
      if (job.mode === 'direct') return await trackMetadataCollection(store, job.novel, () => collectDirect(job, context), context);
      return await processSearchJob(job, context);
    } finally {
      await store.flush();
    }
  }

  const queue = createMetadataQueueService({
    resourceScheduler:options.resourceScheduler,
    storePath:queuePath,
    concurrency:options.concurrency,
    maxJobs:options.maxJobs,
    pollMs:options.pollMs,
    maxAttempts:options.maxAttempts,
    handler:(job,context) => {
      if (typeof options.authorizeJob !== 'function') return processJob(job,context);
      const allowed = () => options.authorizeJob(job) === true;
      return withMetadataWriteAuthority(allowed,() => processJob(job,{ ...context,assertNotCancelled:() => {
        context.assertNotCancelled();
        require('./metadata-write-authority').assertMetadataWriteAuthority();
      } }));
    }
  });

  store.importCollectionHistory?.(queue.all());

  const coverRetryJobs = require('./metadata-cover-retry-jobs').createMetadataCoverRetryJobs({store, getEnabledProvider, cacheCandidateCover, runProviderCollection:providerCollectionCoordinator.runProviderCollection, enabled, enqueue:input => queue.enqueueDurable(input, {deferSchedule:false})});

  bulkCoordinator.reconcileBulkBatchesOnStartup(queue);
  queue.start();

  function buildCollectJobInput(novel, input = {}, requestedBy = '') {
    if (!enabled) throw Object.assign(new Error('metadata fetch is disabled'), { code:'METADATA_FETCH_DISABLED' });
    const mode = input.url ? 'direct' : 'search';
    if (mode === 'direct' && !resolveRuntimeDirectMetadataTarget(input.url)) throw Object.assign(new Error('지원되는 공식 작품 상세 URL이 아닙니다.'), { code:'METADATA_DIRECT_URL_UNSUPPORTED' });
    return {
      type:'collect',
      mode,
      novel:snapshotNovel(store.enrichNovel(novel)),
      targetUrl:mode === 'direct' ? String(input.url).trim().slice(0,2048) : '',
      providerIds:normalizeProviderIds(input.providerIds),
      fallbackProviders:mode === 'search',
      requestedBy:String(requestedBy || '')
    };
  }

  async function collect(novel, input = {}, requestedBy = '') {
    const job = typeof queue.enqueueDurable === 'function'
      ? await queue.enqueueDurable(buildCollectJobInput(novel, input, requestedBy), { deferSchedule:false })
      : queue.enqueue(buildCollectJobInput(novel, input, requestedBy), { deferSchedule:true });
    if (typeof queue.enqueueDurable !== 'function') { await queue.flush(); queue.wake(); }
    return job;
  }

  async function collectMissing(novels, input = {}, requestedBy = '') {
    if (!enabled) throw Object.assign(new Error('metadata fetch is disabled'), { code:'METADATA_FETCH_DISABLED' });
    const providerIds = normalizeProviderIds(input.providerIds);
    const dedupeInput = { type:BULK_JOB_TYPE, mode:'search', bulkScope:String(input.bulkScope || 'missing-all').slice(0,100), providerIds };
    const active = queue.findActive(dedupeInput);
    if (active) return { count:Number(active.total) || 0, job:active, reused:true };
    const batch = await writeBulkBatch(novels, { retryTimes:input.retryTimes });
    if (!batch.count) return { count:0, job:null, reused:false, recoveredApplied:batch.recoveredApplied || 0, pendingCandidates:batch.pendingCandidates || 0, autoApplyPass:METADATA_AUTO_APPLY_RECOVERY_PASS };
    const jobInput = {
      ...dedupeInput,
      batchId:batch.batchId,
      total:batch.count,
      cursor:0,
      batchOffset:0,
      succeeded:0,
      failed:0,
      empty:0,
      skipped:0,
      autoApplied:0,
      candidateOnly:0,
      recoveredApplied:0,
      pendingCandidates:Number(batch.pendingCandidates) || 0,
      nextAttemptAt:Number(input.nextAttemptAt)||null,
      requestedBy:String(requestedBy || '')
    };
    const job = typeof queue.enqueueDurable === 'function'
      ? await queue.enqueueDurable(jobInput, { deferSchedule:false })
      : queue.enqueue(jobInput, { deferSchedule:true });
    if (typeof queue.enqueueDurable !== 'function') { await queue.flush(); queue.wake(); }
    if (job.batchId !== batch.batchId) await removeBulkBatch(batch.batchId);
    return { count:Number(job.total) || batch.count, job, reused:job.batchId !== batch.batchId, recoveredApplied:batch.recoveredApplied || 0, pendingCandidates:batch.pendingCandidates || 0, autoApplyPass:METADATA_AUTO_APPLY_RECOVERY_PASS };
  }

  async function refreshAll(novels, input = {}, requestedBy = '') {
    if (!enabled) throw Object.assign(new Error('metadata fetch is disabled'), { code:'METADATA_FETCH_DISABLED' });
    const providerIds = normalizeProviderIds(input.providerIds);
    const rediscoverAll = input.rediscoverAll === true;
    const dedupeInput = { type:BULK_JOB_TYPE, mode:'refresh', bulkScope:String(input.bulkScope || 'refresh-all').slice(0,100), providerIds, rediscoverAll };
    const active = queue.findActive(dedupeInput);
    if (active) return { count:Number(active.total) || 0, job:active, reused:true, pass:rediscoverAll ? METADATA_BULK_REDISCOVER_ALL_PASS : METADATA_BULK_REFRESH_COMPOSITION_PASS };
    const batch = await writeBulkBatch(novels, { refreshAll:true, rediscoverAll, retryTimes:input.retryTimes });
    if (!batch.count) return { count:0, job:null, reused:false, pass:rediscoverAll ? METADATA_BULK_REDISCOVER_ALL_PASS : METADATA_BULK_REFRESH_COMPOSITION_PASS };
    const jobInput = {
      ...dedupeInput, batchId:batch.batchId, total:batch.count, cursor:0, batchOffset:0,
      succeeded:0, failed:0, empty:0, skipped:0, autoApplied:0, candidateOnly:0, recoveredApplied:0, pendingCandidates:0,
      nextAttemptAt:Number(input.nextAttemptAt)||null,
      requestedBy:String(requestedBy || '')
    };
    const job = typeof queue.enqueueDurable === 'function'
      ? await queue.enqueueDurable(jobInput, { deferSchedule:false })
      : queue.enqueue(jobInput, { deferSchedule:true });
    if (typeof queue.enqueueDurable !== 'function') { await queue.flush(); queue.wake(); }
    if (job.batchId !== batch.batchId) await removeBulkBatch(batch.batchId);
    return { count:Number(job.total) || batch.count, job, reused:job.batchId !== batch.batchId, pass:rediscoverAll ? METADATA_BULK_REDISCOVER_ALL_PASS : METADATA_BULK_REFRESH_COMPOSITION_PASS };
  }

  async function retryBulkFailures(job, visibleNovels, requestedBy) {
    const finishedAt = Date.parse(job.finishedAt || job.updatedAt) || 0;
    const failures = new Map(job.retryableFailures || (job.recentFailures || [])
      .filter(item => item.retryable && !item.actionRequired)
      .map(item => [item.novelId, finishedAt + (Number(item.retryAfterSeconds) || 0) * 1000]));
    const retryAt = novel => Number(failures.get(String(novel.id))) || 0;
    const novels = visibleNovels.filter(novel => failures.has(String(novel.id))).sort((a,b) => retryAt(a) - retryAt(b));
    if (!novels.length) return { count:0, job:null };
    const options = { providerIds:job.providerIds, rediscoverAll:job.rediscoverAll, nextAttemptAt:retryAt(novels[0]), retryTimes:failures,
      bulkScope:`retry-${job.id}-${crypto.createHash('sha256').update(JSON.stringify(novels.map(novel => novel.id).sort())).digest('hex').slice(0,24)}` };
    return job.mode === 'refresh' ? refreshAll(novels, options, requestedBy) : collectMissing(novels, options, requestedBy);
  }

  async function applyPending(novels, requestedBy = '') {
    const dedupeInput = { type:APPLY_PENDING_JOB_TYPE, mode:'apply', bulkScope:'pending-candidates' };
    const active = queue.findActive(dedupeInput);
    if (active) return { count:Number(active.total) || 0, job:active, reused:true, manualReview:Number(active.manualReview) || 0, pass:METADATA_BULK_APPLY_PASS };
    const batch = await writePendingApplyBatch(novels);
    if (!batch.count) return { count:0, job:null, reused:false, manualReview:batch.manualReview || 0, pass:METADATA_BULK_APPLY_PASS };
    const jobInput = {
      ...dedupeInput,
      batchId:batch.batchId,
      total:batch.count,
      cursor:0,
      batchOffset:0,
      appliedCount:0,
      skipped:0,
      failed:0,
      manualReview:Number(batch.manualReview) || 0,
      requestedBy:String(requestedBy || '')
    };
    const job = typeof queue.enqueueDurable === 'function'
      ? await queue.enqueueDurable(jobInput, { deferSchedule:false })
      : queue.enqueue(jobInput, { deferSchedule:true });
    if (typeof queue.enqueueDurable !== 'function') { await queue.flush(); queue.wake(); }
    if (job.batchId !== batch.batchId) await removeBulkBatch(batch.batchId);
    return { count:Number(job.total) || batch.count, job, reused:job.batchId !== batch.batchId, manualReview:Number(batch.manualReview) || 0, pass:METADATA_BULK_APPLY_PASS };
  }

  function getNovelMetadata(novel, options = {}) {
    const rawCandidates = store.listCandidatesForNovel(novel, 100);
    const candidateGroups = buildCandidateGroups(novel, rawCandidates);
    return {
      applied:publicApplied(store.getAppliedForNovel(novel)),
      candidates:rawCandidates.slice(0,30).map(publicCandidateWithSettings),
      candidateGroups:candidateGroups.map(publicCandidateGroup),
      candidateCount:rawCandidates.length,
      candidateGroupCount:candidateGroups.length,
      groupedCandidateCount:candidateGroups.reduce((total, group) => total + Math.max(0, Number(group.count || 0) - 1), 0),
      ...(options.includeProviders === false ? {} : { providers:listProviders() }),
      fields:store.fields,
      enabled,
      pass:METADATA_COLLECTION_PASS,
      candidateGroupPass:METADATA_EQUIVALENT_GROUP_PASS
    };
  }

  function requesterIdsForJob(job = {}) {
    return Array.from(new Set([...(Array.isArray(job.requesters) ? job.requesters : []), job.requestedBy].map(value => String(value || '').trim()).filter(Boolean)));
  }

  async function cancelJob(jobId) {
    const job = queue.cancel(jobId);
    if (!job) return null;
    await queue.flush();
    if ([BULK_JOB_TYPE, APPLY_PENDING_JOB_TYPE].includes(job.type) && job.status === 'cancelled') await removeBulkBatch(job.batchId);
    return job;
  }

  function jobHistorySearchText(job) {
    if (!job || typeof job !== 'object') return '';
    const revision = String(job.updatedAt || '') + '|' + String(job.status || '') + '|' + String(job.message || '') + '|' + String(job.lastError || '');
    const cached = jobSearchTextCache.get(job);
    if (cached && cached.revision === revision) return cached.value;
    const value = [job.id, job.type, job.status, job.message, job.lastError, job.novel?.id, job.novel?.title, ...(Array.isArray(job.providerIds) ? job.providerIds : [])]
      .map(item => String(item || '').toLowerCase()).join(' ');
    jobSearchTextCache.set(job, { revision, value });
    return value;
  }

  function smallestHistoryCandidate(sources = []) {
    let selected = null;
    for (const source of sources) {
      if (!source || !Array.isArray(source.jobs)) continue;
      if (!selected || source.jobs.length < selected.jobs.length) selected = source;
    }
    return selected;
  }

  function indexedHistoryCandidates({ owner, actor, status, type, provider, terminalStatus }) {
    const sources = [];
    if (!owner && typeof queue.allNewestForRequester === 'function') {
      const jobs = terminalStatus && typeof queue.allFinishedNewestForRequester === 'function'
        ? queue.allFinishedNewestForRequester(actor)
        : queue.allNewestForRequester(actor);
      sources.push({ jobs, kind:terminalStatus ? 'requester-finished' : 'requester' });
    } else if (terminalStatus && typeof queue.allFinishedNewest === 'function') {
      sources.push({ jobs:queue.allFinishedNewest(), kind:'finished' });
    }
    if (status && typeof queue.allNewestByStatus === 'function') sources.push({ jobs:queue.allNewestByStatus(status), kind:'status' });
    if (type && typeof queue.allNewestByType === 'function') sources.push({ jobs:queue.allNewestByType(type), kind:'type' });
    if (provider && typeof queue.allNewestByProvider === 'function') sources.push({ jobs:queue.allNewestByProvider(provider), kind:'provider' });
    return smallestHistoryCandidate(sources);
  }

  function listJobsPage(options = {}) {
    const owner = options.owner === true;
    const actor = String(options.requestedBy || '').trim();
    const status = String(options.status || '').trim().toLowerCase();
    const provider = String(options.provider || '').trim().toLowerCase();
    const type = String(options.type || '').trim().toLowerCase();
    const query = String(options.query || '').trim().toLowerCase().slice(0,120);
    const offset = Math.max(0, Number(options.offset) || 0);
    const limit = Math.max(1, Math.min(200, Number(options.limit) || 50));
    const activeOnly = options.activeOnly === true;
    const requestedJobIds = Array.from(new Set((Array.isArray(options.jobIds) ? options.jobIds : []).map(value => String(value || '').trim()).filter(Boolean))).slice(0, 100);
    const terminalStatus = status && !['queued','running'].includes(status);
    let jobs;
    let indexedCandidateKind = '';
    if (activeOnly && typeof queue.allActiveNewest === 'function') {
      const byId = new Map(queue.allActiveNewest().map(job => [String(job.id || ''), job]));
      for (const jobId of requestedJobIds) {
        const job = queue.get(jobId);
        if (job && (owner || requesterIdsForJob(job).includes(actor))) byId.set(String(job.id || ''), job);
      }
      jobs = Array.from(byId.values()).sort((a,b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    } else {
      const indexed = indexedHistoryCandidates({ owner, actor, status, type, provider, terminalStatus });
      if (indexed) { jobs = indexed.jobs; indexedCandidateKind = indexed.kind; }
      else jobs = queue.allNewest();
    }

    const noFilters = !status && !provider && !type && !query;
    if (!activeOnly && noFilters) {
      const total = jobs.length;
      const page = jobs.slice(offset, offset + limit);
      return {
        jobs:page,
        total,
        nextOffset:offset + page.length < total ? offset + page.length : null,
        activeOnly:false,
        pass:queue.historyIndexPass || queue.queryScanPass || 'metadata-queue-history-index'
      };
    }

    const page = [];
    let total = 0;
    for (const job of jobs) {
      if (!owner && !requesterIdsForJob(job).includes(actor)) continue;
      if (status && String(job.status || '').toLowerCase() !== status) continue;
      if (type && String(job.type || '').toLowerCase() !== type) continue;
      if (provider) {
        const ids = normalizeProviderIds(job.providerIds || job.providers || job.providerId || []);
        const providerMatch = ids.some(id => String(id).toLowerCase() === provider)
          || (Array.isArray(job.recentFailures) && job.recentFailures.some(item => Array.isArray(item?.attempts) && item.attempts.some(attempt => String(attempt?.providerId || '').toLowerCase() === provider)));
        if (!providerMatch) continue;
      }
      if (query && !jobHistorySearchText(job).includes(query)) continue;
      if (total >= offset && page.length < limit) page.push(job);
      total += 1;
    }
    return { jobs:page, total, nextOffset:offset + page.length < total ? offset + page.length : null, activeOnly, pass:activeOnly ? (queue.activePollPass || 'metadata-queue-active-poll') : (indexedCandidateKind ? (queue.filterIndexPass || queue.historyIndexPass || 'metadata-queue-filter-index') : (queue.historyIndexPass || queue.queryScanPass || 'metadata-queue-query-scan')), candidateKind:indexedCandidateKind, candidateCount:Array.isArray(jobs) ? jobs.length : 0 };
  }

  function queueStatusForRequester(requestedBy) {
    const actor = String(requestedBy || '').trim();
    const activeSource = typeof queue.allActiveNewest === 'function' ? queue.allActiveNewest() : [];
    let queued = 0;
    let running = 0;
    let active = 0;
    for (const job of activeSource) {
      if (!requesterIdsForJob(job).includes(actor)) continue;
      active += 1;
      if (job.status === 'queued') queued += 1;
      if (job.status === 'running') running += 1;
    }
    return { scoped:true, active, queued, running, total:active, pass:queue.activePollPass || 'metadata-queue-active-poll' };
  }

  return {
    collect,
    retryCandidateCover:coverRetryJobs.retryCandidateCover,
    collectMissing,
    refreshAll,
    retryBulkFailures,
    applyPending,
    getNovelMetadata,
    applyCandidate:async (novel,candidateId,fields) => {
      const applied = typeof store.applyCandidateDurably === 'function'
        ? await store.applyCandidateDurably(novel,candidateId,fields)
        : (store.applyCandidate(novel,candidateId,fields), await store.flush(), store.getAppliedForNovel(novel));
      return publicApplied(applied);
    },
    applyCandidateGroup:async (novel,groupId,fields) => {
      const group = findCandidateGroup(novel,groupId);
      const coverRepresentativeId = String(group.coverRepresentativeId || group.representativeId || '');
      const applied = typeof store.applyCandidateGroupDurably === 'function'
        ? await store.applyCandidateGroupDurably(novel,group.representativeId,coverRepresentativeId,fields)
        : typeof store.applyCandidateDurably === 'function'
          ? await store.applyCandidateDurably(novel,group.representativeId,fields)
          : (store.applyCandidate(novel,group.representativeId,fields), await store.flush(), store.getAppliedForNovel(novel));
      return { applied:publicApplied(applied), group:publicCandidateGroup(group) };
    },
    removeCandidate:async (novel,candidateId) => {
      const removed = typeof store.removeCandidateDurably === 'function'
        ? await store.removeCandidateDurably(novel,candidateId)
        : (store.removeCandidate(novel,candidateId), await store.flush(), true);
      return publicCandidateWithSettings(removed);
    },
    removeCandidateGroup:async (novel,groupId) => {
      const group = findCandidateGroup(novel,groupId);
      const removed = typeof store.removeCandidateGroupDurably === 'function'
        ? await store.removeCandidateGroupDurably(novel,group._candidateIds)
        : await Promise.all(group._candidateIds.map(candidateId => store.removeCandidateDurably(novel,candidateId)));
      return { group:publicCandidateGroup(group), removedCount:Array.isArray(removed) ? removed.length : group._candidateIds.length, pass:METADATA_EQUIVALENT_GROUP_PASS };
    },
    saveManualMetadata:async (novel,input) => {
      if (typeof store.saveManualMetadataDurably === 'function') await store.saveManualMetadataDurably(novel,input);
      else { store.saveManualMetadata(novel,input); await store.flush(); }
      return publicApplied(store.getAppliedForNovel(novel));
    },
    listOrphanAppliedRecords:(library,opts)=>store.listOrphanAppliedRecords(library,opts),
    relinkAppliedRecord:async(novel,recordId,revision,library)=>publicApplied(await store.relinkAppliedRecordDurably(novel,recordId,revision,library)),
    getAppliedRecord:novel => publicApplied(store.getAppliedForNovel(novel)),
    inheritVariantMetadataDurably:(novels, presentation) => typeof store.inheritVariantMetadataDurably === 'function'
      ? store.inheritVariantMetadataDurably(novels, presentation)
      : Promise.resolve({ copied:0 }),
    removeApplied:async novel => typeof store.removeAppliedDurably === 'function'
      ? store.removeAppliedDurably(novel)
      : (store.removeApplied(novel), await store.flush()),
    getCollectionState:novel => store.getCollectionState?.(novel) || { failed:false, review:false },
    getCollectionRevision:() => store.getCollectionRevision?.() || String(store.getRevision()),
    enrichNovel:novel => store.enrichNovel(novel),
    getRevision:() => store.getRevision(),
    getPresentationRevision:() => typeof store.getAppliedRevision === 'function' ? store.getAppliedRevision() : store.getRevision(),
    getPresentationChangesSince:revision => typeof store.getAppliedPresentationChangesSince === 'function'
      ? store.getAppliedPresentationChangesSince(revision)
      : { complete:false, fromRevision:Math.max(0, Number(revision) || 0), toRevision:typeof store.getAppliedRevision === 'function' ? store.getAppliedRevision() : store.getRevision(), changes:[] },
    listProviders,
    getRuntimeProvider:runtimeProvider,
    setProviderSettings:async (providerId,patch) => {
      if (!runtimeProvider(providerId)) throw Object.assign(new Error('metadata provider not found'), { code:'METADATA_PROVIDER_NOT_FOUND' });
      const saved = await (typeof store.setProviderSettingsDurably === 'function'
        ? store.setProviderSettingsDurably(providerId,patch)
        : (store.setProviderSettings(providerId,patch), await store.flush(), store.getProviderSettings(providerId)));
      if (saved.enabled === false) providerCollectionCoordinator.disableProvider(providerId);
      return saved;
    },
    saveProviderDefinition:async (providerId,input = {}) => {
      const id = String(providerId || input.id || '');
      const base = getBuiltinMetadataProvider(id);
      const kind = base ? 'builtin' : 'custom';
      const previous = providerDefinition(base ? id : (id.startsWith('custom-') ? id : `custom-${id}`));
      const normalized = normalizeDefinition({ ...input, id, kind, revision:Math.min(9999, Math.max(1, Number(previous?.revision) || 0) + 1), updatedAt:new Date().toISOString() }, { kind, id, name:input.name || base?.name });
      const savedId = normalized.id;
      if(!base&&!previous&&typeof store.setProviderSettingsDurably==='function')await store.setProviderSettingsDurably(savedId,{enabled:false,autoApply:false,priority:input.priority||100});
      if (typeof store.setProviderDefinitionDurably === 'function') await store.setProviderDefinitionDurably(savedId, normalized);
      else { store.setProviderDefinition(savedId, normalized); await store.flush(); }
      if (!base && typeof store.setProviderSettingsDurably === 'function') {
        const patch={};
        if(!previous||Object.prototype.hasOwnProperty.call(input,'enabled'))patch.enabled=input.enabled!==false;
        if(!previous||Object.prototype.hasOwnProperty.call(input,'autoApply'))patch.autoApply=input.autoApply===true;
        if(!previous||Object.prototype.hasOwnProperty.call(input,'priority'))patch.priority=input.priority||100;
        if(Object.keys(patch).length)await store.setProviderSettingsDurably(savedId,patch);
      }
      return providerDescriptor(runtimeProvider(savedId));
    },
    resetProviderDefinition:async providerId => {
      const id = String(providerId || '');
      if (!getBuiltinMetadataProvider(id)) throw Object.assign(new Error('기본 공급자만 초기화할 수 있습니다.'), { code:'METADATA_PROVIDER_DEFINITION_RESET_INVALID' });
      if (typeof store.removeProviderDefinitionDurably === 'function') await store.removeProviderDefinitionDurably(id);
      else { store.removeProviderDefinition(id); await store.flush(); }
      return providerDescriptor(runtimeProvider(id));
    },
    removeCustomProvider:async providerId => {
      const id = String(providerId || '');
      const current = runtimeProvider(id);
      if (!current || current.providerKind !== 'custom') throw Object.assign(new Error('사용자 정의 공급자를 찾지 못했습니다.'), { code:'METADATA_PROVIDER_NOT_FOUND' });
      if (typeof store.removeProviderDefinitionDurably === 'function') await store.removeProviderDefinitionDurably(id);
      else { store.removeProviderDefinition(id); await store.flush(); }
      return true;
    },
    probeProvider,
    listJobs:limit => queue.list(limit),
    listJobsPage,
    listJobsForRequester:(requestedBy,limit = 100) => {
      const actor = String(requestedBy || '').trim();
      const cap = Math.max(1, Math.min(500, Number(limit) || 100));
      const source = typeof queue.allNewestForRequester === 'function' ? queue.allNewestForRequester(actor) : queue.allNewest();
      if (typeof queue.allNewestForRequester === 'function') return source.slice(0, cap);
      const out = [];
      for (const job of source) {
        if (!requesterIdsForJob(job).includes(actor)) continue;
        out.push(job);
        if (out.length >= cap) break;
      }
      return out;
    },
    getJob:jobId => queue.get(jobId),
    cancelJob,
    createBrowserCapturePairing:(novel,actorId) => browserCapture.createPairing(novel,actorId),
    importBrowserCapture:async (novel,actorId,token,capture) => {
      const result = await browserCapture.importCapture(novel,actorId,token,capture);
      return { ...result, candidate:publicCandidateWithSettings(result.candidate) };
    },
    queueStatus:() => ({ ...queue.status(), store:store.getPersistenceStatus() }),
    isBulkBatchReferenced:batchId => bulkCoordinator.isBatchWriting(batchId) || queue.allActiveNewest().some(job=>String(job.batchId || '')===batchId),
    runtimeMemoryStatus:() => {
      const queueState = queue.status();
      const storeState = typeof store.getRuntimeMemoryStatus === 'function' ? store.getRuntimeMemoryStatus() : {};
      return {
        pass:'v858-metadata-runtime-memory-status-pass',
        queueTotalJobs:Math.max(0, Number(queueState.total) || 0),
        queueActiveJobs:Math.max(0, Number(queueState.activeSnapshotJobs) || Number(queueState.active) || 0),
        queueQueuedJobs:Math.max(0, Number(queueState.queued) || 0),
        queueRunningJobs:Math.max(0, Number(queueState.running) || 0),
        queueActiveRuns:Math.max(0, Number(queueState.activeRuns) || 0),
        ...storeState
      };
    },
    queueStatusForRequester,
    metadataStorageStats:() => typeof store.getStorageStats === 'function' ? store.getStorageStats() : null,
    metadataStorageStatsSummary:() => typeof store.getStorageStatsSummary === 'function' ? store.getStorageStatsSummary() : (typeof store.getStorageStats === 'function' ? store.getStorageStats() : null),
    planMetadataCandidateCleanup:(policy = {}, context = {}) => typeof store.buildCandidateCleanupPlanAsync === 'function'
      ? store.buildCandidateCleanupPlanAsync({ ...policy, dryRun:true }, context)
      : (typeof store.buildCandidateCleanupPlan === 'function' ? Promise.resolve(store.buildCandidateCleanupPlan({ ...policy, dryRun:true }, context)) : Promise.resolve(null)),
    cleanupMetadataCandidates:(policy = {}, context = {}) => typeof store.cleanupCandidatesDurably === 'function'
      ? store.cleanupCandidatesDurably({ ...policy, dryRun:false }, context)
      : Promise.reject(Object.assign(new Error('metadata candidate maintenance is unavailable'), { code:'METADATA_MAINTENANCE_UNAVAILABLE' })),
    rewriteMetadataCompressedStore:() => typeof store.rewriteCompressedDurably === 'function'
      ? store.rewriteCompressedDurably()
      : Promise.reject(Object.assign(new Error('metadata compression is unavailable'), { code:'METADATA_MAINTENANCE_UNAVAILABLE' })),
    stop:async () => {
      await queue.stop();
      await store.close();
    },
    hasCoverAsset:assetId => store.hasCoverAsset(assetId),
    canAccessCover:(assetId,novels) => store.canAccessCover(assetId, novels),
    createCoverAccessScope:novels => store.createCoverAccessScope(novels),
    canAccessCoverWithScope:(assetId,scope) => store.canAccessCoverWithScope(assetId, scope),
    collectionCooldownRangeMs:[Math.round(requestIntervalMs * REQUEST_DELAY_MIN_MULTIPLIER), Math.round(requestIntervalMs * REQUEST_DELAY_MAX_MULTIPLIER)],
    requestDelayRangeMs:[Math.round(requestIntervalMs * REQUEST_DELAY_MIN_MULTIPLIER), Math.round(requestIntervalMs * REQUEST_DELAY_MAX_MULTIPLIER)],
    providerCooldownStatus:providerId => providerCollectionCoordinator.providerCooldownStatus(providerId),
    providerCooldownPass:METADATA_PROVIDER_COMPLETION_COOLDOWN_PASS,
    lowCpuCollectionPass:METADATA_LOW_CPU_COLLECTION_PASS,
    enabled,
    pass:METADATA_COLLECTION_PASS
  };
}

module.exports = {
  METADATA_COLLECTION_PASS,
  BULK_JOB_TYPE,
  APPLY_PENDING_JOB_TYPE,
  METADATA_BULK_APPLY_PASS,
  METADATA_BULK_RESTART_RESUME_PASS,
  METADATA_BULK_COLLECTED_SKIP_PASS,
  METADATA_AUTO_APPLY_RECOVERY_PASS,
  METADATA_SCORE_FIRST_LIVE_COMPETITION_PASS,
  METADATA_ABORT_SAFE_PACING_PASS,
  METADATA_PROVIDER_COMPLETION_COOLDOWN_PASS,
  METADATA_LOW_CPU_COLLECTION_PASS,
  METADATA_AUTO_APPLY_POLICY_PASS,
  METADATA_CROSS_PROVIDER_COVER_COMPOSITION_PASS,
  METADATA_CROSS_PROVIDER_FIELD_COMPOSITION_PASS,
  METADATA_BULK_REFRESH_COMPOSITION_PASS,
  METADATA_BULK_REDISCOVER_ALL_PASS,
  METADATA_COMPOSITION_SAFETY_PASS,
  METADATA_EDITION_VARIANT_PRIMARY_PASS,
  METADATA_BULK_JOB_COORDINATOR_PASS,
  METADATA_PROVIDER_COLLECTION_COORDINATOR_PASS,
  REQUEST_DELAY_MIN_MULTIPLIER,
  REQUEST_DELAY_MAX_MULTIPLIER,
  computeRandomRequestDelayMs,
  createProviderCompletionCooldownCoordinator,
  createMetadataService,
  snapshotNovel,
  candidateFields,
  METADATA_EQUIVALENT_GROUP_PASS,
  publicCandidate,
  publicApplied,
  classifyProviderFailure,
  looksLikeJavascriptShell
};
