import {hasLibraryManagementPermissionSnapshot} from './library-list-actions.mjs';
import {captureSyncContext} from './sync/sync-context.mjs';
import { persistLibraryUi } from '../state/app-state.mjs';
import { actionToast, showLoading, status, toast } from './ui.mjs';
import { confirmLibraryDelete, confirmLibraryMove, promptLibraryRename } from './library-action-prompts.mjs';
import { moveDraggedLibraryItemRuntime, runLibraryListActionRuntime } from './library-action-orchestrator.mjs';
import { chooseLibraryMoveTarget } from './library-move-picker.mjs';
import { closeListActionSheet, targetTypeLabel } from './library-list-actions.mjs';
import { describeLibraryMutationError } from './library-mutation-formatters.mjs';
import { isCurrentDeletedByTarget, runLibraryDeleteRequest, runLibraryMoveRequest, runLibraryRenameRequest } from './library-mutation-actions.mjs';
import { formatFolderPath, openOptionsFromSnapshot } from './library-paths.mjs';
import { validateLibraryMoveTarget } from './library-drag-drop-contract.mjs';
import { createLibraryActionOrchestratorDeps, createLibraryNavigationDeps } from './library-runtime-dependency-bags.mjs';
import { closeSidebarAfterLibraryOpenRuntime, openEpisodeFromElementRuntime, openNovelFromElementRuntime } from './library-navigation-actions.mjs';
import { toggleLibraryFavoriteRuntime } from './library-favorites-runtime.mjs';
import { applyLibraryNovelPatch } from './library-load-state.mjs';
import { verifiedShelfDisplayPatch, applyVerifiedShelfDisplayPatch } from './library-shelf-display-patch.mjs';

export const LIBRARY_ACTION_ORCHESTRATOR_BRIDGE_PASS = 'v301-library-action-orchestrator-bridge-pass';

export function createLibraryVirtualDiagnosticsNotifier({ isLibraryVirtualRendererRequested } = {}) {
  return function notifyLibraryVirtualDiagnosticsRuntime(app) {
    try {
      document.dispatchEvent(new CustomEvent('txt-reader:library-virtual-diagnostics', {
        detail: {
          version: app?.state?.version || '',
          active: app?.els?.novelList?.dataset?.libraryVirtualActive === '1',
          requested: typeof isLibraryVirtualRendererRequested === 'function' ? isLibraryVirtualRendererRequested(app) : false,
          at: Date.now()
        }
      }));
    } catch {}
  };
}

export function createLibraryNavigationBridge(baseDeps = {}) {
  const getDeps = () => createLibraryNavigationDeps({
    closeSidebarAfterLibraryOpen,
    ensureNovelEpisodesLoaded: baseDeps.ensureNovelEpisodesLoaded,
    findEpisodeForSnapshot: baseDeps.findEpisodeForSnapshot,
    openOptionsFromSnapshot: baseDeps.openOptionsFromSnapshot,
    persistLibraryUi: baseDeps.persistLibraryUi,
    renderLibrary: baseDeps.renderLibrary,
    toast: baseDeps.toast
  });
  function closeSidebarAfterLibraryOpen(app) { return closeSidebarAfterLibraryOpenRuntime(app); }
  function openNovelFromElement(app, item) { return openNovelFromElementRuntime(app, item, getDeps()); }
  function openEpisodeFromElement(app, item) { return openEpisodeFromElementRuntime(app, item, getDeps()); }
  return { closeSidebarAfterLibraryOpen, openNovelFromElement, openEpisodeFromElement };
}

export function createLibraryFavoritesBridge(baseDeps = {}) {
  function toggleFavorite(app, novelId, options = {}) {
    return toggleLibraryFavoriteRuntime(app, novelId, {
      getLibraryScrollAnchor: baseDeps.getLibraryScrollAnchor,
      persistBookData: baseDeps.persistBookData,
      renderLibrary: baseDeps.renderLibrary,
      toast: baseDeps.toast
    }, options);
  }
  return { toggleFavorite };
}

