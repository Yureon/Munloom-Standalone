'use strict';

const { monitorEventLoopDelay, performance } = require('perf_hooks');
const v8 = require('v8');

const RUNTIME_HEALTH_MONITOR_PASS = 'v859-runtime-heap-pressure-signal-pass';
const RUNTIME_HEALTH_DEFAULT_SAMPLE_INTERVAL_MS = 30 * 1000;
const RUNTIME_HEALTH_DEFAULT_MAX_SAMPLES = 240;
const MIB = 1024 * 1024;
const HEAP_LIMIT_WARN_RATIO = 0.8;
const HEAP_LIMIT_MIN_BYTES = 128 * MIB;

const ATTRIBUTION_METRICS = Object.freeze([
  { key:'contentFileCacheBytes', scope:'content', label:'file cache bytes', unit:'bytes' },
  { key:'contentFileCacheEntries', scope:'content', label:'file cache entries', unit:'count' },
  { key:'contentInflightEntries', scope:'content', label:'inflight cache entries', unit:'count' },
  { key:'contentChunkIndexPending', scope:'content', label:'chunk index pending', unit:'count' },
  { key:'contentWorkers', scope:'content', label:'worker threads', unit:'count' },
  { key:'contentWorkerQueued', scope:'content', label:'worker queued tasks', unit:'count' },
  { key:'metadataResidentCandidateBytes', scope:'metadata', label:'resident candidate bytes', unit:'bytes' },
  { key:'metadataResidentCandidateCount', scope:'metadata', label:'resident candidates', unit:'count' },
  { key:'metadataCandidateIndexEntries', scope:'metadata', label:'candidate index entries', unit:'count' },
  { key:'metadataAppliedSynopsisBytes', scope:'metadata', label:'applied synopsis bytes', unit:'bytes' },
  { key:'metadataAppliedSynopsisCount', scope:'metadata', label:'applied synopsis count', unit:'count' },
  { key:'metadataQueueTotalJobs', scope:'metadata', label:'queue resident jobs', unit:'count' },
  { key:'metadataQueueActiveJobs', scope:'metadata', label:'queue active jobs', unit:'count' },
  { key:'libraryNovelCount', scope:'library', label:'cached novels', unit:'count' },
  { key:'libraryAliasIndexCount', scope:'library', label:'alias index entries', unit:'count' },
  { key:'libraryTitleIndexCount', scope:'library', label:'title index entries', unit:'count' },
  { key:'libraryDirectorySignatureCount', scope:'library', label:'directory signatures', unit:'count' },
  { key:'fingerprintEntryCount', scope:'fingerprint', label:'fingerprint entries', unit:'count' },
  { key:'fingerprintQueueLength', scope:'fingerprint', label:'fingerprint queue', unit:'count' },
  { key:'fingerprintPendingSemanticChanges', scope:'fingerprint', label:'pending semantic changes', unit:'count' },
  { key:'fingerprintJournalSize', scope:'fingerprint', label:'semantic journal entries', unit:'count' },
  { key:'shelfResponseCacheBytes', scope:'shelf', label:'response cache bytes', unit:'bytes' },
  { key:'shelfResponseCacheEntries', scope:'shelf', label:'response cache entries', unit:'count' },
  { key:'shelfSelectionSnapshotRefs', scope:'shelf', label:'selection snapshot refs', unit:'count' },
  { key:'shelfFacetDatasetRefs', scope:'shelf', label:'facet dataset refs', unit:'count' },
  { key:'shelfFolderFacetDatasetRefs', scope:'shelf', label:'folder facet refs', unit:'count' },
  { key:'shelfPendingTasks', scope:'shelf', label:'presentation pending tasks', unit:'count' },
  { key:'variantWorkers', scope:'shelf', label:'variant worker threads', unit:'count' },
  { key:'variantPendingTasks', scope:'shelf', label:'variant pending tasks', unit:'count' },
  { key:'playwrightContexts', scope:'playwright', label:'browser contexts', unit:'count' },
  { key:'playwrightPages', scope:'playwright', label:'browser pages', unit:'count' },
  { key:'playwrightProviderLocks', scope:'playwright', label:'provider locks', unit:'count' },
  { key:'blockManifestCacheEntries', scope:'blockManifest', label:'manifest cache entries', unit:'count' },
  { key:'blockManifestHotEntries', scope:'blockManifest', label:'folder hot-cache entries', unit:'count' },
  { key:'blockManifestInflightEntries', scope:'blockManifest', label:'manifest inflight entries', unit:'count' }
]);

