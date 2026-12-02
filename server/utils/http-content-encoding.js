'use strict';

// Honour explicit exclusions before wildcards, and prefer the client's quality
// order. Equal qualities use Brotli first; compression runs at bounded levels.
function acceptedContentEncodings(header) {
  const qualities = new Map();
  for (const part of String(header || '').toLowerCase().split(',')) {
    const [token, ...params] = part.trim().split(';');
    if (!token || qualities.has(token)) continue;
    let quality = 1;
    for (const param of params) {
      const match = param.trim().match(/^q\s*=\s*(0(?:\.\d+)?|1(?:\.0+)?)$/);
      if (match) quality = Number(match[1]);
      else if (/^q\s*=/.test(param.trim())) quality = 0;
    }
    qualities.set(token, quality);
  }
  const quality = token => qualities.get(token) ?? qualities.get('*') ?? 0;
  return ['br', 'gzip'].filter(token => quality(token) > 0)
    .sort((a, b) => quality(b) - quality(a));
}

module.exports = { acceptedContentEncodings };
