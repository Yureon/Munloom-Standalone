import { isNovelFavoriteForState } from './library-model.mjs';
import { activateModalFocus } from './ui/modal-focus-manager.mjs';

function defaultFormatFolderPath(folderKey) {
  return String(folderKey || '').split('>').map(x => x.trim()).filter(Boolean).join(' > ');
}

export const LIBRARY_ACTION_PERMISSION_UI_PASS = 'v716-library-item-mutation-policy-ui-pass';
export const LIBRARY_LIST_ACTION_DIALOG_PASS = 'v747-list-action-sheet-dialog-pass';
export const LIBRARY_ACTION_FOCUS_CONTRACT_PASS = 'v734-library-action-focus-contract-pass';

function normalizePermissionPath(value) {
  return String(value || '').replace(/\\/g, '/').replace(/\s*>\s*/g, '/').split('/').map(x => x.trim()).filter(Boolean).join('/');
}

function parentPermissionPath(value) {
  const normalized = normalizePermissionPath(value);
  if (!normalized) return '';
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length <= 1) return '';
  parts.pop();
  return parts.join('/');
}

function targetPermissionPath(target) {
  if (!target) return '';
  if (target.type === 'folder') return normalizePermissionPath(target.folderKey || target.subtitle || '');
  if (target.type === 'episode') return normalizePermissionPath(target.episode?.mutationPermissionPath || parentPermissionPath(target.episode?.path || ''));
  if (target.type === 'novel') {
    const novel = target.novel || {};
    if (novel.mutationPermissionPath) return normalizePermissionPath(novel.mutationPermissionPath);
    if (novel.isMultiFile) {
      const episodePath = Array.isArray(novel.episodes) ? novel.episodes.find(item => item && item.path)?.path : '';
      if (episodePath) return parentPermissionPath(episodePath);
      return normalizePermissionPath([novel.categoryPath, novel.title].filter(Boolean).join('/'));
    }
    if (novel.singlePath) return parentPermissionPath(novel.singlePath);
    return normalizePermissionPath(novel.categoryPath || '');
  }
  return '';
}

function folderPermissionAllowed(folders, targetPath) {
  const target = normalizePermissionPath(targetPath);
  if (!target) return false;
  return (Array.isArray(folders) ? folders : []).some(value => {
    const allowed = normalizePermissionPath(value);
    return !!allowed && (target === allowed || target.startsWith(allowed + '/'));
  });
}

export function isUserLibraryPathAllowed(app, targetPath) {
  const snapshot = app?.state?.userAccessSnapshot;
  if (!snapshot || !snapshot.userId) return true;
  const access = snapshot.libraryAccess || { mode:'none', folders:[] };
  const target = normalizePermissionPath(targetPath);
  if (!target) return access.mode === 'all';
  if (access.mode === 'all') return true;
  if (access.mode !== 'folders') return false;
  return folderPermissionAllowed(access.folders, target);
}

export function hasLibraryManagementPermissionSnapshot(snapshot) {
  return !!(snapshot?.userId && (snapshot.subAdminAllowed === true || snapshot.appPermissions?.subAdmin === true));
}

