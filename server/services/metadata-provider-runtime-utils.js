const { performance } = require('node:perf_hooks');
'use strict';

const { cleanProviderCandidateTitle } = require('./metadata-title-normalization');

const METADATA_PROVIDER_COMPLETION_COOLDOWN_PASS = 'v669-metadata-provider-completion-cooldown-pass';
const BULK_BATCH_RE = /^mb_[a-f0-9]{24}$/;
const REQUEST_DELAY_MIN_MULTIPLIER = 1.5;
const REQUEST_DELAY_MAX_MULTIPLIER = 2;

function abortError(signal) {
  return signal && signal.reason || Object.assign(new Error('metadata job cancelled'), { code:'METADATA_JOB_CANCELLED' });
}
function sleep(ms, signal = null) {
  const delay = Math.max(0, Number(ms) || 0);
  if (!delay) {
    if (signal && signal.aborted) return Promise.reject(abortError(signal));
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(abortError(signal));
    const timer = setTimeout(done, delay);
    timer.unref?.();
    function done() {
      if (signal) signal.removeEventListener('abort', cancelled);
      resolve();
    }
    function cancelled() {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', cancelled);
      reject(abortError(signal));
    }
    if (signal) signal.addEventListener('abort', cancelled, { once:true });
  });
}
function clean(value, max = 300) { return String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max); }
function snapshotNovel(novel) {
  return {
    id:String(novel && novel.id || ''),
    sourceIdentity:/^[a-f0-9]{64}$/.test(String(novel?.sourceIdentity||''))?novel.sourceIdentity:'',
    title:clean(novel && novel.title, 300),
    author:clean(novel && novel.author, 160),
    categoryPath:clean(novel && novel.categoryPath, 600),
    sourceKey:clean(novel && (novel.sourceKey || novel.singlePath || novel.categoryPath || novel.fileName || ''), 1200),
    progressAliases:Array.from(new Set([novel && novel.id, ...(Array.isArray(novel && novel.progressAliases) ? novel.progressAliases : [])].map(String).filter(Boolean))).slice(0,256)
  };
}
function publicMetadataData(data = {}) {
  const { coverRemoteUrl, coverRemoteUrls, coverFallbackUrls, rawSha256, coverMime, ...safe } = data || {};
  return safe;
}
function publicMetadataSourceUrl(value) {
  try {
    const parsed = new URL(String(value || ''));
    return parsed.protocol === 'https:' ? parsed.href : '';
  } catch (_) { return ''; }
}
function publicProviderCandidateData(data = {}, titleNormalization = null) {
  const safe = publicMetadataData(data);
  const title = cleanProviderCandidateTitle(safe.title, titleNormalization);
  return title ? { ...safe, title } : safe;
}
function publicCandidate(candidate, titleNormalization = null) {
  if (!candidate) return null;
  return { ...candidate, canRetryCover:!!(candidate.coverError && (candidate.data?.coverRemoteUrl || candidate.data?.coverRemoteUrls?.length)), sourceUrl:publicMetadataSourceUrl(candidate.sourceUrl), data:publicProviderCandidateData(candidate.data, titleNormalization) };
}