export function createLibraryActionOrchestratorBridge(baseDeps = {}) {
  const getDeps = app => createLibraryActionOrchestratorDeps(app, {
    chooseLibraryMoveTarget,
    closeListActionSheet,
    closeSidebarAfterLibraryOpen: baseDeps.closeSidebarAfterLibraryOpen,
    confirmLibraryDelete,
    confirmLibraryMove,
    describeLibraryMutationError,
    formatFolderPath,
    getLibraryDragDropDeps: baseDeps.getLibraryDragDropDeps,
    getLibraryMoveDeps: baseDeps.getLibraryMoveDeps,
    getLibraryScrollAnchor: baseDeps.getLibraryScrollAnchor,
    isCurrentDeletedByTarget,
    loadLibrary: baseDeps.loadLibrary,
    openNovelFromElement: baseDeps.openNovelFromElement,
    openOptionsFromSnapshot,
    persistLibraryUi,
    promptLibraryRename,
    renderLibrary: baseDeps.renderLibrary,
    runLibraryDeleteRequest,
    runLibraryMoveRequest,
    runLibraryRenameRequest,
    showLoading,
    status,
    targetTypeLabel,
    toast,
    toggleFavorite: baseDeps.toggleFavorite,
    validateLibraryMoveTarget
  });

  async function runListAction(app, action) {
    if(action==='download'){
      const target=app.state.libraryActionTarget;closeListActionSheet(app);
      if(!target||!['novel','episode'].includes(target.type))return;
      const context=captureSyncContext(app);
      const module=await import('./txt-download.mjs');
      if(context.isCurrent())return module.openTxtDownload(app,target);
      return;
    }
    if (action === 'hide') {
      const target=app?.state?.libraryActionTarget;closeListActionSheet(app);
      if (!target || !['novel','folder'].includes(target.type)) return;
      const runtime=await import('./library-personal-trash.mjs');
      return runtime.hidePersonalWorks(app,target.type==='folder'?{folderKey:target.folderKey}:{novelIds:[String(target.novel.id)]});
    }
    if (action === 'multi-select') {
      const target = app?.state?.libraryActionTarget;
      closeListActionSheet(app);
      if (!target || target.type !== 'novel' || app?.state?.libraryViewMode !== 'shelf') return null;
      const runtime = await import('./library-bulk-selection.mjs');
      return runtime.enterLibraryBulkSelection(app, target.novel?.id || '', { getLibraryScrollAnchor:baseDeps.getLibraryScrollAnchor, renderLibrary:baseDeps.renderLibrary, toast });
    }
    if (['variant-merge','variant-candidates','variant-separate'].includes(action)) {
      const target = app?.state?.libraryActionTarget;
      const snapshot = app?.state?.userAccessSnapshot;
      const allowed = action === 'variant-candidates' ? snapshot?.libraryAccess?.mode === 'all' : hasLibraryManagementPermissionSnapshot(snapshot) && snapshot.libraryAccess?.mode === 'all';
      const returnFocus = () => {
        const novelId = String(target?.novel?.id || '');
        const card = Array.from(app.els?.novelList?.querySelectorAll?.('[data-novel-id]') || []).find(item => String(item.dataset.novelId || '') === novelId);
        return card?.querySelector?.('.library-shelf-menu-btn,.library-action-btn,.library-shelf-open-btn') || card || null;
      };
      closeListActionSheet(app);
      if (!allowed) {
        toast(app, 'warn', '서재 묶음', hasLibraryManagementPermissionSnapshot(snapshot) ? '중복 묶음 편집은 전체 라이브러리 접근 권한이 있는 사용자만 사용할 수 있습니다.' : '부관리자 권한이 필요합니다.');
        return null;
      }
      if (!target || target.type !== 'novel' || app?.state?.libraryViewMode !== 'shelf') return null;
      const runtime = await import('./library-variant-group-dialog.mjs');
      const mode = action === 'variant-candidates' ? 'candidates' : action === 'variant-separate' ? 'separate' : 'merge';
      return runtime.openLibraryVariantGroupDialog(app, target.novel, mode, { returnFocus, toast, actionToast });
    }
    if (action === 'tags') {
      const target = app?.state?.libraryActionTarget;
      closeListActionSheet(app);
      if (!target || target.type !== 'novel') return null;
      const runtime = await import('./library-user-tags.mjs');
      return runtime.openUserTagDialog(app, target.novel);
    }
    if (action === 'representative') {
      const target = app?.state?.libraryActionTarget;
      const returnFocus = () => {
        const novelId = String(target?.novel?.id || '');
        const card = Array.from(app.els?.novelList?.querySelectorAll?.('[data-novel-id]') || []).find(item => String(item.dataset.novelId || '') === novelId);
        return card?.querySelector?.('.library-shelf-menu-btn,.library-action-btn,.library-shelf-open-btn') || card || null;
      };
      closeListActionSheet(app);
      if (!target || target.type !== 'novel' || app?.state?.libraryViewMode !== 'shelf') return null;
      const snapshot = app?.state?.userAccessSnapshot;
      if (!hasLibraryManagementPermissionSnapshot(snapshot) || snapshot.libraryAccess?.mode !== 'all') {
        toast(app, 'warn', '대표작 설정', hasLibraryManagementPermissionSnapshot(snapshot) ? '대표작 변경은 전체 라이브러리 접근 권한이 있는 사용자만 사용할 수 있습니다.' : '부관리자 권한이 필요합니다.');
        return null;
      }
      const context=captureSyncContext(app);
      const stillAllowed=()=>{const access=app.state.userAccessSnapshot;return context.isCurrent()&&app.state.libraryViewMode==='shelf'&&hasLibraryManagementPermissionSnapshot(access)&&access.libraryAccess?.mode==='all'&&access.featurePermissions?.variantEdit!==false;};
      if(!stillAllowed())return null;
      let novel=target.novel;
      if(novel.variantMembersDeferred===true){
        try{
          const payload=await app.api.novelVariantMembers(novel.id);
          if(!stillAllowed())return null;
          const fresh=payload?.novel;
          if(!fresh?.isVariantGroup||!Array.isArray(fresh.variants)||fresh.variants.length<2||!fresh.variantMemberIds?.includes(String(novel.id)))throw new Error('library_variant_group_not_found');
          novel={...novel,...fresh,variantMembersDeferred:false,variantDetailsDeferred:false};
        }catch(error){if(context.isCurrent())toast(app,'error','대표작 설정',error.message);return null;}
      }
      const runtime = await import('./library-variant-representative-dialog.mjs');
      if(!stillAllowed())return null;
      return runtime.openLibraryVariantRepresentativeDialog(app, novel, { returnFocus, toast });
    }
    if (action === 'metadata') {
      const target = app?.state?.libraryActionTarget;
      const snapshot = app?.state?.userAccessSnapshot;
      const allowed = !!(snapshot?.userId && (snapshot.metadataAccessAllowed === true || snapshot.appPermissions?.metadataAccess === true));
      closeListActionSheet(app);
      if (!allowed) {
        toast(app, 'warn', '메타데이터 권한', '메타데이터 화면 접근 권한이 없습니다.');
        return null;
      }
      if (!target || target.type !== 'novel') return null;
      const runtime = await import('./library-metadata-runtime.mjs');
      return runtime.openLibraryMetadataModal(app, target.novel, {
        returnFocus: () => {
          const novelId = String(target.novel?.id || '');
          const card = Array.from(app.els?.novelList?.querySelectorAll?.('[data-novel-id]') || []).find(item => String(item.dataset.novelId || '') === novelId);
          return card?.querySelector?.('.library-shelf-menu-btn,.library-action-btn,.library-shelf-open-btn') || card || null;
        },
        refreshLibraryNovel: async patch => {
          const safe = verifiedShelfDisplayPatch(app.state,patch);
          if (app.state.libraryViewMode === 'shelf' && !safe) {
            // An alias, title, filter, ACL or grouping change cannot be inferred
            // from the mutation's source record. Revalidate the bounded window.
            app.state.libraryShelfCardRevision = null;
            app.state.libraryShelfFacetsLoaded = false;
            app.state.libraryShelfFacetPatchPending = true;
            // A pre-mutation request must not be joined as the refresh.
            const pending = app.state.libraryShelfRequestPromise;
            app.state.libraryShelfAbortController?.abort?.();
            if (pending) await Promise.resolve(pending).catch(()=>{});
            if(app.state.libraryViewMode!=='shelf') return null;
            return app.library?.loadShelf?.({ reset:true, preserveScroll:true, preserveLoadedWindow:true, source:'metadata-updated' });
          }
          if (safe) {
            const result=applyVerifiedShelfDisplayPatch(app.state,safe);
            // These fields are not rendered on the shelf card. No page or DOM refresh.
            app.state.libraryShelfFacetsLoaded=false;
            return result;
          }
          const scrollAnchor = baseDeps.getLibraryScrollAnchor?.(app) || null;
          const result = applyLibraryNovelPatch(app.state, patch);
          app.state.libraryShelfFacetsLoaded = false;
          app.state.libraryShelfFacetPatchPending = true;
          baseDeps.renderLibrary?.(app, { source:'metadata-item-patched', followActive:false, scrollAnchor });
          return result;
        },
        refreshLibrary: async () => {
          app.state.libraryShelfFacetsLoaded = false;
          if (app.state.libraryViewMode === 'shelf') {
            app.state.libraryShelfCardRevision=null;
            const pending=app.state.libraryShelfRequestPromise;
            app.state.libraryShelfAbortController?.abort?.();
            if(pending) await Promise.resolve(pending).catch(()=>{});
            if(app.state.libraryViewMode!=='shelf') return null;
            await app.library?.loadShelf?.({ reset:true, preserveScroll:true, preserveLoadedWindow:true, source:'metadata-updated' });
            return;
          }
          const scrollAnchor = baseDeps.getLibraryScrollAnchor?.(app) || null;
          app.state.libraryFullCatalogLoaded = false;
          await app.library?.loadFullCatalog?.({ force:true, resetScroll:false, scrollAnchor, source:'metadata-updated' });
        }
      });
    }
    return runLibraryListActionRuntime(app, action, getDeps(app));
  }

  async function moveDraggedLibraryItem(app, source, targetPath) {
    return moveDraggedLibraryItemRuntime(app, source, targetPath, getDeps(app));
  }

  return { runListAction, moveDraggedLibraryItem };
}

export function getLibraryActionOrchestratorBridgeContract() {
  return {
    pass: LIBRARY_ACTION_ORCHESTRATOR_BRIDGE_PASS,
    runtime: 'library-action-orchestrator.mjs',
    depsFactory: 'createLibraryActionOrchestratorDeps'
  };
}
