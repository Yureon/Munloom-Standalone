'use strict';

const crypto = require('crypto');
const { hasLibraryManagementPermission } = require('../services/subadmin-capability-service');

const NOVELS_VARIANT_ROUTE_HANDLERS_PASS = 'v830-novels-variant-route-handlers-pass';

function createNovelsVariantRouteHandlers(deps = {}) {
  const {
    setNoStore,
    accountService,
    checkApiWriteLimit,
    libraryVariantPreferenceService,
    getAuthorizedLibrary,
    shelfText,
    getVariantPresentation,
    getVariantPresentationAsync:providedGetVariantPresentationAsync,
    serializeShelfNovel,
    serializeVariantCandidateNovel,
    libraryContentFingerprintService,
    libraryService,
    sendRouteError,
    LIBRARY_VARIANT_REPRESENTATIVE_ROUTE_PASS,
    LIBRARY_VARIANT_MANUAL_GROUP_ROUTE_PASS,
    LIBRARY_VARIANT_CANDIDATE_ROUTE_PASS,
    LIBRARY_VARIANT_UNDO_ROUTE_PASS,
    LIBRARY_VARIANT_COMPARE_ROUTE_PASS,
    variantUndoTtlMs,
    variantUndoMax
  } = deps;

  const getVariantPresentationAsync = typeof providedGetVariantPresentationAsync === 'function'
    ? providedGetVariantPresentationAsync
    : async filtered => getVariantPresentation(filtered);

  const undoTokens = new Map();
  const undoTtlMs = Math.max(15000, Math.min(5 * 60 * 1000, Number(variantUndoTtlMs) || 90 * 1000));
  const undoMax = Math.max(4, Math.min(64, Number(variantUndoMax) || 16));

  function variantGroupMemberIds(group) {
    return Array.from(new Set([group && group.id, ...(Array.isArray(group && group.variantMemberIds) ? group.variantMemberIds : [])]
      .map(value => shelfText(value, 200)).filter(Boolean)));
  }

  function requireVariantFullAccess(ctx, res, message = '중복 묶음 편집은 전체 라이브러리 접근 권한이 있는 사용자만 사용할 수 있습니다.') {
    if (!hasLibraryManagementPermission(ctx?.auth?.session,accountService,'variantEdit')) { res.status(403).json({ok:false,error:'subadmin_permission_required',message:'부관리자 권한이 필요합니다.'}); return false; }
    if (ctx?.auth?.access?.mode === 'all' && hasLibraryManagementPermission(ctx?.auth?.session,accountService,'variantEdit')) return true;
    res.status(403).json({ ok:false, error:'library_variant_edit_requires_full_access', message, pass:LIBRARY_VARIANT_MANUAL_GROUP_ROUTE_PASS });
    return false;
  }

  function variantActorId(ctx) {
    return shelfText(ctx?.auth?.session?.userId || '', 200) || '__unknown__';
  }

  function pruneUndoTokens(now = Date.now()) {
    for (const [token, record] of undoTokens) {
      if (!record || Number(record.expiresAt) <= now) undoTokens.delete(token);
    }
    while (undoTokens.size > undoMax) undoTokens.delete(undoTokens.keys().next().value);
  }

  function issueUndoToken(ctx, undoSnapshot, expectedRevision, options = {}) {
    if (!undoSnapshot || !libraryVariantPreferenceService || typeof libraryVariantPreferenceService.restoreUndoState !== 'function') return null;
    const now = Date.now();
    pruneUndoTokens(now);
    const token = crypto.randomBytes(24).toString('base64url');
    const record = {
      actorId:variantActorId(ctx),
      snapshot:undoSnapshot,
      expectedRevision:Number(expectedRevision) || 0,
      focusNovelId:shelfText(options.focusNovelId, 200),
      action:shelfText(options.action, 32),
      createdAt:now,
      expiresAt:now + undoTtlMs
    };
    undoTokens.set(token, record);
    pruneUndoTokens(now);
    return { token, expiresAt:record.expiresAt, pass:LIBRARY_VARIANT_UNDO_ROUTE_PASS };
  }

  return {
    pass:NOVELS_VARIANT_ROUTE_HANDLERS_PASS,
    representative:async (req, res) => {
      setNoStore(res);
      try {
        if (!checkApiWriteLimit(req, 'library-variant-representative', 30, 60 * 1000)) return res.status(429).json({ ok:false, error:'too_many_variant_representative_writes' });
        if (!libraryVariantPreferenceService || typeof libraryVariantPreferenceService.setRepresentative !== 'function' || typeof libraryVariantPreferenceService.clearRepresentative !== 'function') return res.status(503).json({ ok:false, error:'library_variant_preference_unavailable' });
        const ctx = await getAuthorizedLibrary(req, res);
        if (!ctx) return;
        if (!hasLibraryManagementPermission(ctx.auth?.session,accountService,'variantEdit')) return res.status(403).json({ok:false,error:'subadmin_permission_required',message:'부관리자 권한이 필요합니다.'});
        if (!ctx.auth?.access || ctx.auth.access.mode !== 'all') return res.status(403).json({ ok:false, error:'library_variant_representative_requires_full_access', message:'대표작 변경은 전체 라이브러리 접근 권한이 있는 사용자만 사용할 수 있습니다.', pass:LIBRARY_VARIANT_REPRESENTATIVE_ROUTE_PASS });
        const novelId = shelfText(req.params && req.params.novelId || '', 200);
        const presentation = await getVariantPresentationAsync(ctx.filtered);
        const group = presentation.byAlias instanceof Map ? presentation.byAlias.get(novelId) : null;
        if (!group || !group.isVariantGroup || !group.variantPreferenceKey) return res.status(404).json({ ok:false, error:'library_variant_group_not_found', pass:LIBRARY_VARIANT_REPRESENTATIVE_ROUTE_PASS });
        const representativeId = shelfText(req.body && req.body.representativeId || '', 200);
        const allowedIds = Array.from(new Set([group.id, ...(Array.isArray(group.variantMemberIds) ? group.variantMemberIds : [])].map(value => String(value || '')).filter(Boolean)));
        if (representativeId && !allowedIds.includes(representativeId)) return res.status(400).json({ ok:false, error:'library_variant_representative_invalid', message:'선택한 파일은 현재 중복 묶음의 구성원이 아닙니다.', pass:LIBRARY_VARIANT_REPRESENTATIVE_ROUTE_PASS });
        if (representativeId) await libraryVariantPreferenceService.setRepresentative(group.variantPreferenceKey, representativeId);
        else await libraryVariantPreferenceService.clearRepresentative(group.variantPreferenceKey);
        const refreshed = await getVariantPresentationAsync(ctx.filtered);
        const updated = refreshed.byAlias instanceof Map ? refreshed.byAlias.get(novelId) : null;
        return res.json({ ok:true, pass:LIBRARY_VARIANT_REPRESENTATIVE_ROUTE_PASS, mode:representativeId ? 'manual' : 'auto', representativeId:String(updated && updated.id || representativeId || ''), item:updated ? serializeShelfNovel(updated) : null });
      } catch (err) { sendRouteError(res, err); }
    },
    candidates:async (req, res) => {
      setNoStore(res);
      try {
        const ctx = await getAuthorizedLibrary(req, res);
        if (!ctx) return;
        if (ctx.auth?.access?.mode !== 'all') return res.status(403).json({ok:false,error:'library_variant_full_access_required'});
        const novelId = shelfText(req.params && req.params.novelId || '', 200);
        const presentation = await getVariantPresentationAsync(ctx.filtered);
        const current = presentation.byAlias instanceof Map ? presentation.byAlias.get(novelId) : null;
        if (!current) return res.status(404).json({ ok:false, error:'Novel not found' });
        // Opening a representative/separation dialog needs the current members,
        // not discovery, candidate ranking or fingerprint admission. Same ACL.
        if(req.query?.membersOnly==='1')return res.json({ok:true,pass:LIBRARY_VARIANT_CANDIDATE_ROUTE_PASS,novel:serializeVariantCandidateNovel(current),comparePass:LIBRARY_VARIANT_COMPARE_ROUTE_PASS,suggestions:[]});
        const aliases = new Set(variantGroupMemberIds(current));
        const suggestions = new Map();
        for (const review of Array.isArray(presentation.reviewGroups) ? presentation.reviewGroups : []) {
          for (const pair of Array.isArray(review && review.pairs) ? review.pairs : []) {
            const leftId = shelfText(pair && pair.leftId, 200);
            const rightId = shelfText(pair && pair.rightId, 200);
            const touches = aliases.has(leftId) ? rightId : aliases.has(rightId) ? leftId : '';
            if (!touches || aliases.has(touches)) continue;
            const candidate = presentation.byAlias instanceof Map ? presentation.byAlias.get(touches) : null;
            if (!candidate || variantGroupMemberIds(candidate).some(id => aliases.has(id))) continue;
            const serialized = serializeVariantCandidateNovel(candidate);
            const existing = suggestions.get(serialized.id);
            const score = Number(pair && pair.score) || 0;
            if (existing && Number(existing.similarity && existing.similarity.score) >= score) continue;
            suggestions.set(serialized.id, { novel:serialized, similarity:{ score, confidence:shelfText(pair && pair.confidence, 24), contentReview:!!(pair && pair.contentReview), breakdown:pair && pair.breakdown || null } });
          }
        }
        const ranked=[...suggestions.values()].sort((a,b)=>Number(b.similarity?.score||0)-Number(a.similarity?.score||0)).slice(0,40);
        if(libraryContentFingerprintService?.requestCandidates){
          const ids=new Set([...aliases,...ranked.map(item=>item.novel.id)]);
          const find=typeof libraryService?.getNovelByIdCached==='function'?id=>libraryService.getNovelByIdCached(id):(()=>{const byId=new Map((ctx.filtered||[]).map(item=>[String(item.id),item]));return id=>byId.get(id);})();
          libraryContentFingerprintService.requestCandidates([...ids].slice(0,168).map(find).filter(Boolean),{priority:'interactive'});
        }
        return res.json({ ok:true, pass:LIBRARY_VARIANT_CANDIDATE_ROUTE_PASS, novel:serializeVariantCandidateNovel(current), comparePass:LIBRARY_VARIANT_COMPARE_ROUTE_PASS, suggestions:ranked });
      } catch (err) { sendRouteError(res, err); }
    },
    merge:async (req, res) => {
      setNoStore(res);
      try {
        if (!checkApiWriteLimit(req, 'library-variant-merge', 30, 60 * 1000)) return res.status(429).json({ ok:false, error:'too_many_variant_merge_writes' });
        if (!libraryVariantPreferenceService || typeof libraryVariantPreferenceService.setManualGroup !== 'function' || typeof libraryVariantPreferenceService.captureUndoState !== 'function') return res.status(503).json({ ok:false, error:'library_variant_preference_unavailable' });
        const ctx = await getAuthorizedLibrary(req, res);
        if (!ctx || !requireVariantFullAccess(ctx, res)) return;
        const novelId = shelfText(req.params && req.params.novelId || '', 200);
        const otherNovelId = shelfText(req.body && req.body.otherNovelId || '', 200);
        if (!otherNovelId || otherNovelId === novelId) return res.status(400).json({ ok:false, error:'library_variant_merge_invalid_target', message:'서로 다른 두 작품을 선택해 주세요.' });
        const presentation = await getVariantPresentationAsync(ctx.filtered);
        const left = presentation.byAlias instanceof Map ? presentation.byAlias.get(novelId) : null;
        const right = presentation.byAlias instanceof Map ? presentation.byAlias.get(otherNovelId) : null;
        if (!left || !right) return res.status(404).json({ ok:false, error:'library_variant_merge_target_not_found' });
        const leftIds = variantGroupMemberIds(left);
        const rightIds = variantGroupMemberIds(right);
        if (rightIds.some(id => leftIds.includes(id))) return res.status(409).json({ ok:false, error:'library_variant_already_grouped', message:'이미 같은 묶음에 포함된 작품입니다.' });
        const undoSnapshot = libraryVariantPreferenceService.captureUndoState([...leftIds, ...rightIds]);
        await libraryVariantPreferenceService.setManualGroup([...leftIds, ...rightIds]);
        const undo = issueUndoToken(ctx, undoSnapshot, libraryVariantPreferenceService.getRevision?.(), { action:'merge', focusNovelId:novelId });
        const refreshed = await getVariantPresentationAsync(ctx.filtered);
        const updated = refreshed.byAlias instanceof Map ? refreshed.byAlias.get(novelId) : null;
        return res.json({ ok:true, pass:LIBRARY_VARIANT_MANUAL_GROUP_ROUTE_PASS, mode:'manual', item:updated ? serializeShelfNovel(updated) : null, undo });
      } catch (err) { sendRouteError(res, err); }
    },
    separate:async (req, res) => {
      setNoStore(res);
      try {
        if (!checkApiWriteLimit(req, 'library-variant-separate', 30, 60 * 1000)) return res.status(429).json({ ok:false, error:'too_many_variant_separate_writes' });
        if (!libraryVariantPreferenceService || typeof libraryVariantPreferenceService.excludeGroups !== 'function' || typeof libraryVariantPreferenceService.captureUndoState !== 'function') return res.status(503).json({ ok:false, error:'library_variant_preference_unavailable' });
        const ctx = await getAuthorizedLibrary(req, res);
        if (!ctx || !requireVariantFullAccess(ctx, res)) return;
        const novelId = shelfText(req.params && req.params.novelId || '', 200);
        const memberId = shelfText(req.body && req.body.memberId || '', 200);
        const presentation = await getVariantPresentationAsync(ctx.filtered);
        const group = presentation.byAlias instanceof Map ? presentation.byAlias.get(novelId) : null;
        if (!group || !group.isVariantGroup) return res.status(404).json({ ok:false, error:'library_variant_group_not_found' });
        const ids = variantGroupMemberIds(group);
        if (!memberId || !ids.includes(memberId)) return res.status(400).json({ ok:false, error:'library_variant_separate_invalid_member', message:'현재 묶음의 작품을 선택해 주세요.' });
        const remaining = ids.filter(id => id !== memberId);
        if (!remaining.length) return res.status(400).json({ ok:false, error:'library_variant_separate_last_member' });
        const undoSnapshot = libraryVariantPreferenceService.captureUndoState(ids);
        await libraryVariantPreferenceService.excludeGroups([memberId], remaining);
        const undo = issueUndoToken(ctx, undoSnapshot, libraryVariantPreferenceService.getRevision?.(), { action:'separate', focusNovelId:memberId });
        const refreshed = await getVariantPresentationAsync(ctx.filtered);
        const updated = refreshed.byAlias instanceof Map ? refreshed.byAlias.get(memberId) : null;
        return res.json({ ok:true, pass:LIBRARY_VARIANT_MANUAL_GROUP_ROUTE_PASS, mode:'separated', item:updated ? serializeShelfNovel(updated) : null, undo });
      } catch (err) { sendRouteError(res, err); }
    },
    exclude:async (req, res) => {
      setNoStore(res);
      try {
        if (!checkApiWriteLimit(req, 'library-variant-exclude', 40, 60 * 1000)) return res.status(429).json({ ok:false, error:'too_many_variant_exclude_writes' });
        if (!libraryVariantPreferenceService || typeof libraryVariantPreferenceService.excludeGroups !== 'function' || typeof libraryVariantPreferenceService.captureUndoState !== 'function') return res.status(503).json({ ok:false, error:'library_variant_preference_unavailable' });
        const ctx = await getAuthorizedLibrary(req, res);
        if (!ctx || !requireVariantFullAccess(ctx, res)) return;
        const novelId = shelfText(req.params && req.params.novelId || '', 200);
        const otherNovelId = shelfText(req.body && req.body.otherNovelId || '', 200);
        if (!otherNovelId || otherNovelId === novelId) return res.status(400).json({ ok:false, error:'library_variant_exclude_invalid_target' });
        const presentation = await getVariantPresentationAsync(ctx.filtered);
        const left = presentation.byAlias instanceof Map ? presentation.byAlias.get(novelId) : null;
        const right = presentation.byAlias instanceof Map ? presentation.byAlias.get(otherNovelId) : null;
        if (!left || !right) return res.status(404).json({ ok:false, error:'library_variant_exclude_target_not_found' });
        const leftIds = variantGroupMemberIds(left);
        const rightIds = variantGroupMemberIds(right);
        if (rightIds.some(id => leftIds.includes(id))) return res.status(409).json({ ok:false, error:'library_variant_exclude_same_group', message:'같은 묶음의 구성원은 묶음에서 분리 기능을 사용해 주세요.' });
        const undoSnapshot = libraryVariantPreferenceService.captureUndoState([...leftIds, ...rightIds]);
        await libraryVariantPreferenceService.excludeGroups(leftIds, rightIds);
        const undo = issueUndoToken(ctx, undoSnapshot, libraryVariantPreferenceService.getRevision?.(), { action:'exclude', focusNovelId:novelId });
        return res.json({ ok:true, pass:LIBRARY_VARIANT_MANUAL_GROUP_ROUTE_PASS, mode:'excluded', undo });
      } catch (err) { sendRouteError(res, err); }
    },
    undo:async (req, res) => {
      setNoStore(res);
      try {
        if (!checkApiWriteLimit(req, 'library-variant-undo', 40, 60 * 1000)) return res.status(429).json({ ok:false, error:'too_many_variant_undo_writes' });
        if (!libraryVariantPreferenceService || typeof libraryVariantPreferenceService.restoreUndoState !== 'function') return res.status(503).json({ ok:false, error:'library_variant_preference_unavailable' });
        const ctx = await getAuthorizedLibrary(req, res);
        if (!ctx || !requireVariantFullAccess(ctx, res)) return;
        pruneUndoTokens();
        const token = shelfText(req.body && req.body.token || '', 120);
        const record = token ? undoTokens.get(token) : null;
        if (!record) return res.status(410).json({ ok:false, error:'library_variant_undo_expired', message:'실행 취소 시간이 지났거나 이미 사용한 작업입니다.', pass:LIBRARY_VARIANT_UNDO_ROUTE_PASS });
        if (record.actorId !== variantActorId(ctx)) return res.status(403).json({ ok:false, error:'library_variant_undo_owner_mismatch', message:'이 작업을 실행한 사용자만 되돌릴 수 있습니다.', pass:LIBRARY_VARIANT_UNDO_ROUTE_PASS });
        try { await libraryVariantPreferenceService.restoreUndoState(record.snapshot, record.expectedRevision); }
        catch (error) {
          undoTokens.delete(token);
          if (error && error.code === 'LIBRARY_VARIANT_UNDO_CONFLICT') return res.status(409).json({ ok:false, error:'library_variant_undo_conflict', message:error.message, pass:LIBRARY_VARIANT_UNDO_ROUTE_PASS });
          throw error;
        }
        undoTokens.delete(token);
        const novelId = shelfText(req.params && req.params.novelId || record.focusNovelId || '', 200);
        const refreshed = await getVariantPresentationAsync(ctx.filtered);
        const updated = refreshed.byAlias instanceof Map ? refreshed.byAlias.get(novelId) : null;
        return res.json({ ok:true, pass:LIBRARY_VARIANT_UNDO_ROUTE_PASS, mode:'undone', action:record.action, item:updated ? serializeShelfNovel(updated) : null });
      } catch (err) { sendRouteError(res, err); }
    }
  };
}

module.exports = { NOVELS_VARIANT_ROUTE_HANDLERS_PASS, createNovelsVariantRouteHandlers };