function finite(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function clampInt(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.round(number)));
}

function bytesPerHour(deltaBytes, durationMs) {
  if (!(durationMs > 0)) return 0;
  return Math.round((finite(deltaBytes) * 60 * 60 * 1000) / durationMs);
}

function snapshotMemory(memory = {}, heapStatistics = {}) {
  const heapUsed = Math.max(0, finite(memory.heapUsed));
  const heapTotal = Math.max(0, finite(memory.heapTotal));
  const rss = Math.max(0, finite(memory.rss));
  const heapSizeLimit = Math.max(0, finite(heapStatistics.heap_size_limit));
  const totalAvailableSize = Math.max(0, finite(heapStatistics.total_available_size));
  const heapAllocatedOccupancyRatio = heapTotal > 0 ? heapUsed / heapTotal : 0;
  const heapLimitUsedRatio = heapSizeLimit > 0 ? heapUsed / heapSizeLimit : 0;
  return {
    rss,
    heapTotal,
    heapUsed,
    // Backward-compatible field. This is allocated-heap occupancy, not a heap-limit pressure signal.
    heapUsedRatio:heapAllocatedOccupancyRatio,
    heapAllocatedOccupancyRatio,
    heapSizeLimit,
    heapLimitUsedRatio,
    heapLimitHeadroomBytes:heapSizeLimit > 0 ? Math.max(0, heapSizeLimit - heapUsed) : 0,
    totalAvailableSize,
    external:Math.max(0, finite(memory.external)),
    arrayBuffers:Math.max(0, finite(memory.arrayBuffers)),
    rssMinusHeapTotal:Math.max(0, rss - heapTotal)
  };
}

function snapshotResourceUsage(resource = {}) {
  return {
    userCPUTime:Math.max(0, finite(resource.userCPUTime)),
    systemCPUTime:Math.max(0, finite(resource.systemCPUTime)),
    voluntaryContextSwitches:Math.max(0, finite(resource.voluntaryContextSwitches)),
    involuntaryContextSwitches:Math.max(0, finite(resource.involuntaryContextSwitches)),
    fsRead:Math.max(0, finite(resource.fsRead)),
    fsWrite:Math.max(0, finite(resource.fsWrite))
  };
}

function normalizeAttribution(input) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const output = {};
  for (const metric of ATTRIBUTION_METRICS) output[metric.key] = Math.max(0, finite(source[metric.key]));
  return output;
}

