'use strict';

const {
  METADATA_TITLE_NORMALIZATION_SETTINGS_PASS,
  normalizeTitleNormalizationSettings
} = require('./metadata-title-normalization');

const METADATA_PROVIDER_SETTINGS_MANAGER_PASS = 'v823-metadata-provider-settings-manager-pass';

function createMetadataProviderSettingsManager(options = {}) {
  const getSettingsState = options.getSettingsState;
  const markDirty = options.markDirty;
  const runSerializedDurableMutation = options.runSerializedDurableMutation;
  const flush = options.flush;
  const restoreAfterFailedMutation = options.restoreAfterFailedMutation;
  const cloneJson = options.cloneJson;
  const providerSettingsPass = String(options.providerSettingsPass || 'metadata-provider-settings-pass');

  for (const [name, value] of Object.entries({ getSettingsState, markDirty, runSerializedDurableMutation, flush, restoreAfterFailedMutation, cloneJson })) {
    if (typeof value !== 'function') throw new TypeError(`metadata provider settings manager requires ${name}`);
  }

  const metrics = {
    mutations:0,
    durableWrites:0,
    rollbacks:0,
    lastMutationAt:0,
    lastRollbackAt:0
  };

  function state() {
    const settings = getSettingsState();
    if (!settings.providers || typeof settings.providers !== 'object' || Array.isArray(settings.providers)) settings.providers = {};
    if (!settings.providerDefinitions || typeof settings.providerDefinitions !== 'object' || Array.isArray(settings.providerDefinitions)) settings.providerDefinitions = {};
    return settings;
  }

  function noteMutation() {
    metrics.mutations += 1;
    metrics.lastMutationAt = Date.now();
  }

  function normalizeProviderSettingNumber(patch, key, current, min, max, integer = false) {
    if (!Object.prototype.hasOwnProperty.call(patch, key)) return current == null ? null : current;
    if (patch[key] == null || patch[key] === '') return null;
    const value = Number(patch[key]);
    if (!Number.isFinite(value) || value < min || value > max) {
      throw Object.assign(new Error(`${key} must be between ${min} and ${max}`), { code:'METADATA_PROVIDER_SETTINGS_INVALID', field:key });
    }
    return integer ? Math.floor(value) : value;
  }

  function getProviderSettings(providerId) {
    const stored = state().providers[String(providerId)] || {};
    return {
      enabled:stored.enabled !== false,
      priority:stored.priority == null ? null : Number(stored.priority),
      autoApply:stored.autoApply !== false,
      autoApplyThreshold:stored.autoApplyThreshold == null ? null : Number(stored.autoApplyThreshold),
      requestIntervalMs:stored.requestIntervalMs == null ? null : Number(stored.requestIntervalMs),
      searchLimit:stored.searchLimit == null ? null : Number(stored.searchLimit),
      titleNormalization:normalizeTitleNormalizationSettings(stored.titleNormalization || {}),
      titleNormalizationPass:METADATA_TITLE_NORMALIZATION_SETTINGS_PASS,
      pass:providerSettingsPass
    };
  }

  function setProviderSettings(providerId, patch = {}) {
    const settings = state();
    const key = String(providerId);
    const current = getProviderSettings(key);
    settings.providers[key] = {
      enabled:patch.enabled == null ? current.enabled !== false : !!patch.enabled,
      priority:normalizeProviderSettingNumber(patch, 'priority', current.priority, 1, 999, true),
      autoApply:patch.autoApply == null ? current.autoApply !== false : !!patch.autoApply,
      autoApplyThreshold:normalizeProviderSettingNumber(patch, 'autoApplyThreshold', current.autoApplyThreshold, 0.7, 1, false),
      requestIntervalMs:normalizeProviderSettingNumber(patch, 'requestIntervalMs', current.requestIntervalMs, 3000, 60000, true),
      searchLimit:normalizeProviderSettingNumber(patch, 'searchLimit', current.searchLimit, 1, 10, true),
      titleNormalization:normalizeTitleNormalizationSettings(
        Object.prototype.hasOwnProperty.call(patch, 'titleNormalization') ? patch.titleNormalization : current.titleNormalization
      )
    };
    markDirty('settings');
    noteMutation();
    return getProviderSettings(key);
  }

  function setProviderSettingsDurably(providerId, patch = {}) {
    return runSerializedDurableMutation(async () => {
      const settingsState = state();
      const key = String(providerId);
      const hadPrevious = Object.prototype.hasOwnProperty.call(settingsState.providers, key);
      const previous = hadPrevious ? cloneJson(settingsState.providers[key]) : null;
      const settings = setProviderSettings(key, patch);
      const expected = JSON.stringify(settingsState.providers[key]);
      try {
        await flush();
        metrics.durableWrites += 1;
        return settings;
      } catch (error) {
        restoreAfterFailedMutation(() => {
          if (JSON.stringify(settingsState.providers[key]) !== expected) return false;
          if (hadPrevious) settingsState.providers[key] = previous;
          else delete settingsState.providers[key];
          metrics.rollbacks += 1;
          metrics.lastRollbackAt = Date.now();
          return true;
        }, 'settings');
        throw error;
      }
    });
  }

  function getProviderDefinition(providerId) {
    const key = String(providerId || '');
    const value = state().providerDefinitions[key];
    return value && typeof value === 'object' ? cloneJson(value) : null;
  }

  function listProviderDefinitions() {
    return Object.values(state().providerDefinitions).filter(value => value && typeof value === 'object').map(cloneJson);
  }

  function setProviderDefinition(providerId, definition) {
    const key = String(providerId || '');
    if (!key) throw Object.assign(new Error('metadata provider definition id is required'), { code:'METADATA_PROVIDER_DEFINITION_INVALID', field:'id' });
    if (!definition || typeof definition !== 'object' || Array.isArray(definition)) throw Object.assign(new Error('metadata provider definition is required'), { code:'METADATA_PROVIDER_DEFINITION_INVALID' });
    state().providerDefinitions[key] = cloneJson(definition);
    markDirty('settings');
    noteMutation();
    return getProviderDefinition(key);
  }

  function setProviderDefinitionDurably(providerId, definition) {
    return runSerializedDurableMutation(async () => {
      const source = state().providerDefinitions;
      const key = String(providerId || '');
      const hadPrevious = Object.prototype.hasOwnProperty.call(source, key);
      const previous = hadPrevious ? cloneJson(source[key]) : null;
      const saved = setProviderDefinition(key, definition);
      const expected = JSON.stringify(source[key]);
      try {
        await flush();
        metrics.durableWrites += 1;
        return saved;
      } catch (error) {
        restoreAfterFailedMutation(() => {
          if (JSON.stringify(source[key]) !== expected) return false;
          if (hadPrevious) source[key] = previous;
          else delete source[key];
          metrics.rollbacks += 1;
          metrics.lastRollbackAt = Date.now();
          return true;
        }, 'settings');
        throw error;
      }
    });
  }

  function removeProviderDefinition(providerId) {
    const key = String(providerId || '');
    const source = state().providerDefinitions;
    if (!Object.prototype.hasOwnProperty.call(source, key)) return false;
    delete source[key];
    markDirty('settings');
    noteMutation();
    return true;
  }

  function removeProviderDefinitionDurably(providerId) {
    return runSerializedDurableMutation(async () => {
      const source = state().providerDefinitions;
      const key = String(providerId || '');
      if (!Object.prototype.hasOwnProperty.call(source, key)) return false;
      const previous = cloneJson(source[key]);
      removeProviderDefinition(key);
      try {
        await flush();
        metrics.durableWrites += 1;
        return true;
      } catch (error) {
        restoreAfterFailedMutation(() => {
          if (Object.prototype.hasOwnProperty.call(source, key)) return false;
          source[key] = previous;
          metrics.rollbacks += 1;
          metrics.lastRollbackAt = Date.now();
          return true;
        }, 'settings');
        throw error;
      }
    });
  }

  function getStatus() {
    const settingsState = state();
    return {
      pass:METADATA_PROVIDER_SETTINGS_MANAGER_PASS,
      providerCount:Object.keys(settingsState.providers).length,
      definitionCount:Object.keys(settingsState.providerDefinitions).length,
      metrics:{ ...metrics }
    };
  }

  return {
    getProviderSettings,
    setProviderSettings,
    setProviderSettingsDurably,
    getProviderDefinition,
    listProviderDefinitions,
    setProviderDefinition,
    setProviderDefinitionDurably,
    removeProviderDefinition,
    removeProviderDefinitionDurably,
    getStatus,
    pass:METADATA_PROVIDER_SETTINGS_MANAGER_PASS
  };
}

module.exports = {
  METADATA_PROVIDER_SETTINGS_MANAGER_PASS,
  createMetadataProviderSettingsManager
};
