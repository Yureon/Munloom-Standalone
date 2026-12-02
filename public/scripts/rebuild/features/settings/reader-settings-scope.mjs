import { readerControlType } from '../reader/control-prefs.mjs';
import { setSiteLanguageAttribute } from './site-language-runtime.mjs';

// Only the live reader determines the editor type in a reader modal. Library
// settings can configure either profile independently, without opening a book.
export function settingsReaderType(app, context = app.els?.settingsPanel?.dataset?.settingsContext) {
  if (context === 'reader') return readerControlType(app);
  return app.state.libraryReaderSettingsType === 'image' ? 'image' : 'text';
}

// Retain the shared fragment and stable input/listener identities. Excluded
// controls take no layout/paint space and are not focusable or exposed to AT.
// No re-render of the entire modal, persistence write, or preference migration.
export function syncReaderSettingsScope(app, context = app.els?.settingsPanel?.dataset?.settingsContext || 'library') {
  const panel = app.els?.settingsPanel;
  const type = settingsReaderType(app, context);
  app.state.readerControlEditingType = type;
  if (!panel) return type;
  const signature = `${context}:${type}:${app.isLocalLibrary === true}`;
  if (panel.dataset.readerSettingsScope === signature) return type;
  panel.dataset.readerSettingsScope = signature;
  panel.dataset.readerSettingsType = type;
  for (const node of panel.querySelectorAll('[data-reader-settings-text],[data-text-reader-control],[data-reader-settings-image],[data-reader-settings-library-picker],[data-reader-settings-active-label],[data-reader-settings-server-only]')) {
    const hidden = (type === 'image' && (node.hasAttribute('data-reader-settings-text') || node.hasAttribute('data-text-reader-control')))
      || (type === 'text' && node.hasAttribute('data-reader-settings-image'))
      || (app.isLocalLibrary === true && node.hasAttribute('data-reader-settings-server-only'))
      || (context !== 'library' && node.hasAttribute('data-reader-settings-library-picker'))
      || (context !== 'reader' && node.hasAttribute('data-reader-settings-active-label'));
    node.hidden = hidden;
    node.inert = hidden;
    node.setAttribute('aria-hidden', String(hidden));
  }
  for (const option of app.els.readerControlTypePicker?.querySelectorAll('input[name="reader-control-type"]') || []) {
    option.checked = option.value === type;
  }
  setSiteLanguageAttribute(app.els.lwSlider, 'aria-label', type === 'image' ? '너비' : '본문 너비');
  setSiteLanguageAttribute(app.els.readerIllustrationSizeSlider, 'aria-label', type === 'image' ? '크기' : '일러스트 크기');
  return type;
}

export function selectLibraryReaderSettingsType(app, value) {
  if (app.els?.settingsPanel?.dataset?.settingsContext === 'reader') return false;
  app.state.libraryReaderSettingsType = value === 'image' ? 'image' : 'text';
  syncReaderSettingsScope(app, 'library');
  return true;
}
