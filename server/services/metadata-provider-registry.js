const {
  getMetadataSiteAdapter,
  listMetadataSiteAdapters,
  resolveMetadataSiteDirectTarget
} = require('./metadata-site-adapters');

const METADATA_PROVIDER_REGISTRY_PASS = 'v622-metadata-provider-security-pass';

const PROVIDERS = Object.freeze([]);

const BY_ID = new Map(PROVIDERS.map(provider => [provider.id, Object.freeze({ ...provider })]));
const BY_ADAPTER = new Map(PROVIDERS.map(provider => [provider.adapterKey, Object.freeze({ ...provider })]));

function getMetadataProvider(providerId) {
  const provider = BY_ID.get(String(providerId || ''));
  if (!provider) return null;
  const adapter = getMetadataSiteAdapter(provider.adapterKey);
  return adapter ? { ...provider, adapter } : null;
}

function listMetadataProviders() {
  return PROVIDERS.map(provider => {
    const descriptor = listMetadataSiteAdapters().find(item => item.key === provider.adapterKey) || null;
    return {
      ...provider,
      revision:descriptor && descriptor.revision || 1,
      description:descriptor && descriptor.description || '',
      browserCaptureRecommended:provider.id === 'builtin-joara',
      pass:METADATA_PROVIDER_REGISTRY_PASS
    };
  });
}

function resolveDirectMetadataTarget(value) {
  const target = resolveMetadataSiteDirectTarget(String(value || ''));
  if (!target) return null;
  const provider = BY_ADAPTER.get(target.adapterKey);
  if (!provider) return null;
  return { ...target, providerId:provider.id, provider:getMetadataProvider(provider.id) };
}

function isHostAllowed(provider, hostname, kind = 'request') {
  const host = String(hostname || '').toLowerCase();
  if (!provider || !host) return false;
  const values = kind === 'cover'
    ? provider.coverHosts
    : Array.from(new Set([...(provider.searchHosts || []), ...(provider.detailHosts || [])]));
  return values.some(value => {
    const expected = String(value || '').toLowerCase();
    return host === expected || (expected.startsWith('.') && host.endsWith(expected));
  });
}

function matchesAllowedRootQueryRule(provider, pathname, search = '') {
  if (!provider || String(pathname || '/') !== '/') return false;
  const rules = Array.isArray(provider.allowedRootQueryRules) ? provider.allowedRootQueryRules : [];
  if (!rules.length) return false;
  let params;
  try { params = new URLSearchParams(String(search || '').replace(/^\?/, '')); } catch { return false; }
  const keys = [...params.keys()];
  return rules.some(rule => {
    const required = rule && typeof rule.required === 'object' ? rule.required : {};
    for (const [key, expected] of Object.entries(required)) {
      if (params.get(key) !== String(expected)) return false;
    }
    for (const key of Array.isArray(rule && rule.nonEmpty) ? rule.nonEmpty : []) {
      const value = String(params.get(key) || '').trim();
      if (!value || value.length > 240) return false;
    }
    for (const key of Array.isArray(rule && rule.numeric) ? rule.numeric : []) {
      if (!/^\d{3,}$/u.test(String(params.get(key) || ''))) return false;
    }
    const allowedKeys = new Set(Array.isArray(rule && rule.allowedKeys) ? rule.allowedKeys.map(String) : []);
    if (allowedKeys.size && keys.some(key => !allowedKeys.has(String(key)))) return false;
    return true;
  });
}

function isPathAllowed(provider, pathname, search = '') {
  const value = String(pathname || '/');
  if (!provider) return false;
  if ((provider.allowedPathPrefixes || []).some(prefix => value.startsWith(prefix))) return true;
  if ((provider.allowedPathPatterns || []).some(pattern => {
    try { return new RegExp(pattern, 'u').test(value); } catch { return false; }
  })) return true;
  return matchesAllowedRootQueryRule(provider, value, search);
}


module.exports = {
  METADATA_PROVIDER_REGISTRY_PASS,
  getMetadataProvider,
  listMetadataProviders,
  resolveDirectMetadataTarget,
  isHostAllowed,
  isPathAllowed
};
