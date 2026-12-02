'use strict';
const path = require('path');

function createMetadataStoreDiagnostics(getContext) {
  function getStorageStatsSummary() {
    const { candidateRecordManager,appliedRecordManager,candidateShardStore,appliedShardStore,state,getRevision,getAppliedRevision,getCandidateRevision,getSettingsRevision,maxCandidateResidentBytes,mainDirty,candidateDirty,appliedDirty,writing,generation,candidateMaintenanceManager,providerSettingsManager,getCandidateStartupDiagnostics,METADATA_CANDIDATE_MAINTENANCE_PASS } = getContext();
    const candidateStats = candidateRecordManager.getStats();
    const appliedStatus = appliedRecordManager ? appliedRecordManager.getStatus() : {};
    const candidateShardStats = candidateShardStore.getStats();
    const appliedShardStats = appliedShardStore.getStats();
    return {
      pass:METADATA_CANDIDATE_MAINTENANCE_PASS,
      diagnosticsMode:'cached-summary',
      schemaVersion:Number(state.schemaVersion) || 1,
      revision:getRevision(),
      revisions:{ applied:getAppliedRevision(), candidates:getCandidateRevision(), settings:getSettingsRevision() },
      candidateCount:Math.max(0, Number(candidateStats.residentCandidateCount) || 0),
      appliedCount:Math.max(0, Number(appliedStatus.recordCount) || 0),
      residentCandidateLogicalBytes:Math.max(0, Number(candidateStats.residentCandidateLogicalBytes) || 0),
      residentCandidateByteLimit:maxCandidateResidentBytes,
      indexEntries:{
        ...(candidateStats.indexes || {}),
        appliedAliases:appliedRecordManager.getIndexStats().aliases,
        appliedWorkKeys:appliedRecordManager.getIndexStats().workKeys,
        appliedCandidateLinks:appliedRecordManager.getIndexStats().candidateLinks
      },
      dirty:mainDirty || candidateDirty || appliedDirty,
      mainDirty, candidateDirty, appliedDirty,
      writing:!!writing,
      generation,
      candidateStartup:getCandidateStartupDiagnostics?.() || null,
      candidateShards:candidateShardStats,
      appliedShards:appliedShardStats,
      candidateMaintenance:candidateMaintenanceManager ? candidateMaintenanceManager.getStatus() : null,
      providerSettings:providerSettingsManager ? providerSettingsManager.getStatus() : null,
      appliedRecords:appliedStatus,
      candidateRecords:candidateStats
    };
  }

  function getStorageStats() {
    const { candidateRecordManager,appliedRecordManager,candidateShardStore,appliedShardStore,state,getRevision,getAppliedRevision,getCandidateRevision,getSettingsRevision,maxCandidateResidentBytes,mainDirty,candidateDirty,appliedDirty,candidateMaintenanceManager,providerSettingsManager,lastCompression,fileBytesSync,storePath,lastAppliedCompression,compressedStorePath,appliedStorePath,protectedCandidateIds,maxCandidates,maxCandidatesPerWork,candidateLoadSource,candidateLoadSeen,candidateLoadRemoved,getCandidateStartupDiagnostics,loadedSource,appliedLoadedSource,compressionLevel,METADATA_CANDIDATE_MAINTENANCE_PASS,METADATA_COMPRESSED_STORE_PASS,V675_METADATA_COMPACT_INDEX_PASS,V675_METADATA_STARTUP_BOUND_PASS,V676_METADATA_BOUNDED_SHARD_LOAD_PASS,V677_METADATA_HARD_RESIDENT_BOUND_PASS,V677_METADATA_INCREMENTAL_EVICTION_PASS,V677_METADATA_APPLIED_PROVENANCE_PASS,METADATA_APPLIED_SHARD_PASS,METADATA_APPLIED_SHARD_V2_PASS,METADATA_APPLIED_RESIDENT_BOUND_PASS,METADATA_CANDIDATE_SHARD_PASS } = getContext();
    const candidates = Object.values(state.candidates || {}).filter(Boolean);
    const applied = Object.values(state.applied || {}).filter(Boolean);
    const candidateStats = candidateRecordManager.getStats();
    const appliedIndexes = appliedRecordManager.getIndexStats();
    const candidateShardStats = candidateShardStore.getStats();
    const appliedShardStats = appliedShardStore.getStats();
    const mainLogicalBytes = Math.max(0, Number(lastCompression.jsonBytes) || fileBytesSync(storePath));
    const candidateLogicalBytes = Math.max(0, Number(candidateShardStats.logicalBytes) || 0);
    const appliedLogicalBytes = Math.max(0, Number(lastAppliedCompression.jsonBytes) || 0) + Math.max(0, Number(appliedShardStats.logicalBytes) || 0);
    const logicalBytes = mainLogicalBytes + candidateLogicalBytes + appliedLogicalBytes;
    const mainCompressedBytes = fileBytesSync(compressedStorePath);
    const candidateCompressedBytes = Math.max(0, Number(candidateShardStats.compressedBytes) || 0);
    const appliedCompressedBytes = fileBytesSync(appliedStorePath) + Math.max(0, Number(appliedShardStats.compressedBytes) || 0);
    const compressedBytes = mainCompressedBytes + candidateCompressedBytes + appliedCompressedBytes;
    const mainBackupBytes = fileBytesSync(`${compressedStorePath}.bak`);
    const candidateBackupBytes = Math.max(0, Number(candidateShardStats.backupBytes) || 0);
    const appliedBackupBytes = fileBytesSync(`${appliedStorePath}.bak`) + Math.max(0, Number(appliedShardStats.backupBytes) || 0);
    const backupBytes = mainBackupBytes + candidateBackupBytes + appliedBackupBytes;
    const legacyBytes = fileBytesSync(storePath) + fileBytesSync(`${storePath}.bak`);
    const protectedIds = protectedCandidateIds();
    return {
      pass:METADATA_CANDIDATE_MAINTENANCE_PASS,
      compressionPass:METADATA_COMPRESSED_STORE_PASS,
      schemaVersion:Number(state.schemaVersion) || 1,
      revision:getRevision(),
      revisions:{ applied:getAppliedRevision(), candidates:getCandidateRevision(), settings:getSettingsRevision() },
      candidateCount:candidates.length,
      appliedCount:applied.length,
      protectedCandidateCount:candidates.filter(candidate => protectedIds.has(String(candidate.id || ''))).length,
      candidateLimit:maxCandidates,
      candidatePerWorkLimit:maxCandidatesPerWork,
      compactIndexPass:V675_METADATA_COMPACT_INDEX_PASS,
      startupBoundPass:V675_METADATA_STARTUP_BOUND_PASS,
      boundedShardLoadPass:V676_METADATA_BOUNDED_SHARD_LOAD_PASS,
      hardResidentBoundPass:V677_METADATA_HARD_RESIDENT_BOUND_PASS,
      incrementalEvictionPass:V677_METADATA_INCREMENTAL_EVICTION_PASS,
      appliedProvenancePass:V677_METADATA_APPLIED_PROVENANCE_PASS,
      residentCandidateCount:candidateStats.residentCandidateCount,
      residentCandidateLogicalBytes:candidateStats.residentCandidateLogicalBytes,
      residentCandidateByteLimit:maxCandidateResidentBytes,
      candidateLoad:{ source:candidateLoadSource, seen:candidateLoadSeen, removed:candidateLoadRemoved },
      candidateStartup:getCandidateStartupDiagnostics?.() || null,
      indexEntries:{
        ...candidateStats.indexes,
        appliedAliases:appliedIndexes.aliases,
        appliedWorkKeys:appliedIndexes.workKeys,
        appliedCandidateLinks:appliedIndexes.candidateLinks
      },
      candidateRecords:candidateStats,
      logicalBytes,
      logicalBytesApproximate:mainDirty || candidateDirty || appliedDirty,
      compressedBytes,
      mainCompressedBytes,
      candidateCompressedBytes,
      appliedCompressedBytes,
      backupBytes,
      mainBackupBytes,
      candidateBackupBytes,
      appliedBackupBytes,
      legacyBytes,
      totalDiskBytes:compressedBytes + backupBytes + legacyBytes,
      compressionRatio:logicalBytes ? Number((compressedBytes / logicalBytes).toFixed(4)) : 0,
      loadedSource,
      appliedLoadedSource,
      appliedStorePath:path.basename(appliedStorePath),
      appliedShardPass:METADATA_APPLIED_SHARD_PASS,
      appliedShardV2Pass:METADATA_APPLIED_SHARD_V2_PASS,
      appliedResidentBoundPass:METADATA_APPLIED_RESIDENT_BOUND_PASS,
      appliedShards:appliedShardStats,
      candidateShardPass:METADATA_CANDIDATE_SHARD_PASS,
      candidateShards:candidateShardStats,
      compressionLevel,
      maxCandidates,
      maxCandidatesPerWork,
      candidateMaintenance:candidateMaintenanceManager ? candidateMaintenanceManager.getStatus() : null,
      providerSettings:providerSettingsManager ? providerSettingsManager.getStatus() : null,
      appliedRecords:appliedRecordManager ? appliedRecordManager.getStatus() : null
    };
  }

  function getRuntimeMemoryStatus() {
    const { candidateRecordManager,appliedRecordManager,appliedShardStore,mainDirty,candidateDirty,appliedDirty,writing } = getContext();
    const candidateStats = candidateRecordManager.getStats();
    const candidateIndexes = candidateStats && candidateStats.indexes || {};
    const appliedStatus = appliedRecordManager ? appliedRecordManager.getStatus() : {};
    const appliedIndexes = appliedStatus && appliedStatus.indexes || {};
    const appliedShardStats = appliedShardStore.getStats();
    return {
      pass:'v858-metadata-runtime-memory-status-pass',
      residentCandidateCount:Math.max(0, Number(candidateStats && candidateStats.residentCandidateCount) || 0),
      residentCandidateLogicalBytes:Math.max(0, Number(candidateStats && candidateStats.residentCandidateLogicalBytes) || 0),
      candidateIndexEntries:Object.values(candidateIndexes).reduce((sum, value) => sum + Math.max(0, Number(value) || 0), 0),
      appliedIndexEntries:Object.values(appliedIndexes).reduce((sum, value) => sum + Math.max(0, Number(value) || 0), 0),
      appliedSynopsisCount:Math.max(0, Number(appliedShardStats && appliedShardStats.residentSynopsisCount) || 0),
      appliedSynopsisBytes:Math.max(0, Number(appliedShardStats && appliedShardStats.residentSynopsisBytes) || 0),
      presentationJournalEntries:Math.max(0, Number(appliedStatus && appliedStatus.presentationJournalEntries) || 0),
      pendingPresentationChanges:Math.max(0, Number(appliedStatus && appliedStatus.pendingPresentationChanges) || 0),
      dirty:!!(mainDirty || candidateDirty || appliedDirty),
      writing:!!writing
    };
  }

  return {getStorageStatsSummary,getStorageStats,getRuntimeMemoryStatus};
}
module.exports={createMetadataStoreDiagnostics};