function publicApplied(applied) {
  if (!applied) return null;
  const fieldSources = {};
  for (const [field, value] of Object.entries(applied.fieldSources && typeof applied.fieldSources === 'object' ? applied.fieldSources : {})) {
    const entries = Array.isArray(value) ? value : [value];
    const safe = entries.filter(Boolean).map(item => ({ ...item, sourceUrl:publicMetadataSourceUrl(item.sourceUrl) }));
    fieldSources[field] = Array.isArray(value) ? safe : (safe[0] || null);
  }
  return {
    ...applied,
    sourceUrl:publicMetadataSourceUrl(applied.sourceUrl),
    coverSourceUrl:publicMetadataSourceUrl(applied.coverSourceUrl),
    fieldSources,
    data:publicMetadataData(applied.data)
  };
}
function candidateFields(candidate) {
  const data = candidate && candidate.data || {};
  const out = [];
  if (data.title) out.push('title');
  if (data.author) out.push('author');
  if (data.synopsis) out.push('synopsis');
  if (Array.isArray(data.genres) && data.genres.length) out.push('genres');
  if (Array.isArray(data.tags) && data.tags.length) out.push('tags');
  if (data.publicationStatus) out.push('publicationStatus');
  if (data.publicationYear) out.push('publicationYear');
  if (data.sourceLanguage) out.push('sourceLanguage');
  if (data.coverAssetId && data.coverUrl) out.push('cover');
  return out;
}
function computeRandomRequestDelayMs(baseMs, randomValue = Math.random()) {
  const base = Math.max(1, Number(baseMs) || 1);
  const unit = Math.max(0, Math.min(0.999999, Number(randomValue) || 0));
  const multiplier = REQUEST_DELAY_MIN_MULTIPLIER + ((REQUEST_DELAY_MAX_MULTIPLIER - REQUEST_DELAY_MIN_MULTIPLIER) * unit);
  return Math.max(1, Math.round(base * multiplier));
}

function createProviderCompletionCooldownCoordinator(options = {}) {
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const delay = typeof options.delay === 'function' ? options.delay : sleep;
  const cooldownMsForProvider = typeof options.cooldownMsForProvider === 'function'
    ? options.cooldownMsForProvider
    : () => 0;
  const nextAllowedAtByProvider = new Map();
  const tailByProvider = new Map();

  async function run(providerId, signal, operation, onWait = null) {
    if (typeof operation !== 'function') throw new TypeError('metadata provider cooldown operation is required');
    const key = clean(providerId, 120) || 'unknown-provider';
    const previous = tailByProvider.get(key) || Promise.resolve();
    let releaseGate;
    const gate = new Promise(resolve => { releaseGate = resolve; });
    const tail = previous.catch(() => {}).then(() => gate);
    tailByProvider.set(key, tail);
    let collectionStarted = false;
    try {
      await previous.catch(() => {});
      if (signal?.aborted) throw abortError(signal);
      const currentNow = Math.max(0, Number(now()) || 0);
      const notBefore = Math.max(0, Number(nextAllowedAtByProvider.get(key)) || 0);
      const waitMs = Math.max(0, notBefore - currentNow);
      if (waitMs > 0) {
        try { onWait?.(waitMs); } catch {}
        await delay(waitMs, signal);
      }
      if (signal?.aborted) throw abortError(signal);
      collectionStarted = true;
      return await operation();
    } finally {
      if (collectionStarted) {
        const completedAt = Math.max(0, Number(now()) || 0);
        const cooldownMs = Math.max(0, Number(cooldownMsForProvider(key)) || 0);
        nextAllowedAtByProvider.set(key, Math.max(completedAt + cooldownMs, nextAllowedAtByProvider.get(key) || 0));
      }
      releaseGate();
      if (tailByProvider.get(key) === tail) {
        tail.finally(() => {
          if (tailByProvider.get(key) === tail) tailByProvider.delete(key);
        });
      }
    }
  }

  function status(providerId) {
    const key = clean(providerId, 120) || 'unknown-provider';
    const currentNow = Math.max(0, Number(now()) || 0);
    const nextAllowedAt = Math.max(0, Number(nextAllowedAtByProvider.get(key)) || 0);
    return {
      providerId:key,
      nextAllowedAt,
      remainingMs:Math.max(0, nextAllowedAt - currentNow),
      queued:tailByProvider.has(key),
      pass:METADATA_PROVIDER_COMPLETION_COOLDOWN_PASS
    };
  }

  function hold(providerId, seconds) {
    const key = clean(providerId, 120) || 'unknown-provider';
    const delayMs = Math.min(3600, Number(seconds)) * 1000;
    if (!Number.isFinite(delayMs) || delayMs <= 0) return;
    nextAllowedAtByProvider.set(key, Math.max(Number(now()) + delayMs, nextAllowedAtByProvider.get(key) || 0));
  }

  return { run, status, hold, pass:METADATA_PROVIDER_COMPLETION_COOLDOWN_PASS };
}