function buildTrend(samples = []) {
  const list = Array.isArray(samples) ? samples.filter(Boolean) : [];
  if (list.length < 2) {
    return {
      durationMs:0,
      rssDeltaBytes:0,
      heapTotalDeltaBytes:0,
      heapUsedDeltaBytes:0,
      externalDeltaBytes:0,
      arrayBuffersDeltaBytes:0,
      rssMinusHeapTotalDeltaBytes:0,
      rssGrowthPerHourBytes:0,
      heapTotalGrowthPerHourBytes:0,
      heapUsedGrowthPerHourBytes:0,
      externalGrowthPerHourBytes:0,
      arrayBuffersGrowthPerHourBytes:0,
      rssMinusHeapTotalGrowthPerHourBytes:0,
      rssGrowthRatio:0,
      heapUsedGrowthRatio:0
    };
  }
  const first = list[0];
  const last = list[list.length - 1];
  const durationMs = Math.max(0, finite(last.at) - finite(first.at));
  const fields = ['rss','heapTotal','heapUsed','external','arrayBuffers','rssMinusHeapTotal'];
  const deltas = Object.fromEntries(fields.map(key => [key, finite(last.memory?.[key]) - finite(first.memory?.[key])]));
  const firstRss = Math.max(0, finite(first.memory?.rss));
  const firstHeap = Math.max(0, finite(first.memory?.heapUsed));
  return {
    durationMs,
    rssDeltaBytes:deltas.rss,
    heapTotalDeltaBytes:deltas.heapTotal,
    heapUsedDeltaBytes:deltas.heapUsed,
    externalDeltaBytes:deltas.external,
    arrayBuffersDeltaBytes:deltas.arrayBuffers,
    rssMinusHeapTotalDeltaBytes:deltas.rssMinusHeapTotal,
    rssGrowthPerHourBytes:bytesPerHour(deltas.rss, durationMs),
    heapTotalGrowthPerHourBytes:bytesPerHour(deltas.heapTotal, durationMs),
    heapUsedGrowthPerHourBytes:bytesPerHour(deltas.heapUsed, durationMs),
    externalGrowthPerHourBytes:bytesPerHour(deltas.external, durationMs),
    arrayBuffersGrowthPerHourBytes:bytesPerHour(deltas.arrayBuffers, durationMs),
    rssMinusHeapTotalGrowthPerHourBytes:bytesPerHour(deltas.rssMinusHeapTotal, durationMs),
    rssGrowthRatio:firstRss > 0 ? deltas.rss / firstRss : 0,
    heapUsedGrowthRatio:firstHeap > 0 ? deltas.heapUsed / firstHeap : 0
  };
}

function buildLowWater(samples = []) {
  const list = Array.isArray(samples) ? samples.filter(Boolean) : [];
  const recent = list.slice(-20);
  function minimum(source, key) {
    if (!source.length) return 0;
    return source.reduce((min, entry) => Math.min(min, Math.max(0, finite(entry.memory?.[key]))), Number.POSITIVE_INFINITY) || 0;
  }
  return {
    rss:minimum(list, 'rss'),
    heapUsed:minimum(list, 'heapUsed'),
    external:minimum(list, 'external'),
    arrayBuffers:minimum(list, 'arrayBuffers'),
    rssMinusHeapTotal:minimum(list, 'rssMinusHeapTotal'),
    recent20Rss:minimum(recent, 'rss'),
    recent20HeapUsed:minimum(recent, 'heapUsed')
  };
}

function buildResourceTrend(samples = []) {
  const list = Array.isArray(samples) ? samples.filter(entry => entry && entry.resource) : [];
  if (list.length < 2) return { userCPUTimeDelta:0, systemCPUTimeDelta:0, voluntaryContextSwitchesDelta:0, involuntaryContextSwitchesDelta:0, fsReadDelta:0, fsWriteDelta:0 };
  const first = list[0].resource;
  const last = list[list.length - 1].resource;
  const delta = key => Math.max(0, finite(last[key]) - finite(first[key]));
  return {
    userCPUTimeDelta:delta('userCPUTime'),
    systemCPUTimeDelta:delta('systemCPUTime'),
    voluntaryContextSwitchesDelta:delta('voluntaryContextSwitches'),
    involuntaryContextSwitchesDelta:delta('involuntaryContextSwitches'),
    fsReadDelta:delta('fsRead'),
    fsWriteDelta:delta('fsWrite')
  };
}

function pearson(xs, ys) {
  const count = Math.min(xs.length, ys.length);
  if (count < 4) return 0;
  let sumX = 0; let sumY = 0;
  for (let i = 0; i < count; i += 1) { sumX += xs[i]; sumY += ys[i]; }
  const meanX = sumX / count; const meanY = sumY / count;
  let numerator = 0; let xSquares = 0; let ySquares = 0;
  for (let i = 0; i < count; i += 1) {
    const dx = xs[i] - meanX; const dy = ys[i] - meanY;
    numerator += dx * dy; xSquares += dx * dx; ySquares += dy * dy;
  }
  const denominator = Math.sqrt(xSquares * ySquares);
  return denominator > 0 ? Math.max(-1, Math.min(1, numerator / denominator)) : 0;
}

