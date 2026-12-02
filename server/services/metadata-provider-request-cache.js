'use strict';

const MAX_COMPLETED_RESPONSES_PER_CONTEXT = 64;

function createMetadataBrowserResponseCache(playwrightService) {
  const byContext = new WeakMap();
  return async function browserFetch(provider, url, options, context) {
    const method = String(options.method || 'GET').toUpperCase();
    if (!context || typeof context !== 'object' || !['GET','HEAD'].includes(method)) {
      return playwrightService.fetchProvider(provider, url, options);
    }
    let state = byContext.get(context);
    if (!state) {
      state = { responses:new Map(), pending:new Set() };
      byContext.set(context, state);
    }
    const { responses:cache, pending:active } = state;
    const base = [provider.id, url, method, options.kind || 'request', options.profile || 'default',
      options.deviceProfile === 'mobile' ? 'mobile' : 'desktop', options.referer || '',
      options.browserSameOriginRequired === true ? 'same-origin' : 'transport',
      options.preferBrowserProfile === true ? 'prefer-profile' : 'default-profile'].join('\u001f');
    const plainKey = base + '\u001fdirect', renderedKey = base + '\u001frendered';
    const key = options.renderRequired === true ? renderedKey : plainKey;
    if (cache.has(key)) {
      const cached=cache.get(key);
      // A frequently reused request should remain resident ahead of cold entries.
      cache.delete(key); cache.set(key,cached);
      return cached;
    }
    const pending = Promise.resolve().then(() => playwrightService.fetchProvider(provider, url, options));
    active.add(pending);
    cache.set(key, pending);
    try {
      const response = await pending;
      // Only an actual, successful DOM render may satisfy a forced-render
      // request. A static response cannot suppress later enrichment.
      if (response?.rendered === true) {
        cache.delete(plainKey); cache.set(plainKey, pending);
        cache.delete(renderedKey); cache.set(renderedKey, pending);
      }
      return response;
    } catch (error) {
      if (cache.get(key) === pending) cache.delete(key);
      throw error;
    } finally {
      active.delete(pending);
      // Active fetches must remain joinable even when the completed-response
      // retention budget is exceeded. Once they settle, evict old settled data.
      for (const [oldKey, oldPromise] of cache) {
        if (cache.size <= MAX_COMPLETED_RESPONSES_PER_CONTEXT) break;
        if (!active.has(oldPromise)) cache.delete(oldKey);
      }
    }
  };
}

function providerRequestCacheKey(provider, request, kind) {
  const method = String(request && request.method || 'GET').toUpperCase();
  if (!['GET','HEAD'].includes(method)) return '';
  return [
    provider && provider.id || '', method, kind || 'request', request && request.url || '',
    request && request.requestProfile || provider && provider.adapter && provider.adapter.requestProfile || 'default',
    request && request.deviceProfile === 'mobile' ? 'mobile' : 'desktop',
    request && request.referer || '',
    request && (request.requiresBrowserProfile === true || request.browserSameOriginRequired === true) ? 'auth' : 'public',
    request && request.browserSameOriginRequired === true ? 'same-origin' : 'transport',
    request && request.preferBrowserProfile === true ? 'prefer-profile' : 'default-profile',
    request && (request.renderRequired === true || /rendered/iu.test(String(request.variant || ''))) ? 'render' : 'direct'
  ].join('\u001f');
}

module.exports = { createMetadataBrowserResponseCache, providerRequestCacheKey };
