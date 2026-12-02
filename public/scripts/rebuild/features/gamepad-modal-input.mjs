// Shared shortcut action resolver: the UI owns focus behavior, while the
// device-specific gamepad settings are the only source of button/axis mappings.
import { UI_ACTION_IDS } from './hardware-navigation.mjs';

export const GAMEPAD_MODAL_INPUT_PASS = 'v1117-gamepad-mapped-navigation-pass';

export function mappedUiAction(input, mappings) {
  if (!input || !mappings) return '';
  return UI_ACTION_IDS.find(action => mappings[action]?.includes(input)) || '';
}
export function repeatableUiAction(action) {
  return action === 'uiNext' || action === 'uiPrev' || action === 'uiIncrease' || action === 'uiDecrease' || action === 'uiScrollDown' || action === 'uiScrollUp';
}

// These intents can replace the active screen before a lazy import finishes.
// Other buttons already held in that sample must not act on its replacement.
const CONTEXT_ACTIONS=new Set(['__capture__','uiActivate','uiBack','libraryActivate','libraryMenu','libraryBack','librarySearch','settingsOpen','bookmarksOpen','searchOpen','readerLibrary','readerChapterNext','readerChapterPrev']);
export const changesGamepadContext=action=>CONTEXT_ACTIONS.has(action);