export function canUseLibraryAction(app, actionTarget, action) {
  const features=app?.state?.userAccessSnapshot?.featurePermissions;
  const feature=action==='hide'?'personalTrash':['rename','move','delete'].includes(action)?(actionTarget?.type==='folder'?'folder':'file')+action[0].toUpperCase()+action.slice(1):['representative','variant-merge','variant-separate'].includes(action)?'variantEdit':null;
  if(feature&&features?.[feature]===false)return false;
  if(app?.isLocalLibrary&&['rename','move','delete'].includes(action))return ['folder','novel'].includes(actionTarget?.type);
  if (action === 'open') return true;
  if (action === 'hide') {if(app?.isLocalLibrary)return false;const access=app?.state?.userAccessSnapshot?.libraryAccess;return ['novel','folder'].includes(actionTarget?.type) && !!access && (access.mode==='all'||access.mode==='folders'&&access.folders?.length>0);}
  if (action === 'favorite' || action === 'tags') return actionTarget?.type === 'novel';
  if (action === 'multi-select') return actionTarget?.type === 'novel' && app?.state?.libraryViewMode === 'shelf';
  if (action === 'metadata') {
    if (actionTarget?.type !== 'novel') return false;
    const snapshot = app?.state?.userAccessSnapshot;
    if (!snapshot || !snapshot.userId) return false;
    return snapshot.metadataAccessAllowed === true || snapshot.appPermissions?.metadataAccess === true;
  }
  if (action === 'representative') {
    if (actionTarget?.type !== 'novel' || app?.state?.libraryViewMode !== 'shelf') return false;
    const novel = actionTarget.novel || {};
    if (!novel.isVariantGroup || Math.max(0, Number(novel.hiddenVariantCount) || 0) < 1 || !(novel.variantMembersDeferred===true ? Number(novel.variantCount)>=2 : Array.isArray(novel.variants) && novel.variants.length>=2)) return false;
    const snapshot = app?.state?.userAccessSnapshot;
    return !!(hasLibraryManagementPermissionSnapshot(snapshot) && snapshot.libraryAccess?.mode === 'all');
  }
  if (['variant-merge','variant-candidates','variant-separate'].includes(action)) {
    if (actionTarget?.type !== 'novel' || app?.state?.libraryViewMode !== 'shelf') return false;
    const snapshot = app?.state?.userAccessSnapshot;
    if (!(snapshot?.userId && snapshot.libraryAccess?.mode === 'all')) return false;
    if (action !== 'variant-candidates' && !hasLibraryManagementPermissionSnapshot(snapshot)) return false;
    if (action === 'variant-separate') return !!(actionTarget.novel?.isVariantGroup && Number(actionTarget.novel?.variantCount || 0) >= 2);
    if (action === 'variant-candidates') {
      return !!(actionTarget.novel?.isVariantGroup || Number(actionTarget.novel?.variantReviewCandidateCount || 0) > 0);
    }
    return true;
  }
  if (actionTarget?.type === 'novel' && actionTarget?.novel?.isVirtualEpisodeGroup) return false;
  const snapshot = app?.state?.userAccessSnapshot;
  if (!hasLibraryManagementPermissionSnapshot(snapshot)) return false;
  if (!['folder','novel','episode'].includes(actionTarget?.type)) return false;
  const targetPath = targetPermissionPath(actionTarget);
  if (action === 'move') return isUserLibraryPathAllowed(app, targetPath) && folderPermissionAllowed(snapshot.folderMutationAccess?.moveFolders, targetPath);
  if (action === 'delete') return isUserLibraryPathAllowed(app, targetPath) && folderPermissionAllowed(snapshot.folderMutationAccess?.deleteFolders, targetPath);
  if (action === 'rename') return isUserLibraryPathAllowed(app, targetPath) && folderPermissionAllowed(snapshot.folderMutationAccess?.moveFolders, targetPath);
  return false;
}

function getVariantSidePlacement(sheet) {
  if (typeof window === 'undefined' || !sheet || window.matchMedia?.('(min-width: 701px)')?.matches !== true) return null;
  const rect = sheet.getBoundingClientRect?.();
  if (!rect) return null;
  const gap = 12;
  const edge = 16;
  const minWidth = 240;
  const maxWidth = 320;
  const rightAvailable = Math.floor(window.innerWidth - rect.right - gap - edge);
  const leftAvailable = Math.floor(rect.left - gap - edge);
  const side = rightAvailable >= minWidth ? 'right' : (leftAvailable >= minWidth ? 'left' : '');
  if (!side) return null;
  const available = side === 'right' ? rightAvailable : leftAvailable;
  return { side, gap, width:Math.max(minWidth, Math.min(maxWidth, available)) };
}

