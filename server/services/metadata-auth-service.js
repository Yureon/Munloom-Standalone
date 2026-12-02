const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const METADATA_AUTH_ENCRYPTION_PASS = 'v576-metadata-auth-encryption-pass';

function atomicWrite(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive:true });
  const temp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(value, null, 2), { encoding:'utf8', mode:0o600 });
  fs.renameSync(temp, filePath);
  try { fs.chmodSync(filePath, 0o600); } catch {}
}

function validateCookieHeader(value) {
  const text = String(value || '').trim();
  if (!text || text.length > 16384 || /[\r\n\0]/.test(text)) throw Object.assign(new Error('Cookie header must be 1~16384 characters without control lines.'), { code:'METADATA_COOKIE_INVALID' });
  if (!text.includes('=')) throw Object.assign(new Error('Cookie header must contain name=value pairs.'), { code:'METADATA_COOKIE_INVALID' });
  return text;
}

function createMetadataAuthService(options = {}) {
  const storePath = options.storePath;
  const secret = String(options.secret || '');
  const key = secret.length >= 16 ? crypto.createHash('sha256').update(secret).digest() : null;
  let state = { schemaVersion:1, sessions:{} };

  function load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'));
      if (parsed && parsed.schemaVersion === 1 && parsed.sessions && typeof parsed.sessions === 'object') state = parsed;
    } catch {}
    return state;
  }

  function persist() { atomicWrite(storePath, state); }

  function encrypt(plain) {
    if (!key) throw Object.assign(new Error('METADATA_AUTH_SECRET must be at least 16 characters.'), { code:'METADATA_AUTH_SECRET_REQUIRED' });
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return { iv:iv.toString('base64'), tag:cipher.getAuthTag().toString('base64'), data:encrypted.toString('base64') };
  }

  function decrypt(payload) {
    if (!key || !payload) return '';
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(payload.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(payload.tag, 'base64'));
      return Buffer.concat([decipher.update(Buffer.from(payload.data, 'base64')), decipher.final()]).toString('utf8');
    } catch { return ''; }
  }

  function save(providerId, input = {}) {
    const cookie = validateCookieHeader(input.cookieHeader);
    let expiresAt = null;
    if (input.expiresAt) {
      const expiresAtMs = Date.parse(String(input.expiresAt));
      if (!Number.isFinite(expiresAtMs)) throw Object.assign(new Error('Cookie expiration must be a valid date.'), { code:'METADATA_COOKIE_INVALID' });
      expiresAt = new Date(expiresAtMs).toISOString();
    }
    const now = new Date().toISOString();
    state.sessions[String(providerId)] = {
      providerId:String(providerId),
      encrypted:encrypt(cookie),
      label:String(input.label || '').trim().slice(0, 120),
      enabled:input.enabled !== false,
      expiresAt,
      updatedAt:now
    };
    persist();
    return describe(providerId);
  }

  function remove(providerId) {
    delete state.sessions[String(providerId)];
    persist();
  }

  function getCookie(providerId) {
    const item = state.sessions[String(providerId)];
    if (!item || item.enabled === false) return '';
    if (item.expiresAt && Date.parse(item.expiresAt) <= Date.now()) return '';
    return decrypt(item.encrypted);
  }

  function describe(providerId) {
    const item = state.sessions[String(providerId)];
    if (!item) return { configured:false, enabled:false, secretReady:!!key, pass:METADATA_AUTH_ENCRYPTION_PASS };
    const cookie = decrypt(item.encrypted);
    return {
      configured:!!cookie,
      enabled:item.enabled !== false,
      label:item.label || '',
      expiresAt:item.expiresAt || null,
      updatedAt:item.updatedAt || null,
      cookieCount:cookie ? cookie.split(';').filter(Boolean).length : 0,
      secretReady:!!key,
      pass:METADATA_AUTH_ENCRYPTION_PASS
    };
  }

  load();
  return { load, save, remove, getCookie, describe, secretReady:() => !!key, pass:METADATA_AUTH_ENCRYPTION_PASS };
}

module.exports = { METADATA_AUTH_ENCRYPTION_PASS, createMetadataAuthService, validateCookieHeader };
