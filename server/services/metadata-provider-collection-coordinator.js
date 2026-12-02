const { classifyMetadataRetry } = require('./metadata-retry-policy');
const { createMetadataBrowserResponseCache, providerRequestCacheKey } = require('./metadata-provider-request-cache');
const { deriveMetadataSearchCandidates, deriveMetadataSearchQueryVariants } = require('./metadata-search-terms');
const { metadataTitleSimilarity } = require('./metadata-site-adapters');
const { extractProviderCandidateTitleBadges, isEditionBadge, normalizeTitleNormalizationSettings } = require('./metadata-title-normalization');
const { clean, candidateFields, computeRandomRequestDelayMs, createProviderCompletionCooldownCoordinator, classifyProviderFailure, looksLikeJavascriptShell, normalizeProviderIds, createProviderPhaseTimings, measureProviderPhase } = require('./metadata-provider-runtime-utils');

const METADATA_PROVIDER_COLLECTION_COORDINATOR_PASS = 'v829-metadata-provider-collection-coordinator-pass';

function createMetadataProviderCollectionCoordinator(options = {}) {
  const {
    store, transport, coverService, logger = console, playwrightService = null,
    searchLimit = 5, autoApplyThreshold = 0.95, random = Math.random, now = Date.now, delay,
    effectiveProviderSettings, resolveRuntimeDirectMetadataTarget, getEnabledProvider,
    listProviders, runtimeProvider, providerDescriptor, selectAutoApplyCandidate,
    hasCachedCandidateCover, hydrateCompatibleCoverCandidate, buildAutoCompositionPlan,
    compositionRichness, autoApplyBestCandidate,
    liveCompetitionPass, autoApplyPolicyPass
  } = options;
  const requestCacheByContext = new WeakMap();
  const pendingByCache = new WeakMap();
  const MAX_CONTEXT_RESPONSES = 64;
  const activeByProvider = new Map();
  const browserFetch = createMetadataBrowserResponseCache(playwrightService);
  if (!store || !transport || !coverService) throw new Error('metadata provider collection dependencies are required');
  function randomRequestDelayMs(providerId) {
    const settings = effectiveProviderSettings(providerId);
    return computeRandomRequestDelayMs(settings.requestIntervalMs, random());
  }
  const providerCompletionCooldown = createProviderCompletionCooldownCoordinator({
    now,
    delay,
    cooldownMsForProvider:randomRequestDelayMs
  });
  function disableProvider(providerId) {
    for (const controller of activeByProvider.get(providerId) || []) controller.abort(Object.assign(new Error('공급자가 없거나 비활성화되어 다음 공급자로 전환했습니다.'), {code:'METADATA_PROVIDER_DISABLED'}));
  }
  async function runProviderCollection(provider, context, operation) {
    getEnabledProvider(provider.id);
    const controller = new AbortController();
    const signal = context?.signal ? AbortSignal.any([context.signal, controller.signal]) : controller.signal;
    const scopedContext = {...context, signal};
    scopedContext.assertNotCancelled = () => { context?.assertNotCancelled?.(); throwIfContextAborted(scopedContext); };
    let active = activeByProvider.get(provider.id);
    if (!active) activeByProvider.set(provider.id,active=new Set());
    active.add(controller);
    try { return await providerCompletionCooldown.run(
      provider && provider.id,
      signal,
      async () => { getEnabledProvider(provider.id); const result=await operation(scopedContext); throwIfContextAborted(scopedContext); return result; },
      waitMs => context && typeof context.update === 'function' && context.update({
        message:`${provider.name} 이전 작품 수집 완료 후 쿨타임 ${(waitMs / 1000).toFixed(1)}초 대기 중`
      })
    ); } catch (error) { if (signal.aborted) throw signal.reason || error; throw error; }
    finally { active.delete(controller); if (!active.size) activeByProvider.delete(provider.id); }
  }
  function throwIfContextAborted(context, fallbackError = null) {
    const signal = context && context.signal;
    if (!signal || !signal.aborted) return;
    throw signal.reason || fallbackError || Object.assign(new Error('metadata request aborted'), { code:'ABORT_ERR' });
  }
  function isProviderAuthOrAccessError(error) {
    return [
      'METADATA_PLAYWRIGHT_AGE_VERIFICATION_REQUIRED',
      'METADATA_PLAYWRIGHT_LOGIN_REQUIRED',
      'METADATA_PROVIDER_ACCESS_BLOCKED',
      'METADATA_MUNPIA_ACCESS_BLOCKED'
    ].includes(String(error && error.code || ''));
  }
  function shouldDeferOptionalSearchError(request, error) {
    if (!request || request.optional !== true) return false;
    const code = String(error && error.code || '');
    if (['METADATA_PROVIDER_ACCESS_BLOCKED','METADATA_MUNPIA_ACCESS_BLOCKED'].includes(code)) return true;
    if (code === 'METADATA_PLAYWRIGHT_AGE_VERIFICATION_REQUIRED') {
      // NovelPia can expose an age envelope in one authenticated variant while
      // a later rendered variant still succeeds with the same saved session.
      // Optional variants must therefore defer request-scoped age failures and
      // surface them only when every recovery path is exhausted.
      return true;
    }
    if (code === 'METADATA_PLAYWRIGHT_LOGIN_REQUIRED') {
      // A real login redirect from a browser-profile request is stronger
      // evidence than an age envelope, so preserve the existing fatal behavior
      // for authenticated variants.
      return request.requiresBrowserProfile !== true;
    }
    return true;
  }
  function rememberProviderVariantError(current, error) {
    if (!current || isProviderAuthOrAccessError(error)) return error;
    return current;
  }


  function contextRequestCache(context) {
    if (!context || (typeof context !== 'object' && typeof context !== 'function')) return null;
    let cache = requestCacheByContext.get(context);
    if (!cache) {
      cache = new Map();
      requestCacheByContext.set(context, cache);
      pendingByCache.set(cache, new Set());
    }
    return cache;
  }

  function holdOnRateLimit(provider, error) {
    if (Number(error?.statusCode) === 429) providerCompletionCooldown.hold(provider.id, error.retryAfterSeconds);
  }

  async function providerFetch(provider, request, kind = 'request', context = null) {
    throwIfContextAborted(context);
    const cache = contextRequestCache(context);
    const cacheKey = providerRequestCacheKey(provider, request, kind);
    if (cache && cacheKey && cache.has(cacheKey)) {
      const hit = cache.get(cacheKey);
      cache.delete(cacheKey); cache.set(cacheKey, hit);
      const response = await hit;
      // Joined callers need the same post-fetch cancellation check as the
      // caller that created the operation. A transport may finish after abort.
      throwIfContextAborted(context);
      return response;
    }

    const operation = (async () => {
      throwIfContextAborted(context);
      const variant = request.variant || '';
      const requestOptions = {
        kind,
        method:request.method || 'GET',
        profile:request.requestProfile || provider.adapter.requestProfile || 'default',
        referer:request.referer || '',
        deviceProfile:request.deviceProfile === 'mobile' ? 'mobile' : 'desktop',
        variant,
        renderRequired:request.renderRequired === true || /rendered/iu.test(String(variant)),
        browserSameOriginRequired:request.browserSameOriginRequired === true,
        preferBrowserProfile:request.preferBrowserProfile === true,
        signal:context && context.signal || null,
        pageScope:context && context.pageScope || null
      };
      const browserReady = !!(playwrightService && provider.browserProfileSupported && playwrightService.canFetch(provider.id));
      const savedProfileRequired = request.preferBrowserProfile === true && (browserReady || playwrightService?.describe?.(provider.id)?.configured === true);
      const browserRequired = request.requiresBrowserProfile === true || requestOptions.renderRequired || requestOptions.browserSameOriginRequired;
      const authenticatedRequired = request.requiresBrowserProfile === true || requestOptions.browserSameOriginRequired || savedProfileRequired;
      const browserFatalCodes = new Set([
        'METADATA_PLAYWRIGHT_LOGIN_REQUIRED',
        'METADATA_PLAYWRIGHT_AGE_VERIFICATION_REQUIRED',
        'METADATA_PROVIDER_ACCESS_BLOCKED',
        'METADATA_MUNPIA_ACCESS_BLOCKED'
      ]);
      if (authenticatedRequired && !browserReady) {
        throw Object.assign(new Error(`${provider.name} 저장된 로그인 프로필이 준비되지 않았거나 로그인 화면에서 사용 중입니다. 프로필 저장을 완료한 뒤 다시 수집하십시오.`), { code:'METADATA_PLAYWRIGHT_LOGIN_REQUIRED' });
      }
      if (browserReady && browserRequired) {
        try {
          if (authenticatedRequired) context?.update?.({ message:`${provider.name} 저장된 로그인 프로필로 조회 중${variant ? ` · ${variant}` : ''}` });
          return await measureProviderPhase(context, 'browser', () => browserFetch(provider, request.url, requestOptions, context));
        } catch (browserError) {
          throwIfContextAborted(context,browserError);
          if (Number(browserError?.statusCode) === 429 || browserError?.name==='AbortError' || browserError?.code==='ABORT_ERR') throw browserError;
          // An explicitly authenticated request must never silently become an
          // anonymous HTTP request after a browser timeout/transport failure.
          if (authenticatedRequired) throw browserError;
          if (browserFatalCodes.has(String(browserError && browserError.code || ''))) throw browserError;
          try {
            return await transport.fetchProvider(provider, request.url, requestOptions);
          } catch (transportError) {
            transportError.playwrightError = { code:String(browserError && browserError.code || ''), message:clean(browserError && browserError.message || browserError, 500) };
            throw transportError;
          }
        }
      }
      try {
        // Public/static requests use the lightweight HTTP transport even when a
        // saved browser profile exists. Playwright is reserved for authenticated,
        // rendered, or transport-failure fallback paths.
        return await transport.fetchProvider(provider, request.url, requestOptions);
      } catch (transportError) {
        throwIfContextAborted(context, transportError);
        if (transportError?.name==='AbortError'||transportError?.code==='ABORT_ERR') throw transportError;
        if (Number(transportError?.statusCode) === 429) throw transportError;
        if (browserReady) {
          try { return await measureProviderPhase(context, 'browser', () => browserFetch(provider, request.url, requestOptions, context)); }
          catch (browserError) {
            if (Number(browserError?.statusCode) === 429 || context?.signal?.aborted) throw browserError;
            if (browserFatalCodes.has(String(browserError && browserError.code || ''))) throw browserError;
            transportError.playwrightError = { code:String(browserError && browserError.code || ''), message:clean(browserError && browserError.message || browserError, 500) };
          }
        }
        if (provider.browserProfileSupported && ['METADATA_HOST_BLOCKED','METADATA_PATH_BLOCKED'].includes(String(transportError && transportError.code || ''))) {
          throw Object.assign(new Error(`${provider.name} 로그인 또는 연령 인증이 필요합니다. Playwright 프로필 로그인이나 Metadata Helper를 사용하십시오.`), { code:'METADATA_PLAYWRIGHT_LOGIN_REQUIRED', cause:transportError });
        }
        throw transportError;
      }
    })();
    if (cache && cacheKey) {
      cache.set(cacheKey, operation);
      pendingByCache.get(cache).add(operation);
    }
    try {
      const response = await operation;
      throwIfContextAborted(context);
      return response;
    } catch (error) {
      holdOnRateLimit(provider,error);
      if (cache && cacheKey && cache.get(cacheKey) === operation) cache.delete(cacheKey);
      throw error;
    } finally {
      if (cache && cacheKey) {
        const active = pendingByCache.get(cache);
        active.delete(operation);
        // Keep in-flight requests joinable during pruning.
        for (const [oldKey, oldPromise] of cache) {
          if (cache.size <= MAX_CONTEXT_RESPONSES) break;
          if (!active.has(oldPromise)) cache.delete(oldKey);
        }
      }
    }
  }

  async function extractDetail(provider, sourceUrl, remoteId, inlineMetadata, context) {
    if (inlineMetadata && !(typeof provider.adapter.shouldEnrichInlineMetadata==='function' && provider.adapter.shouldEnrichInlineMetadata(sourceUrl,remoteId,inlineMetadata))) return inlineMetadata;
    const requests = provider.adapter.buildDetailRequests
      ? provider.adapter.buildDetailRequests(sourceUrl, remoteId)
      : [{ url:sourceUrl, responseType:'html', requestProfile:provider.adapter.requestProfile || 'default' }];
    if (!requests.length) return null;
    const pageScope = {};
    context = Object.assign(Object.create(context || null), {pageScope});
    try {
    const documents = [];
    let deferredError = null;
    let deferredAuthenticatedError = null;
    for (const request of requests.slice(0,4)) {
      context.assertNotCancelled();
      const browserProfileReady = !!(playwrightService && provider.browserProfileSupported && playwrightService.canFetch(provider.id));
      if (request && request.requiresBrowserProfile === true && !browserProfileReady) {
        deferredAuthenticatedError = Object.assign(new Error(`${provider.name} 로그인 프로필이 준비되지 않아 인증 전용 상세 fallback을 건너뛰었습니다.`), { code:'METADATA_PLAYWRIGHT_LOGIN_REQUIRED' });
        deferredError = deferredError || deferredAuthenticatedError;
        continue;
      }
      if (request && request.fallbackOnly === true && documents.length) {
        const shouldFetchFallback = typeof provider.adapter.shouldFetchDetailFallback === 'function'
          ? provider.adapter.shouldFetchDetailFallback(documents, sourceUrl, remoteId, 8000)
          : false;
        if (!shouldFetchFallback) continue;
      }
      try {
        const response = await measureProviderPhase(context, 'search', () => providerFetch(provider, request, 'request', context));
        documents.push({ requestUrl:request.url, finalUrl:response.finalUrl, responseType:request.responseType || 'html', body:response.body });
      } catch (error) {
        throwIfContextAborted(context, error);
        const code = String(error && error.code || '');
        if (request.requiresBrowserProfile === true || request.browserSameOriginRequired === true) deferredAuthenticatedError = error;
        // A single optional device/browser variant may be blocked while the
        // next authenticated variant succeeds. Defer request-scoped age gates
        // and public login/access failures; real authenticated login expiry
        // remains fatal.
        if (isProviderAuthOrAccessError(error) && shouldDeferOptionalSearchError(request,error)) {
          deferredError = rememberProviderVariantError(deferredError,error);
          continue;
        }
        if (['METADATA_PLAYWRIGHT_AGE_VERIFICATION_REQUIRED','METADATA_PLAYWRIGHT_LOGIN_REQUIRED','METADATA_PROVIDER_ACCESS_BLOCKED','METADATA_MUNPIA_ACCESS_BLOCKED'].includes(code)) throw error;
        if (!request || request.optional !== true) {
          if (!documents.length) throw error;
        }
        deferredError = error;
      }
    }
    if (!documents.length && deferredError) throw deferredError;
    try {
      if (provider.adapter.parseDetailDocuments) {
        const parsed = provider.adapter.parseDetailDocuments(documents, sourceUrl, remoteId, 8000);
        if (!parsed && deferredAuthenticatedError) throw deferredAuthenticatedError;
        return parsed;
      }
      const first = documents[0];
      if (!first || !provider.adapter.isDetailUrl(first.finalUrl)) throw Object.assign(new Error('provider 상세 URL이 작품 상세 형식과 일치하지 않습니다.'), { code:'METADATA_DETAIL_URL_INVALID' });
      return provider.adapter.parseDetail(first.body, first.finalUrl, 8000);
    } catch (error) {
      // A guest document's age gate must not mask the actual authenticated
      // failure (for example a timeout that the queue can retry).
      if (deferredAuthenticatedError && isProviderAuthOrAccessError(error)) throw deferredAuthenticatedError;
      throw error;
    }
    } finally { await playwrightService?.releasePageScope?.(pageScope); }
  }

  const cacheCandidateCover = require('./metadata-candidate-cover-cache').createCandidateCoverCache({store, coverService, logger});

  function detailMetadataScore(data) {
    if (!data || typeof data !== 'object') return 0;
    return Number(Boolean(data.title)) * 3 + Number(Boolean(data.author)) * 2 + Number(Boolean(data.synopsis)) * 4
      + Math.min(3, Array.isArray(data.genres) ? data.genres.length : 0)
      + Math.min(3, Array.isArray(data.tags) ? data.tags.length : 0)
      + Number(Boolean(data.publicationStatus)) + Number(Boolean(data.publicationYear))
      + Number(Boolean(data.coverUrl || data.coverRemoteUrl)) * 2;
  }

  function detailMetadataSufficient(data) {
    return detailMetadataScore(data) >= 9 && Boolean(data && data.title) && Boolean(data && (data.synopsis || data.author));
  }

  function shouldCollectAlternativeDetail(job, ranked, firstExtracted, provider = null) {
    if (!Array.isArray(ranked) || ranked.length < 2) return false;
    const top = ranked[0];
    const second = ranked[1];
    const topScore = Math.max(0, Math.min(1, Number(top && top.matchScore) || 0));
    const secondScore = Math.max(0, Math.min(1, Number(second && second.matchScore) || 0));
    const titleScore = metadataTitleSimilarity(job && job.novel && job.novel.title, top && (top.title || top.inlineMetadata && top.inlineMetadata.title));
    const providerThreshold = Math.max(0.7, Math.min(1, Number(provider && provider.autoApplyThreshold) || autoApplyThreshold));
    const titleNormalization = normalizeTitleNormalizationSettings(provider && provider.titleNormalization || {});
    const topBadges = extractProviderCandidateTitleBadges(top && (top.title || top.inlineMetadata && top.inlineMetadata.title), titleNormalization);
    const topEditionVariant = topBadges.some(value => isEditionBadge(value, titleNormalization));
    const topHasCoverSignal = !!(firstExtracted && (firstExtracted.coverUrl || firstExtracted.coverRemoteUrl || firstExtracted.coverAssetId || firstExtracted.coverUrlLocal));
    // Do not let a high-score [단행본]/합본/세트 result terminate same-provider
    // detail discovery when that result has no cover signal. The next search hit may
    // be the actual serial/web-novel entry with richer metadata and a usable cover.
    if (topEditionVariant && !topHasCoverSignal) return true;
    const strongUniqueTop = topScore >= providerThreshold && titleScore >= 0.985 && (topScore - secondScore) >= 0.08;
    return !strongUniqueTop || !detailMetadataSufficient(firstExtracted);
  }

  async function collectDirect(job, context) {
    const target = resolveRuntimeDirectMetadataTarget(job.targetUrl);
    if (!target) throw Object.assign(new Error('지원되는 공식 작품 상세 URL이 아닙니다.'), { code:'METADATA_DIRECT_URL_UNSUPPORTED' });
    const provider = getEnabledProvider(target.providerId);
    return runProviderCollection(provider, context, async context => {
      context.update({ progress:0.15, message:`${provider.name} 상세 정보 요청 중` });
      const extracted = await extractDetail(provider, target.canonicalUrl, target.remoteId, null, context);
      throwIfContextAborted(context);
      if (!extracted) throw Object.assign(new Error('작품 상세 페이지에서 메타데이터를 추출하지 못했습니다.'), { code:'METADATA_DETAIL_EMPTY' });
      let candidate = store.saveCandidate(job.novel, provider, extracted, { jobId:job.id, direct:true, matchScore:1, query:target.canonicalUrl });
      candidate = await cacheCandidateCover(provider, candidate, context);
      throwIfContextAborted(context);
      const fields = candidateFields(candidate);
      const manualPreserved = store.getAppliedForNovel(job.novel)?.providerId === 'manual';
      const applied = !manualPreserved && fields.length ? store.applyCandidate(job.novel, candidate.id, fields) : null;
      return { candidates:[candidate.id], applied:applied ? candidate.id : null, manualPreserved, providerId:provider.id, direct:true, coverWarning:candidate.coverError || '' };
    });
  }

  async function collectProviderSearch(job, provider, context) {
    const providerSearchLimit = Math.max(1, Math.min(10, Number(provider.searchLimit) || searchLimit));
    const searchCandidates = deriveMetadataSearchCandidates(job.novel.title, job.novel.sourceKey, job.novel.author || null, 'single');
    const expected = searchCandidates[0] || { title:job.novel.title, author:job.novel.author || null };
    const queries = [];
    for (const term of searchCandidates.slice(0,3)) {
      for (const title of deriveMetadataSearchQueryVariants(term.title)) {
        const key = title.toLocaleLowerCase('ko-KR');
        if (!queries.some(item => item.title.toLocaleLowerCase('ko-KR') === key)) queries.push({ title, author:term.author || expected.author || null });
      }
    }
    if (!queries.length) queries.push(expected);
    const found = new Map();
    const queryAttempts = [];
    let deferredProviderError = null;
    for (const terms of queries.slice(0,4)) {
      context.assertNotCancelled();
      const browserProfileReady = !!(playwrightService && provider.browserProfileSupported && playwrightService.canFetch(provider.id));
      const requests = provider.adapter.buildSearchRequests
        ? provider.adapter.buildSearchRequests(terms, providerSearchLimit)
        : [provider.adapter.buildSearchRequest
          ? provider.adapter.buildSearchRequest(terms, providerSearchLimit)
          : { url:provider.adapter.buildSearchUrl(terms, providerSearchLimit), method:'GET', responseType:'html', requestProfile:provider.adapter.requestProfile || 'default' }];
      let deferredRequestError = null;
      let attemptedRequest = false;
      let foundForTerms = 0;
      for (const request of (Array.isArray(requests) ? requests : []).slice(0,4)) {
        context.assertNotCancelled();
        const variant = clean(request && request.variant, 80) || 'default';
        if (request && request.fallbackOnly === true && foundForTerms > 0) {
          queryAttempts.push({ query:terms.title, variant, status:'skipped', reason:'primary_variant_succeeded', candidates:0 });
          continue;
        }
        if (request && request.requiresBrowserProfile && !browserProfileReady) {
          queryAttempts.push({ query:terms.title, variant, status:'skipped', reason:'browser_profile_required', candidates:0 });
          continue;
        }
        attemptedRequest = true;
        let response;
        try {
          response = await providerFetch(provider, request, 'request', context);
        } catch (error) {
          throwIfContextAborted(context, error);
          error.metadataStage = 'search_transport';
          queryAttempts.push({ query:terms.title, variant, status:'failed', code:clean(error && error.code, 100), candidates:0 });
          if (!request || request.optional !== true || !shouldDeferOptionalSearchError(request, error)) throw error;
          deferredRequestError = rememberProviderVariantError(deferredRequestError, error);
          deferredProviderError = rememberProviderVariantError(deferredProviderError, error);
          continue;
        }
        let parsed;
        try {
          parsed = provider.adapter.parseSearchResults(response.body, response.finalUrl, expected, providerSearchLimit);
        } catch (error) {
          throwIfContextAborted(context, error);
          error.metadataStage = 'search_parse';
          queryAttempts.push({ query:terms.title, variant, finalUrl:response.finalUrl, status:'failed', code:clean(error && error.code, 100), candidates:0 });
          if (!request || request.optional !== true || !shouldDeferOptionalSearchError(request, error)) throw error;
          // Optional search variants are fallbacks by contract. A public age
          // gate or one generic access block must not prevent a later
          // authenticated/rendered variant from succeeding. Keep the most
          // actionable deferred error and surface it only if every variant is empty.
          deferredRequestError = rememberProviderVariantError(deferredRequestError, error);
          deferredProviderError = rememberProviderVariantError(deferredProviderError, error);
          continue;
        }
        if ((!parsed || !parsed.length) && provider.id === 'builtin-joara' && looksLikeJavascriptShell(response.body)) {
          const error = Object.assign(new Error('조아라 검색 페이지가 JavaScript 앱 셸만 반환했습니다. 저장된 Playwright 프로필의 렌더링 검색 또는 Metadata Helper 캡처가 필요합니다.'), {
            code:'METADATA_BROWSER_CAPTURE_REQUIRED', metadataStage:'search_parse'
          });
          queryAttempts.push({ query:terms.title, variant, finalUrl:response.finalUrl, status:'failed', code:error.code, candidates:0 });
          if (request && request.optional === true) {
            deferredRequestError = rememberProviderVariantError(deferredRequestError, error);
            deferredProviderError = rememberProviderVariantError(deferredProviderError, error);
            continue;
          }
          throw error;
        }
        queryAttempts.push({ query:terms.title, variant, finalUrl:response.finalUrl, status:'ok', candidates:Array.isArray(parsed) ? parsed.length : 0 });
        const parsedItems = Array.isArray(parsed) ? parsed : [];
        foundForTerms += parsedItems.length;
        for (const item of parsedItems) {
          const current = found.get(item.sourceUrl);
          if (!current || Number(item.matchScore) > Number(current.matchScore)) found.set(item.sourceUrl, { ...item, query:terms.title });
        }
        const top = [...found.values()].sort((a,b) => Number(b.matchScore) - Number(a.matchScore))[0];
        if (top && Number(top.matchScore) >= 0.9) break;
      }
      if (!attemptedRequest && deferredRequestError) throw deferredRequestError;
      const top = [...found.values()].sort((a,b) => Number(b.matchScore) - Number(a.matchScore))[0];
      if (top && Number(top.matchScore) >= 0.9) break;
      if (!top && deferredRequestError && queries.length <= 1) throw deferredRequestError;
    }
    if (!found.size && deferredProviderError) throw deferredProviderError;
    const ranked = [...found.values()].sort((a,b) => Number(b.matchScore) - Number(a.matchScore)).slice(0,3);
    const detailPlan = ranked.slice(0,2);
    const saved = [];
    let firstExtracted = null;
    for (let index = 0; index < detailPlan.length; index += 1) {
      const item = detailPlan[index];
      if (index > 0 && !shouldCollectAlternativeDetail(job, ranked, firstExtracted, provider)) {
        queryAttempts.push({ query:item.query, variant:'detail', status:'skipped', reason:'strong_unique_primary_detail', candidates:0 });
        break;
      }
      context.assertNotCancelled();
      let extracted;
      try { extracted = await measureProviderPhase(context, 'detail', () => extractDetail(provider, item.sourceUrl, item.remoteId, item.inlineMetadata || null, context)); }
      catch (error) {
        throwIfContextAborted(context, error);
        error.metadataStage = error.metadataStage || 'detail_transport';
        if (!item.inlineMetadata) throw error;
        extracted = item.inlineMetadata;
      }
      context.assertNotCancelled();
      if (!extracted) {
        if (provider.id === 'builtin-joara') {
          throw Object.assign(new Error('조아라 상세 정보는 현재 서버 HTML 응답에서 확인할 수 없습니다. Metadata Helper 브라우저 캡처가 필요합니다.'), {
            code:'METADATA_BROWSER_CAPTURE_REQUIRED', metadataStage:'detail_parse'
          });
        }
        continue;
      }
      if (index === 0) firstExtracted = extracted;
      let candidate = store.saveCandidate(job.novel, provider, extracted, { jobId:job.id, matchScore:item.matchScore, query:item.query, searchTitle:item.title });
      if (index === 0) candidate = await measureProviderPhase(context, 'cover', () => cacheCandidateCover(provider, candidate, context));
      saved.push(candidate);
    }
    return { saved, queryAttempts };
  }

  function resolveProviderPlan(job) {
    const enabledDescriptors = listProviders().filter(item => item.enabled && item.supportsSearch !== false);
    const requested = normalizeProviderIds(job.providerIds);
    const requestedOrder = new Map(requested.map((id,index) => [id,index]));
    const availableById = new Map(enabledDescriptors.map(item => [item.id,item]));
    const ids = [];
    const planningFailures = [];
    for (const id of requested) {
      if (availableById.has(id)) ids.push(id);
      else planningFailures.push({ providerId:id, error:'공급자가 없거나 비활성화되어 다음 공급자로 전환했습니다.' });
    }
    for (const descriptor of enabledDescriptors) if (!ids.includes(descriptor.id)) ids.push(descriptor.id);
    const providers = ids.map(id => {
      const raw = runtimeProvider(id);
      const desc = raw && providerDescriptor(raw);
      return raw && desc && desc.enabled ? { ...raw, ...desc, requestedPriority:requestedOrder.has(id), requestedOrder:Number(requestedOrder.get(id)) } : null;
    }).filter(Boolean).sort((left, right) =>
      (Number.isFinite(Number(left.priority)) ? Number(left.priority) : 999) - (Number.isFinite(Number(right.priority)) ? Number(right.priority) : 999)
      || (Number.isFinite(left.requestedOrder) ? left.requestedOrder : 999) - (Number.isFinite(right.requestedOrder) ? right.requestedOrder : 999)
      || String(left.name || left.id).localeCompare(String(right.name || right.id), 'ko')
    );
    return { providers, planningFailures, requested };
  }

  async function processSearchJob(job, context) {
    const plan = resolveProviderPlan(job);
    const providers = plan.providers;
    if (!providers.length) throw Object.assign(new Error('활성화된 메타데이터 공급자가 없습니다.'), { code:'METADATA_PROVIDER_REQUIRED' });
    const allCandidates = [];
    const attempts = [...plan.planningFailures.map(item => ({ ...item, status:'skipped' }))];
    for (let index = 0; index < providers.length; index += 1) {
      const provider = providers[index];
      const fallbackLabel = index > 0 ? ' · fallback' : '';
      context.update({ progress:Math.min(0.85, index / Math.max(1, providers.length)), message:`${provider.name} 검색 중 (${index + 1}/${providers.length})${fallbackLabel}` });
      const timings=createProviderPhaseTimings();
      try {
        const collected = await runProviderCollection(provider, context, scoped => collectProviderSearch(job, provider, {...scoped,timings}));
        const saved = collected.saved || [];
        allCandidates.push(...saved);
        attempts.push({ providerId:provider.id, providerName:provider.name, status:saved.length ? 'candidate' : 'empty', stage:saved.length ? 'detail' : 'search_empty', candidates:saved.length, queries:collected.queryAttempts || [], timingsMs:timings.snapshot() });
        // Do not auto-apply a merely eligible candidate before lower-priority
        // providers have had a chance to return a higher score. A perfect 1.0
        // candidate from the current priority-ordered provider cannot be beaten;
        // equal-score ties are already resolved in favour of the earlier provider.
        const currentCandidates = allCandidates.filter(item => item && item.id);
        const currentBest = selectAutoApplyCandidate(job.novel, currentCandidates);
        const currentComposition = currentBest ? buildAutoCompositionPlan(job.novel, currentBest, currentCandidates) : null;
        const richness = currentComposition ? compositionRichness(currentComposition, job.novel) : null;
        // v687: a perfect primary identity match is no longer enough to stop provider
        // competition. Continue until cover + synopsis + genre/tag + status enrichment
        // is saturated, so lower-priority providers can contribute missing fields.
        if (currentBest && Number(currentBest.matchScore) >= 1 && richness && richness.saturated) break;
      } catch (error) {
        if (error?.code === 'METADATA_PROVIDER_DISABLED' && !context.signal?.aborted) {
          attempts.push({providerId:provider.id,providerName:provider.name,status:'skipped',code:error.code,error:error.message});
          continue;
        }
        const cancellationCode = String(error && error.code || context.signal?.reason?.code || '');
        if (context.signal?.aborted || cancellationCode === 'METADATA_JOB_CANCELLED' || cancellationCode === 'METADATA_QUEUE_STOPPED') {
          throw context.signal?.reason || error;
        }
        const detail = classifyProviderFailure(error, error && error.metadataStage || 'request');
        const failure = { providerId:provider.id, providerName:provider.name, error:detail.message, code:detail.code, stage:detail.stage, statusCode:detail.statusCode, retryAfterSeconds:detail.retryAfterSeconds || 0, timingsMs:timings.snapshot(), status:'failed' };
        attempts.push(failure);
        allCandidates.push(failure);
      }
    }
    const real = allCandidates.filter(item => item && item.id);
    let retainedForComposition = store.listCandidatesForNovel(job.novel, 30);
    const preliminaryAssessment = selectAutoApplyCandidate(job.novel, retainedForComposition);
    if (preliminaryAssessment && !hasCachedCandidateCover(preliminaryAssessment.candidate)) {
      await hydrateCompatibleCoverCandidate(job.novel, preliminaryAssessment, retainedForComposition, context);
      retainedForComposition = store.listCandidatesForNovel(job.novel, 30);
    }
    // Cover hydration can yield after provider collection has finished. Do not
    // apply metadata from a job cancelled during that final asynchronous step.
    throwIfContextAborted(context);
    const finalAutoApplied = retainedForComposition.length
      ? await autoApplyBestCandidate(job.novel, retainedForComposition, { refreshExisting:true })
      : null;
    if (finalAutoApplied && finalAutoApplied.candidate) {
      return {
        candidates:real.map(item => item.id),
        applied:finalAutoApplied.candidate.id,
        providerId:finalAutoApplied.candidate.providerId || '',
        autoApplied:true,
        autoApplyReason:finalAutoApplied.assessment && finalAutoApplied.assessment.reason || 'strong_match',
        autoApplyPass:autoApplyPolicyPass,
        liveCompetitionPass:liveCompetitionPass,
        fieldCompositionPass:finalAutoApplied.fieldCompositionPass || null,
        compositionProviderIds:finalAutoApplied.composition && finalAutoApplied.composition.providerIds || [],
        attempts,
        fallbackUsed:attempts.length > 1
      };
    }
    const failures = attempts.filter(item => item && item.status === 'failed');
    if ((!real.length && failures.length) || failures.some(failure => classifyMetadataRetry(failure).retryable)) {
      const error = new Error(failures.map(item => `${item.providerId}: ${item.error}`).join(' | ').slice(0, 1000));
      error.code = failures.length >= providers.length ? 'METADATA_ALL_PROVIDERS_FAILED' : 'METADATA_SOME_PROVIDERS_FAILED';
      error.attempts = attempts;
      throw error;
    }
    return { candidates:real.map(item => item.id), applied:null, autoApplied:false, failures, attempts, fallbackUsed:attempts.length > 1, liveCompetitionPass:liveCompetitionPass };
  }

  async function probeProvider(providerId, query = '회귀') {
    const provider = getEnabledProvider(providerId);
    const providerSearchLimit = Math.min(3, Math.max(1, Number(provider.searchLimit) || searchLimit));
    const terms = { title:clean(query, 160) || '회귀', author:null };
    const requests = provider.adapter.buildSearchRequests
      ? provider.adapter.buildSearchRequests(terms, providerSearchLimit)
      : [provider.adapter.buildSearchRequest
        ? provider.adapter.buildSearchRequest(terms, providerSearchLimit)
        : { url:provider.adapter.buildSearchUrl(terms, providerSearchLimit), method:'GET', responseType:'html', requestProfile:provider.adapter.requestProfile || 'default' }];
    const startedAt = Date.now();
    try {
      const browserProfileReady = !!(playwrightService && provider.browserProfileSupported && playwrightService.canFetch(provider.id));
      let deferredError = null;
      let lastResponse = null;
      for (const request of (Array.isArray(requests) ? requests : []).slice(0,4)) {
        if (request && request.requiresBrowserProfile === true && !browserProfileReady) continue;
        let response;
        try {
          response = await runProviderCollection(provider, { signal:null, update:null }, scoped => providerFetch(provider, request, 'request', scoped));
        } catch (error) {
          error.metadataStage = 'search_transport';
          if (request && request.optional === true && shouldDeferOptionalSearchError(request, error)) { deferredError = rememberProviderVariantError(deferredError, error); continue; }
          throw error;
        }
        lastResponse = response;
        let parsed = [];
        try { parsed = provider.adapter.parseSearchResults(response.body, response.finalUrl, terms, providerSearchLimit) || []; }
        catch (error) {
          error.metadataStage = 'search_parse';
          if (request && request.optional === true && shouldDeferOptionalSearchError(request, error)) { deferredError = rememberProviderVariantError(deferredError, error); continue; }
          throw error;
        }
        const shell = provider.id === 'builtin-joara' && looksLikeJavascriptShell(response.body);
        if (shell && !parsed.length) {
          const error = Object.assign(new Error('조아라 검색 페이지가 JavaScript 앱 셸만 반환했습니다.'), { code:'METADATA_BROWSER_CAPTURE_REQUIRED', metadataStage:'search_parse' });
          if (request && request.optional === true) { deferredError = rememberProviderVariantError(deferredError, error); continue; }
          throw error;
        }
        if (parsed.length) {
          return {
            ok:true, providerId:provider.id, providerName:provider.name, stage:'candidate', code:'',
            message:`${parsed.length}개 후보를 파싱했습니다.`,
            candidates:parsed.slice(0,3).map(item => ({ title:clean(item.title,200), author:clean(item.author,120), sourceUrl:clean(item.sourceUrl,600) })),
            finalUrl:response.finalUrl, contentType:response.contentType, durationMs:Date.now() - startedAt
          };
        }
      }
      if (deferredError) throw deferredError;
      return {
        ok:true, providerId:provider.id, providerName:provider.name, stage:'search_empty', code:'',
        message:'응답은 성공했지만 후보를 찾지 못했습니다.', candidates:[],
        finalUrl:lastResponse && lastResponse.finalUrl || '', contentType:lastResponse && lastResponse.contentType || '', durationMs:Date.now() - startedAt
      };
    } catch (error) {
      const failure = classifyProviderFailure(error, error && error.metadataStage || 'search_transport');
      return { ok:false, providerId:provider.id, providerName:provider.name, ...failure, durationMs:Date.now() - startedAt };
    }
  }

  return {
    cacheCandidateCover,
    collectDirect,
    collectProviderSearch,
    processSearchJob,
    probeProvider,
    providerFetch,
    resolveProviderPlan,
    runProviderCollection,
    disableProvider,
    providerCooldownStatus:providerId => providerCompletionCooldown.status(providerId),
    pass:METADATA_PROVIDER_COLLECTION_COORDINATOR_PASS
  };
}

module.exports = {
  METADATA_PROVIDER_COLLECTION_COORDINATOR_PASS,
  createMetadataProviderCollectionCoordinator
};
