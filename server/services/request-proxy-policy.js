'use strict';
const net = require('node:net');
const { createTrustedProxyPredicate, normalizeIp } = require('./trusted-proxy-policy');

// One boundary for scheme, client address, Express trust and diagnostics.
function deploymentMode(value = process.env.DEPLOYMENT_MODE) {
  const mode = String(value || '').trim().toLowerCase();
  return ['trusted-proxy', 'cloudflare-tunnel'].includes(mode) ? mode : 'direct';
}
function resolveProxyTrust(mode = deploymentMode(), raw = process.env.TRUST_PROXY, cidrs = process.env.TRUSTED_PROXY_CIDRS) {
  if (deploymentMode(mode) === 'direct' || ['0','false','off','no'].includes(String(raw ?? '').trim().toLowerCase())) return false;
  return createTrustedProxyPredicate(cidrs);
}
function header(req, name) {
  const value = req?.headers?.[name] ?? req?.get?.(name);
  return typeof value === 'string' ? value.trim() : '';
}
function getForwardedProto(req) { return header(req, 'x-forwarded-proto').toLowerCase(); }
function getCloudflareVisitorScheme(req) {
  try {
    const value = JSON.parse(header(req, 'cf-visitor'))?.scheme;
    return typeof value === 'string' && /^(http|https)$/i.test(value) ? value.toLowerCase() : '';
  } catch { return ''; }
}
function singleIp(value) {
  if (typeof value !== 'string' || value.includes(',')) return '';
  const ip = normalizeIp(value);
  return net.isIP(ip) ? ip : '';
}
function trustedPeer(req, options = {}) {
  const mode = deploymentMode(options.deploymentMode);
  const trust = resolveProxyTrust(mode, options.trustProxy, options.trustedProxyCidrs);
  const socketIp = singleIp(req?.socket?.remoteAddress) || 'unknown';
  // Test/embedding injection cannot override a disabled deployment policy.
  const predicate = trust && (options.isTrustedProxySource || trust);
  const trusted = !!(predicate && predicate(socketIp));
  return { mode, socketIp, trusted };
}
function requestProxyContext(req, options = {}) {
  const { mode, socketIp, trusted } = trustedPeer(req, options);
  const forwardedProto = getForwardedProto(req);
  const cloudflareVisitorScheme = getCloudflareVisitorScheme(req);
  const forwardedProtoTrusted = trusted && forwardedProto === 'https';
  const cloudflareVisitorHttpsTrusted = trusted && mode === 'cloudflare-tunnel' && cloudflareVisitorScheme === 'https';
  const secure = req?.socket?.encrypted === true || forwardedProtoTrusted || cloudflareVisitorHttpsTrusted;
  return { mode, socketIp, trusted, forwardedProto, cloudflareVisitorScheme, forwardedProtoTrusted, cloudflareVisitorHttpsTrusted, secure, protocol: secure ? 'https' : 'http' };
}
function clientIp(req, options = {}) {
  const context = trustedPeer(req, options);
  if (!context.trusted) return context.socketIp;
  const configured = String(options.clientIpHeader ?? process.env.CLIENT_IP_HEADER ?? '').trim().toLowerCase();
  const name = context.mode === 'cloudflare-tunnel' ? 'cf-connecting-ip' : configured;
  // XFF is a chain: only Express's CIDR-validated right-to-left result is safe.
  const raw = name && name !== 'x-forwarded-for' ? header(req, name) : '';
  const explicit = net.isIP(raw) && !raw.includes('%') ? singleIp(raw) : '';
  return explicit || singleIp(req?.ip) || context.socketIp;
}
module.exports = { deploymentMode, resolveProxyTrust, requestProxyContext, getForwardedProto, getCloudflareVisitorScheme, clientIp, singleIp };