function positionVariantSubmenu(app) {
  const submenu = app?.els?.listActionVariantSubmenu;
  const sheet = app?.els?.listActionSheet;
  if (!submenu || !sheet || submenu.hidden) return false;
  const placement = getVariantSidePlacement(sheet);
  const sideBySide = !!placement;
  submenu.classList.toggle('is-side-panel', sideBySide);
  submenu.classList.toggle('is-in-sheet', !sideBySide);
  submenu.classList.toggle('is-side-left', placement?.side === 'left');
  submenu.classList.toggle('is-side-right', placement?.side === 'right');
  sheet.classList.toggle('has-variant-side-panel', sideBySide);
  const actions = sheet.querySelector?.('.las-actions');
  if (actions) actions.hidden = !sideBySide;
  submenu.style.removeProperty('left');
  submenu.style.removeProperty('right');
  submenu.style.removeProperty('top');
  submenu.style.removeProperty('width');
  if (placement) {
    submenu.style.width = `${placement.width}px`;
    submenu.style.top = '0px';
    if (placement.side === 'right') submenu.style.left = `calc(100% + ${placement.gap}px)`;
    else submenu.style.right = `calc(100% + ${placement.gap}px)`;
  }
  return sideBySide;
}

function setVariantSubmenuOpen(app, open, { focus = true } = {}) {
  const submenu = app?.els?.listActionVariantSubmenu;
  const trigger = app?.els?.listActionVariants;
  if (!submenu || !trigger) return false;
  const shouldOpen = !!open && !trigger.hidden;
  trigger.setAttribute('aria-expanded', shouldOpen ? 'true' : 'false');
  submenu.setAttribute('aria-hidden', shouldOpen ? 'false' : 'true');
  const sheet = app?.els?.listActionSheet;
  const actions = sheet?.querySelector?.('.las-actions');
  if (shouldOpen) {
    submenu.hidden = false;
    submenu.classList.remove('open');
    positionVariantSubmenu(app);
    // Commit the closed side-panel geometry before adding .open so the panel
    // visibly emerges from the action-sheet edge instead of appearing in-place.
    void submenu.getBoundingClientRect?.();
    requestAnimationFrame(() => {
      submenu.classList.add('open');
      if (focus) Array.from(submenu.querySelectorAll?.('.las-btn:not([hidden]):not([data-control-hidden="true"])') || [])[0]?.focus?.({ preventScroll:true });
    });
  } else {
    submenu.classList.remove('open', 'is-in-sheet', 'is-side-panel', 'is-side-left', 'is-side-right');
    submenu.hidden = true;
    sheet?.classList?.remove('has-variant-side-panel');
    submenu.style.removeProperty('left');
    submenu.style.removeProperty('right');
    submenu.style.removeProperty('top');
    submenu.style.removeProperty('width');
    if (actions) actions.hidden = false;
  }
  return shouldOpen;
}

