'use strict';
function createCandidateCoverCache({store, coverService, logger = console}) {
  const attempted = new WeakMap();
  return async function cacheCandidateCover(provider, candidate, context) {
    const checkAbort = () => {
      context?.assertNotCancelled?.();
      if (context?.signal?.aborted) throw context.signal.reason || Object.assign(new Error('metadata cover request aborted'), {name:'AbortError',code:'ABORT_ERR'});
    };
    checkAbort();
    const data = candidate?.data || {};
    const urls = [...new Set([data.coverRemoteUrl, ...(data.coverRemoteUrls || [])].filter(Boolean))].slice(0,3);
    let attempts = context && attempted.get(context);
    if (context && !attempts) {attempts = new Set(); attempted.set(context, attempts);}
    let lastError = null;
    for (const url of urls) {
      const key = `${candidate.id}|${url}`;
      if (attempts?.has(key)) continue;
      attempts?.add(key);
      let cover;
      try {
        checkAbort();
        cover = await coverService.cacheRemoteCover(provider, url, {referer:candidate.sourceUrl, signal:context?.signal || null});
        checkAbort();
        if (!cover) throw new Error('표지 응답을 확인하지 못했습니다.');
      } catch (error) {
        checkAbort();
        lastError = error;
        continue;
      }
        const updated = store.updateCandidateCover(candidate.id, cover);
        if (updated) {
          await store.flush();
          try {
            if (typeof coverService.releaseAssetLeaseDurably === 'function') await coverService.releaseAssetLeaseDurably(cover.assetId);
            else coverService.releaseAssetLease?.(cover.assetId);
          } catch (error) {logger.warn?.('metadata cover lease release failed:', error?.message || error);}
        }
        return updated || candidate;

    }
    if (lastError) {
      // Keep diagnostics useful without disclosing remote URLs or credentials.
      const message = '작품 정보는 수집됐지만 표지를 받지 못했습니다. 다시 시도해 주세요.';
      return store.updateCandidateCoverError?.(candidate.id, message) || {...candidate, coverError:message};
    }
    return candidate;
  };
}
module.exports = {createCandidateCoverCache};
