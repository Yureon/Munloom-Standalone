'use strict';

const NOVELS_CATALOG_ROUTE_HANDLERS_PASS = 'v830-novels-catalog-route-handlers-pass';

function createNovelsCatalogRouteHandlers(deps = {}) {
  const {
    setNoStore,
    getAuthorizedLibrary,
    LEGACY_NOVELS_PAGE_MAX,
    LEGACY_NOVELS_MAX_UNPAGED,
    LEGACY_NOVELS_PAGINATION_PASS,
    enrichNovel,
    serializeNovelMeta,
    sha256,
    LIBRARY_CATALOG_PERFORMANCE_PASS,
    buildAuthCacheScope,
    accountService,
    buildNovelsEtag,
    sendConditionalJson,
    NOVELS_CONDITIONAL_CACHE_PASS,
    NOVELS_API_PAYLOAD_BUDGET_PASS,
    NOVELS_API_RESPONSE_CACHE_BUDGET_PASS,
    getSerializedNovelsBody,
    sendRouteError
  } = deps;

  return {
    pass:NOVELS_CATALOG_ROUTE_HANDLERS_PASS,
    list:async (req, res) => {
      setNoStore(res);
      try {
        const ctx = await getAuthorizedLibrary(req, res);
        if (!ctx) return;
        const librarySignature = res.getHeader('X-Library-Signature');
        const libraryBuildCount = res.getHeader('X-Library-Build-Count');
        const hasPaging = req.query && (req.query.offset != null || req.query.limit != null);
        if (hasPaging) {
          const total = Array.isArray(ctx.filtered) ? ctx.filtered.length : 0;
          const offset = Math.max(0, Math.min(total, Math.floor(Number(req.query.offset) || 0)));
          const limit = Math.max(1, Math.min(LEGACY_NOVELS_PAGE_MAX, Math.floor(Number(req.query.limit) || LEGACY_NOVELS_PAGE_MAX)));
          const startedAt = process.hrtime.bigint();
          const items = ctx.filtered.slice(offset, offset + limit).map(enrichNovel).map(serializeNovelMeta);
          const serializeMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
          const body = {
            ok:true,
            pass:LEGACY_NOVELS_PAGINATION_PASS,
            items,
            total,
            offset,
            limit,
            nextOffset:offset + items.length < total ? offset + items.length : null
          };
          const json = JSON.stringify(body);
          const bodyHash = sha256(json);
          const payloadBytes = Buffer.byteLength(json);
          res.setHeader('X-Novels-Api-Performance', LIBRARY_CATALOG_PERFORMANCE_PASS);
          res.setHeader('X-Novels-Legacy-Pagination', LEGACY_NOVELS_PAGINATION_PASS);
          res.setHeader('X-Novels-Api-Serialized-Bytes', String(payloadBytes));
          res.setHeader('X-Novels-Api-Serialized-Ms', String(Math.round(serializeMs * 1000) / 1000));
          const scope = buildAuthCacheScope(ctx.auth, accountService);
          const etag = buildNovelsEtag(body, ctx.auth, accountService, librarySignature, { scope, bodyHash });
          return sendConditionalJson(req, res, body, etag, 'X-Novels-Conditional-Cache', NOVELS_CONDITIONAL_CACHE_PASS);
        }
        if (Array.isArray(ctx.filtered) && ctx.filtered.length > LEGACY_NOVELS_MAX_UNPAGED) {
          res.setHeader('X-Novels-Legacy-Pagination', LEGACY_NOVELS_PAGINATION_PASS);
          return res.status(413).json({
            ok:false,
            error:'legacy_novels_unpaged_too_large',
            message:'대형 라이브러리에서는 /api/novels 전체 응답을 사용할 수 없습니다. /api/novels/shelf 또는 offset/limit 페이지 요청을 사용해 주세요.',
            total:ctx.filtered.length,
            maxUnpaged:LEGACY_NOVELS_MAX_UNPAGED,
            pageMax:LEGACY_NOVELS_PAGE_MAX,
            pass:LEGACY_NOVELS_PAGINATION_PASS
          });
        }
        const serialized = getSerializedNovelsBody(ctx.filtered, ctx.auth, librarySignature, libraryBuildCount);
        res.setHeader('X-Novels-Api-Performance', LIBRARY_CATALOG_PERFORMANCE_PASS);
        res.setHeader('X-Novels-Api-Payload-Budget', NOVELS_API_PAYLOAD_BUDGET_PASS);
        res.setHeader('X-Novels-Api-Response-Cache-Budget', NOVELS_API_RESPONSE_CACHE_BUDGET_PASS);
        res.setHeader('X-Novels-Api-Serialized-Bytes', String(serialized.payloadBytes || 0));
        res.setHeader('X-Novels-Api-Serialized-Ms', String(Math.round((serialized.serializeMs || 0) * 1000) / 1000));
        res.setHeader('X-Novels-Api-Response-Cache', serialized.cacheHit ? 'hit' : 'miss');
        res.setHeader('X-Novels-Api-Response-Cache-Bytes', String(serialized.responseCacheBytes || 0));
        if (serialized.cacheSkipped) res.setHeader('X-Novels-Api-Response-Cache-Skip', String(serialized.cacheSkipReason || 'skipped'));
        const etag = buildNovelsEtag(serialized.body, ctx.auth, accountService, librarySignature, { scope:serialized.scope, bodyHash:serialized.bodyHash });
        return sendConditionalJson(req, res, serialized.body, etag, 'X-Novels-Conditional-Cache', NOVELS_CONDITIONAL_CACHE_PASS);
      } catch (err) {
        sendRouteError(res, err);
      }
    }
  };
}

module.exports = { NOVELS_CATALOG_ROUTE_HANDLERS_PASS, createNovelsCatalogRouteHandlers };
