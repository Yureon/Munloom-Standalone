'use strict';
const {snapshotNovel} = require('./metadata-provider-runtime-utils');
function createMetadataCoverRetryJobs({store, getEnabledProvider, cacheCandidateCover, runProviderCollection, enqueue, enabled}) {
  function find(novel, id) {
    const candidate = store.listCandidatesForNovel(novel).find(item => item.id === id);
    if (!candidate) throw Object.assign(new Error('표지 후보를 찾을 수 없습니다.'), {statusCode:404, code:'METADATA_CANDIDATE_NOT_FOUND'});
    getEnabledProvider(candidate.providerId);
    if (!candidate.data?.coverRemoteUrl && !candidate.data?.coverRemoteUrls?.length) throw Object.assign(new Error('재시도할 표지 주소가 없습니다.'), {statusCode:400, code:'METADATA_COVER_MISSING'});
    return candidate;
  }
  async function retryCandidateCover(novel, id, requestedBy) {
    if (!enabled) throw Object.assign(new Error('metadata fetch is disabled'), {code:'METADATA_FETCH_DISABLED'});
    const candidate = find(novel, String(id || ''));
    return enqueue({type:'collect',mode:'cover-retry',novel:snapshotNovel(novel),targetUrl:candidate.id,providerIds:[candidate.providerId],requestedBy:String(requestedBy || '')});
  }
  async function processCoverRetry(job, context) {
    const candidate = find(job.novel, job.targetUrl), provider = getEnabledProvider(candidate.providerId);
    return runProviderCollection(provider, context, async scoped => {
      context = scoped || context;
      const updated = await cacheCandidateCover(provider, candidate, context);
      return {candidates:[updated.id],coverOnly:true,coverWarning:updated.coverError || ''};
    });
  }
  return {retryCandidateCover,processCoverRetry};
}
module.exports = {createMetadataCoverRetryJobs};
