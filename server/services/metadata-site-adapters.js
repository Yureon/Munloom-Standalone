'use strict';
// No distributed site-specific adapters. Generic matching remains shared.
const {metadataTitleSimilarity,metadataCandidateMatchScore,METADATA_ADAPTER_CPU_GUARD_PASS}=require('./metadata-site-adapter-match-utils');
module.exports={metadataTitleSimilarity,metadataCandidateMatchScore,METADATA_ADAPTER_CPU_GUARD_PASS,getMetadataSiteAdapter:()=>null,listMetadataSiteAdapters:()=>[],getMetadataSiteAdapterDescriptor:()=>null,resolveMetadataSiteDirectTarget:()=>null};
