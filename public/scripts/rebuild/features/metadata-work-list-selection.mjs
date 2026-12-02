export const METADATA_WORK_SELECTION_PATCH_PASS = 'v811-metadata-work-selection-patch-pass';

export function metadataWorkSelectionState({ workId = '', selectedId = '', workIndex = -1, fallbackIndex = 0 } = {}) {
  const id = String(workId || '');
  const selected = String(selectedId || '');
  const active = !!selected && id === selected;
  return {
    active,
    ariaSelected:active ? 'true' : 'false',
    tabIndex:active || (!selected && Number(workIndex) === Number(fallbackIndex)) ? 0 : -1
  };
}

export function syncMetadataWorkListSelection(list, { selectedId = '', fallbackIndex = 0, selectionMode = false } = {}) {
  if (!list || typeof list.querySelectorAll !== 'function') return { visited:0, mutations:0 };
  let visited = 0;
  let mutations = 0;
  const selected = String(selectedId || '');
  for (const item of Array.from(list.querySelectorAll('[data-work-id]'))) {
    visited += 1;
    const state = metadataWorkSelectionState({
      workId:item?.dataset?.workId,
      selectedId:selected,
      workIndex:item?.dataset?.workIndex,
      fallbackIndex
    });
    const hasActive = !!item?.classList?.contains?.('active');
    if (hasActive !== state.active) {
      item?.classList?.toggle?.('active', state.active);
      mutations += 1;
    }
    if (!selectionMode && item?.getAttribute?.('aria-selected') !== state.ariaSelected) {
      item?.setAttribute?.('aria-selected', state.ariaSelected);
      mutations += 1;
    }
    if (Number(item?.tabIndex) !== state.tabIndex) {
      item.tabIndex = state.tabIndex;
      mutations += 1;
    }
  }
  if (list?.dataset) list.dataset.metadataWorkSelectionPatchPass = METADATA_WORK_SELECTION_PATCH_PASS;
  return { visited, mutations };
}