function buildAttribution(samples = []) {
  const list = Array.isArray(samples) ? samples.filter(entry => entry && entry.attribution) : [];
  const latest = list.length ? list[list.length - 1].attribution : normalizeAttribution({});
  const indicators = [];
  for (const metric of ATTRIBUTION_METRICS) {
    const xs = [];
    const ys = [];
    for (const entry of list) {
      const value = Number(entry.attribution?.[metric.key]);
      const rss = Number(entry.memory?.rss);
      if (!Number.isFinite(value) || !Number.isFinite(rss)) continue;
      xs.push(value); ys.push(rss);
    }
    const first = xs.length ? xs[0] : 0;
    const last = xs.length ? xs[xs.length - 1] : 0;
    indicators.push({
      key:metric.key,
      scope:metric.scope,
      label:metric.label,
      unit:metric.unit,
      latest:last,
      delta:last - first,
      rssCorrelation:Number(pearson(xs, ys).toFixed(4)),
      samples:xs.length
    });
  }
  const suspects = indicators
    .filter(item => item.samples >= 8 && item.delta > 0 && item.rssCorrelation >= 0.65)
    .sort((a, b) => b.rssCorrelation - a.rssCorrelation || b.delta - a.delta)
    .slice(0, 8);
  return {
    pass:RUNTIME_HEALTH_MONITOR_PASS,
    sampleCount:list.length,
    latest:{ ...latest },
    indicators,
    suspects,
    suspectCount:suspects.length,
    criteria:{ minSamples:8, positiveDelta:true, minRssCorrelation:0.65 },
    note:'상관관계는 원인 판정이 아니라 RSS와 함께 움직인 resident gauge를 좁히기 위한 보조 지표입니다.'
  };
}

function buildWarnings(latest = null, trend = {}, attribution = null) {
  if (!latest) return [];
  const warnings = [];
  const heapLimitRatio = finite(latest.memory?.heapLimitUsedRatio);
  const heapSizeLimit = finite(latest.memory?.heapSizeLimit);
  if (heapSizeLimit >= HEAP_LIMIT_MIN_BYTES && heapLimitRatio >= HEAP_LIMIT_WARN_RATIO) {
    warnings.push({
      code:'runtime_heap_pressure',
      grade:'warn',
      metric:'heapLimitUsedRatio',
      value:heapLimitRatio,
      threshold:HEAP_LIMIT_WARN_RATIO,
      message:'V8 heap limit 대비 사용량이 높습니다.',
      action:'지속되면 장시간 세션의 resident cache/queue 보유량과 GC 후 heap low-water 추이를 확인하세요.'
    });
  }
  const p95 = finite(latest.eventLoop?.p95Ms);
  if (p95 >= 80) {
    warnings.push({
      code:'runtime_event_loop_p95',
      grade:'warn',
      metric:'eventLoopP95Ms',
      value:p95,
      threshold:80,
      message:'event loop 지연 p95가 높습니다.',
      action:'동기 파일 I/O, 대형 JSON 직렬화, CPU 집약 작업이 request path에 있는지 확인하세요.'
    });
  }
  if (finite(trend.durationMs) >= 10 * 60 * 1000
      && finite(trend.rssDeltaBytes) >= 128 * MIB
      && finite(trend.rssGrowthRatio) >= 0.2
      && finite(trend.rssGrowthPerHourBytes) >= 64 * MIB) {
    const suspects = Array.isArray(attribution?.suspects) ? attribution.suspects.slice(0, 3) : [];
    const related = suspects.map(item => `${item.scope}.${item.label}`);
    warnings.push({
      code:'runtime_rss_sustained_growth',
      grade:'warn',
      metric:'rssGrowthPerHourBytes',
      value:trend.rssGrowthPerHourBytes,
      threshold:64 * MIB,
      message:'장시간 관측 구간에서 RSS가 지속 증가하고 있습니다.',
      action:related.length
        ? `RSS와 함께 증가한 resident 지표(${related.join(', ')})의 eviction/close 경로를 우선 확인하세요. 상관관계만으로 원인을 확정하지 마세요.`
        : 'content cache, metadata queue, shelf snapshot, worker/Playwright 수명과 eviction/close 경로를 점검하세요.',
      relatedIndicators:related
    });
  }
  return warnings;
}

