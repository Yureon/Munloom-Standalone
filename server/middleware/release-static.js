'use strict';

const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { buildContentSecurityPolicy } = require('./security');
const { createPrecompressedStaticMiddleware } = require('./precompressed-static');
const { createStaticCacheOptions, setNoStore } = require('./cache-policy');

const RELEASE_STATIC_ROUTER_PASS = 'v732-dynamic-release-static-pass';

function createDynamicReleaseStaticMiddleware(releaseStateService) {
  if (!releaseStateService || typeof releaseStateService.resolvePublicDirForRequest !== 'function') {
    throw new Error('createDynamicReleaseStaticMiddleware requires releaseStateService');
  }
  const cache = new Map();

  function middlewareFor(root) {
    let entry = cache.get(root);
    if (entry) return entry;
    entry = {
      precompressed:createPrecompressedStaticMiddleware(root),
      plain:express.static(root, createStaticCacheOptions())
    };
    cache.set(root, entry);
    try{entry.assetRevision=JSON.parse(fs.readFileSync(path.join(root,'metadata-assets.json'),'utf8')).assetRevision;}catch{}
    // Permit only the exact offline shelf's inline critical CSS in this release.
    try {
      const html=fs.readFileSync(path.join(root,'local-library.html'),'utf8');
      const style=/<style\s+data-local-library-critical>([\s\S]*?)<\/style>/.exec(html)?.[1];
      if(style)entry.localLibraryInlineStyleHashes=[`'sha256-${crypto.createHash('sha256').update(style).digest('base64')}'`];
    } catch {}
    return entry;
  }

  return function dynamicReleaseStatic(req, res, next) {
    const selection = releaseStateService.resolvePublicDirForRequest(req);
    const root = selection && selection.publicDir;
    if (!root) return next();
    res.setHeader('X-TXT-Reader-Asset-Build', selection.build || '');
    const entry = middlewareFor(root);
    if(['/','/index.html','/library.html','/site.html','/mobile.html','/local-library.html','/local-reader.html'].includes(req.path)&&entry.assetRevision){
      res.setHeader('X-TXT-Reader-Asset-Revision',entry.assetRevision);
    }
    if(req.path==='/local-library.html'&&entry.localLibraryInlineStyleHashes?.length){
      res.setHeader('Content-Security-Policy',buildContentSecurityPolicy({inlineStyleHashes:entry.localLibraryInlineStyleHashes}));
    }
    const originalUrl=req.url,revision=/^\/(?:asset-revisions|local-assets)\/([a-f0-9]{12})(\/(?:scripts|styles|fragments)\/[^?]*)(\?.*)?$/.exec(req.url);
    if(revision){
      if(revision[1]!==entry.assetRevision&&Date.now()-(entry.revisionCheckedAt||0)>1000){
        entry.revisionCheckedAt=Date.now();
        // A package may be replaced at the same public path. Refresh only on a
        // mismatch; normal immutable asset requests perform no extra file I/O.
        try{entry.assetRevision=JSON.parse(fs.readFileSync(path.join(root,'metadata-assets.json'),'utf8')).assetRevision;}catch{}
      }
      if(revision[1]!==entry.assetRevision){setNoStore(res);res.setHeader('X-TXT-Reader-Reload-Required','1');return res.status(409).json({ok:false,error:'reload_required'});}
      res.setHeader('Cache-Control','public, max-age=31536000, immutable');res.setHeader('X-Versioned-Static-Asset','v995-content-addressed-permissions');res.setHeader('X-Versioned-Rebuild-Asset','v995-content-addressed-permissions');
      req.url=revision[2]+(revision[3]||'');
    }
    function done(error){
      req.url=originalUrl;
      if(revision){
        res.removeHeader('X-Versioned-Static-Asset');
        res.removeHeader('X-Versioned-Rebuild-Asset');
        setNoStore(res);
      }
      next(error);
    }
    return entry.precompressed(req, res, function onPrecompressedMiss(error) {
      if (error) return done(error);
      return entry.plain(req, res, done);
    });
  };
}

module.exports = {
  RELEASE_STATIC_ROUTER_PASS,
  createDynamicReleaseStaticMiddleware
};