export function installListActionSheet(app, on, { runAction } = {}) {
  const invoke = action => {
    if (typeof runAction === 'function') return runAction(action);
    return null;
  };
  on(app?.els?.listActionOverlay, 'click', ev => {
    if (ev.target === app?.els?.listActionOverlay) closeListActionSheet(app);
  });
  on(app?.els?.listActionCancel, 'click', () => closeListActionSheet(app));
  on(app?.els?.listActionOpen, 'click', () => invoke('open'));
  on(app?.els?.listActionDownload,'click',()=>invoke('download'));
  on(app?.els?.listActionFavorite, 'click', () => invoke('favorite'));
  on(app?.els?.listActionTags, 'click', () => invoke('tags'));
  on(app?.els?.listActionMultiSelect, 'click', () => invoke('multi-select'));
  on(app?.els?.listActionMetadata, 'click', () => invoke('metadata'));
  on(app?.els?.listActionVariants, 'click', () => {
    const isOpen = app?.els?.listActionVariantSubmenu?.classList?.contains('open');
    setVariantSubmenuOpen(app, !isOpen);
  });
  on(app?.els?.listActionVariantBack, 'click', () => {
    setVariantSubmenuOpen(app, false, { focus:false });
    app?.els?.listActionVariants?.focus?.({ preventScroll:true });
  });
  on(app?.els?.listActionVariantMerge, 'click', () => invoke('variant-merge'));
  on(app?.els?.listActionVariantCandidates, 'click', () => invoke('variant-candidates'));
  on(app?.els?.listActionVariantSeparate, 'click', () => invoke('variant-separate'));
  on(app?.els?.listActionRepresentative, 'click', () => invoke('representative'));
  on(app?.els?.listActionRename, 'click', () => invoke('rename'));
  on(app?.els?.listActionMove, 'click', () => invoke('move'));
  on(app?.els?.listActionHide, 'click', () => invoke('hide'));
  on(app?.els?.listActionDelete, 'click', () => invoke('delete'));
  on(window, 'resize', () => {
    if (app?.els?.listActionVariantSubmenu?.classList?.contains('open')) positionVariantSubmenu(app);
  });
  on(document, 'keydown', ev => {
    if (ev.key !== 'Escape' || !app?.els?.listActionOverlay?.classList.contains('open')) return;
    if (app?.els?.listActionVariantSubmenu?.classList?.contains('open')) {
      ev.preventDefault();
      setVariantSubmenuOpen(app, false, { focus:false });
      app?.els?.listActionVariants?.focus?.({ preventScroll:true });
      return;
    }
    closeListActionSheet(app);
  });
}

export function getLibraryActionTargetFromElement(app, target, { formatFolderPath = defaultFormatFolderPath } = {}) {
  if (!target) return null;
  const folder = target.closest?.('.cat-header');
  const epItem = target.closest?.('.ep-item');
  const novelItem = target.closest?.('.novel-item');

  if (epItem && app?.els?.novelList?.contains(epItem)) {
    const novel = app.state.novelById.get(epItem.dataset.novelId || '');
    const episode = (novel?.episodes || []).find(ep => ep.id === epItem.dataset.episodeId);
    if (!novel || !episode) return null;
    return { type:'episode', novel, episode, title:episode.title || episode.fileName || '회차', subtitle:novel.title || novel.id };
  }
  if (novelItem && app?.els?.novelList?.contains(novelItem)) {
    const novel = app.state.novelById.get(novelItem.dataset.novelId || '');
    if (!novel) return null;
    const variantNote = Number(novel.hiddenVariantCount) > 0 ? ` · 중복·이전 판본 ${Number(novel.hiddenVariantCount)}개 묶음` : '';
    return { type:'novel', novel, title:novel.title || novel.fileName || '작품', subtitle:`${novel.categoryPath || '루트'}${variantNote}` };
  }
  if (folder && app?.els?.novelList?.contains(folder)) {
    const folderKey = folder.dataset.folderKey || '';
    if (!folderKey) return null;
    const parts = folderKey.split('>').map(x => x.trim()).filter(Boolean);
    return { type:'folder', folderKey, title:parts[parts.length - 1] || folderKey, subtitle:formatFolderPath(folderKey) || '루트' };
  }
  return null;
}