function createRuntimeHealthMonitorService(options = {}) {
  const now = typeof options.now === 'function' ? options.now : () => Date.now();
  const memoryUsage = typeof options.memoryUsage === 'function' ? options.memoryUsage : () => process.memoryUsage();
  const resourceUsage = typeof options.resourceUsage === 'function' ? options.resourceUsage : () => (typeof process.resourceUsage === 'function' ? process.resourceUsage() : {});
  const heapStatistics = typeof options.heapStatistics === 'function' ? options.heapStatistics : () => (typeof v8.getHeapStatistics === 'function' ? v8.getHeapStatistics() : {});
  const attributionSnapshot = typeof options.attributionSnapshot === 'function' ? options.attributionSnapshot : () => ({});
  const perf = options.performance || performance;
  const createHistogram = typeof options.monitorEventLoopDelay === 'function' ? options.monitorEventLoopDelay : monitorEventLoopDelay;
  const sampleIntervalMs = clampInt(options.sampleIntervalMs, 1000, 10 * 60 * 1000, RUNTIME_HEALTH_DEFAULT_SAMPLE_INTERVAL_MS);
  const maxSamples = clampInt(options.maxSamples, 8, 1440, RUNTIME_HEALTH_DEFAULT_MAX_SAMPLES);
  const histogramResolutionMs = clampInt(options.histogramResolutionMs, 10, 1000, 20);
  const setIntervalFn = options.setInterval || setInterval;
  const clearIntervalFn = options.clearInterval || clearInterval;

  let timer = null;
  let histogram = null;
  let startedAt = 0;
  let previousElu = null;
  let attributionErrorCount = 0;
  const samples = [];
  const peaks = {
    rss:0,
    heapUsed:0,
    heapUsedRatio:0,
    heapLimitUsedRatio:0,
    external:0,
    arrayBuffers:0,
    rssMinusHeapTotal:0,
    eventLoopP95Ms:0,
    eventLoopMaxMs:0,
    eventLoopUtilization:0
  };

  function readElu() {
    if (!perf || typeof perf.eventLoopUtilization !== 'function') return null;
    try { return perf.eventLoopUtilization(); } catch { return null; }
  }

  function eventLoopSnapshot() {
    let p95Ms = 0;
    let maxMs = 0;
    let meanMs = 0;
    if (histogram) {
      try {
        p95Ms = Math.max(0, finite(histogram.percentile(95)) / 1e6);
        maxMs = Math.max(0, finite(histogram.max) / 1e6);
        meanMs = Math.max(0, finite(histogram.mean) / 1e6);
        histogram.reset();
      } catch {}
    }
    const currentElu = readElu();
    let utilization = 0;
    if (currentElu && previousElu) {
      const active = Math.max(0, finite(currentElu.active) - finite(previousElu.active));
      const idle = Math.max(0, finite(currentElu.idle) - finite(previousElu.idle));
      const total = active + idle;
      utilization = total > 0 ? active / total : 0;
    } else if (currentElu) {
      utilization = Math.max(0, finite(currentElu.utilization));
    }
    previousElu = currentElu;
    return { p95Ms, maxMs, meanMs, utilization };
  }

  function sample() {
    let attribution = null;
    try { attribution = normalizeAttribution(attributionSnapshot() || {}); }
    catch { attributionErrorCount += 1; attribution = normalizeAttribution({}); }
    let resource = {};
    try { resource = snapshotResourceUsage(resourceUsage()); } catch { resource = snapshotResourceUsage({}); }
    let heapStats = {};
    try { heapStats = heapStatistics() || {}; } catch { heapStats = {}; }
    const entry = {
      at:now(),
      memory:snapshotMemory(memoryUsage(), heapStats),
      resource,
      attribution,
      eventLoop:eventLoopSnapshot()
    };
    samples.push(entry);
    if (samples.length > maxSamples) samples.splice(0, samples.length - maxSamples);
    peaks.rss = Math.max(peaks.rss, entry.memory.rss);
    peaks.heapUsed = Math.max(peaks.heapUsed, entry.memory.heapUsed);
    peaks.heapUsedRatio = Math.max(peaks.heapUsedRatio, entry.memory.heapUsedRatio);
    peaks.heapLimitUsedRatio = Math.max(peaks.heapLimitUsedRatio, entry.memory.heapLimitUsedRatio);
    peaks.external = Math.max(peaks.external, entry.memory.external);
    peaks.arrayBuffers = Math.max(peaks.arrayBuffers, entry.memory.arrayBuffers);
    peaks.rssMinusHeapTotal = Math.max(peaks.rssMinusHeapTotal, entry.memory.rssMinusHeapTotal);
    peaks.eventLoopP95Ms = Math.max(peaks.eventLoopP95Ms, entry.eventLoop.p95Ms);
    peaks.eventLoopMaxMs = Math.max(peaks.eventLoopMaxMs, entry.eventLoop.maxMs);
    peaks.eventLoopUtilization = Math.max(peaks.eventLoopUtilization, entry.eventLoop.utilization);
    return entry;
  }

  function start() {
    if (timer) return getStatus();
    startedAt = startedAt || now();
    try {
      histogram = createHistogram({ resolution:histogramResolutionMs });
      histogram.enable();
    } catch {
      histogram = null;
    }
    previousElu = readElu();
    sample();
    timer = setIntervalFn(sample, sampleIntervalMs);
    if (timer && typeof timer.unref === 'function') timer.unref();
    return getStatus();
  }

  function stop() {
    if (timer) clearIntervalFn(timer);
    timer = null;
    try { histogram?.disable?.(); } catch {}
    histogram = null;
    return { ok:true, pass:RUNTIME_HEALTH_MONITOR_PASS, sampleCount:samples.length };
  }

  function getStatus() {
    const latest = samples.length ? samples[samples.length - 1] : null;
    const trend = buildTrend(samples);
    const attribution = buildAttribution(samples);
    const warnings = buildWarnings(latest, trend, attribution);
    return {
      available:true,
      pass:RUNTIME_HEALTH_MONITOR_PASS,
      running:!!timer,
      startedAt,
      sampleIntervalMs,
      maxSamples,
      sampleCount:samples.length,
      retainedSpanMs:samples.length > 1 ? Math.max(0, finite(samples[samples.length - 1].at) - finite(samples[0].at)) : 0,
      latest,
      peaks:{ ...peaks },
      lowWater:buildLowWater(samples),
      trend,
      resourceTrend:buildResourceTrend(samples),
      attribution,
      attributionErrorCount,
      warnings,
      warningCount:warnings.length,
      ok:warnings.length === 0
    };
  }

  return { start, stop, sample, getStatus };
}

module.exports = {
  RUNTIME_HEALTH_MONITOR_PASS,
  RUNTIME_HEALTH_DEFAULT_SAMPLE_INTERVAL_MS,
  RUNTIME_HEALTH_DEFAULT_MAX_SAMPLES,
  HEAP_LIMIT_WARN_RATIO,
  ATTRIBUTION_METRICS,
  snapshotMemory,
  snapshotResourceUsage,
  buildTrend,
  buildLowWater,
  buildAttribution,
  buildWarnings,
  createRuntimeHealthMonitorService
};