function classifyProviderFailure(error, stage = 'request') {
  const code = clean(error && (error.code || error.cause && error.cause.code), 120) || 'METADATA_PROVIDER_ERROR';
  const message = clean(error && error.message || error, 500) || '알 수 없는 공급자 오류';
  let category = stage;
  if (/^(?:EAI_AGAIN|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|METADATA_DNS_)/u.test(code) || /DNS|name resolution|getaddrinfo/iu.test(message)) category = 'dns';
  else if (code === 'METADATA_TIMEOUT' || /timed?\s*out|timeout/iu.test(message)) category = 'timeout';
  else if (code === 'METADATA_HTTP_ERROR') category = 'http';
  else if (code === 'METADATA_BROWSER_CAPTURE_REQUIRED') category = 'browser_capture_required';
  else if (code === 'METADATA_PLAYWRIGHT_LOGIN_REQUIRED') category = 'login_required';
  else if (code === 'METADATA_PLAYWRIGHT_AGE_VERIFICATION_REQUIRED') category = 'age_verification_required';
  else if (/PARSE|DETAIL_EMPTY|SEARCH_EMPTY/u.test(code)) category = code.includes('DETAIL') ? 'detail_parse' : 'search_parse';
  else if (/URL|HOST|PATH|SSRF/u.test(code)) category = 'security_contract';
  return {
    code,
    stage:category,
    statusCode:Number(error && error.statusCode) || null,
    retryAfterSeconds:Math.max(0, Number(error && (error.retryAfterSeconds || error.retryAfter)) || 0),
    message
  };
}
function looksLikeJavascriptShell(body) {
  const html = String(body || '');
  return /you need to enable javascript|<div[^>]+id=["'](?:root|app)["'][^>]*>\s*<\/div>|__NEXT_DATA__|webpackJsonp/iu.test(html)
    && !/<meta[^>]+(?:property|name)=["'](?:og:title|description)["'][^>]+content=/iu.test(html);
}

function normalizeProviderIds(value) {
  return Array.from(new Set((Array.isArray(value) ? value : []).map(String).filter(Boolean))).slice(0,10);
}
function safeBulkBatchId(value) {
  const id = String(value || '');
  if (!BULK_BATCH_RE.test(id)) throw Object.assign(new Error('metadata bulk batch id is invalid'), { code:'METADATA_BULK_BATCH_INVALID' });
  return id;
}


function createProviderPhaseTimings() {
  const phases={search:0,detail:0,cover:0,browser:0};
  const started=performance.now();
  return {
    async measure(phase, operation) {
      const phaseStart=performance.now();
      try { return await operation(); }
      finally { phases[phase]+=performance.now()-phaseStart; }
    },
    snapshot:()=>({total:Math.round(performance.now()-started),
      ...Object.fromEntries(Object.entries(phases).map(([key,value])=>[key,Math.round(value)]))})
  };
}

function measureProviderPhase(context, phase, operation) {
  return context?.timings ? context.timings.measure(phase,operation) : operation();
}

module.exports = {
  METADATA_PROVIDER_COMPLETION_COOLDOWN_PASS, REQUEST_DELAY_MIN_MULTIPLIER, REQUEST_DELAY_MAX_MULTIPLIER,
  abortError, sleep, clean, snapshotNovel, publicMetadataData, publicMetadataSourceUrl, publicProviderCandidateData,
  publicCandidate, publicApplied, candidateFields, computeRandomRequestDelayMs, createProviderCompletionCooldownCoordinator,
  classifyProviderFailure, looksLikeJavascriptShell, normalizeProviderIds, safeBulkBatchId, createProviderPhaseTimings, measureProviderPhase
};