export function openListActionSheet(app, actionTarget) {
  if (!actionTarget || !app?.els?.listActionOverlay) return;
  app.state.libraryActionTarget = actionTarget;
  if (app.els.listActionTitle) app.els.listActionTitle.textContent = actionTarget.title || '항목';
  if (app.els.listActionSub) app.els.listActionSub.textContent = actionTarget.subtitle || targetTypeLabel(actionTarget.type);
  if(app.els.listActionDownload){
    app.els.listActionDownload.hidden=!['novel','episode'].includes(actionTarget.type);
    app.els.listActionDownload.textContent=actionTarget.novel?.isComic||actionTarget.novel?.sourceExtension&&!app.isLocalLibrary?'다운로드':'TXT 다운로드';
  }
  const epubExport = document.getElementById('list-action-export-epub');
  if (epubExport) epubExport.hidden = !app.isLocalLibrary || actionTarget.type !== 'novel' || actionTarget.novel?.isComic === true;
  if (app.els.listActionOpen) app.els.listActionOpen.textContent = actionTarget.type === 'folder' ? '펼치기/접기' : '열기';
  if (app.els.listActionFavorite) {
    app.els.listActionFavorite.hidden = !canUseLibraryAction(app, actionTarget, 'favorite');
    if (actionTarget.type === 'novel') app.els.listActionFavorite.textContent = isNovelFavoriteForState(app.state, actionTarget.novel) ? '즐겨찾기 해제' : '즐겨찾기 추가';
  }
  if (app.els.listActionTags) app.els.listActionTags.hidden = !canUseLibraryAction(app, actionTarget, 'tags');
  if (app.els.listActionMultiSelect) app.els.listActionMultiSelect.hidden = !canUseLibraryAction(app, actionTarget, 'multi-select');
  if (app.els.listActionMetadata) app.els.listActionMetadata.hidden = !canUseLibraryAction(app, actionTarget, 'metadata');
  if (app.els.listActionVariantMerge) app.els.listActionVariantMerge.hidden = !canUseLibraryAction(app, actionTarget, 'variant-merge');
  if (app.els.listActionVariantCandidates) app.els.listActionVariantCandidates.hidden = !canUseLibraryAction(app, actionTarget, 'variant-candidates');
  if (app.els.listActionVariantSeparate) app.els.listActionVariantSeparate.hidden = !canUseLibraryAction(app, actionTarget, 'variant-separate');
  if (app.els.listActionRepresentative) app.els.listActionRepresentative.hidden = !canUseLibraryAction(app, actionTarget, 'representative');
  if (app.els.listActionVariants) {
    const variantActions = [app.els.listActionVariantMerge, app.els.listActionVariantCandidates, app.els.listActionVariantSeparate, app.els.listActionRepresentative].filter(Boolean);
    app.els.listActionVariants.hidden = !variantActions.some(button => !button.hidden);
  }
  setVariantSubmenuOpen(app, false, { focus:false });
  if (app.els.listActionRename) app.els.listActionRename.hidden = !canUseLibraryAction(app, actionTarget, 'rename');
  if (app.els.listActionMove) app.els.listActionMove.hidden = !canUseLibraryAction(app, actionTarget, 'move');
  if (app.els.listActionHide) app.els.listActionHide.hidden = !canUseLibraryAction(app, actionTarget, 'hide');
  if (app.els.listActionDelete) app.els.listActionDelete.hidden = !canUseLibraryAction(app, actionTarget, 'delete');
  app.els.listActionOverlay.classList.add('open');
  if (app.els.listActionSheet) app.els.listActionSheet.dataset.libraryListActionDialogPass = LIBRARY_LIST_ACTION_DIALOG_PASS;
  app.state.libraryListActionDeactivateFocus?.();
  app.state.libraryListActionDeactivateFocus = activateModalFocus({
    overlay:app.els.listActionOverlay,
    dialog:app.els.listActionSheet,
    initialFocus:() => Array.from(app.els.listActionSheet?.querySelectorAll?.('.las-btn:not([hidden]):not([disabled]):not([data-control-hidden="true"])') || [])[0] || app.els.listActionSheet,
    returnFocus:document.activeElement,
    onRequestClose:() => closeListActionSheet(app),
    accessibleName:actionTarget.title ? `${actionTarget.title} 작업` : '항목 작업'
  });
}

export function closeListActionSheet(app) {
  setVariantSubmenuOpen(app, false, { focus:false });
  app?.els?.listActionOverlay?.classList.remove('open');
  app?.state?.libraryListActionDeactivateFocus?.();
  if (app?.state) { app.state.libraryListActionDeactivateFocus = null; app.state.libraryActionTarget = null; }
}

export function targetTypeLabel(type) {
  if (type === 'folder') return '폴더';
  if (type === 'episode') return '회차';
  return '작품';
}
