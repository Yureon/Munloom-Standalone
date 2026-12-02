import { coverThumbnailUrl } from '../core/cover-assets.mjs';
import { installImageFallback } from '../core/utils.mjs';

export const METADATA_PAGE_VIEW_HELPERS_SPLIT_PASS = 'v793-metadata-page-view-helpers-split-pass';
export const METADATA_FIELD_LABELS = Object.freeze({ title:'제목', author:'작가', synopsis:'소개글', genres:'장르', tags:'태그', publicationStatus:'연재 상태', publicationYear:'출간 연도', sourceLanguage:'언어', cover:'표지' });

export function metadataNode(tag, attrs = {}, children = []) {
  const element = document.createElement(tag);
  for (const [key,value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') element.className = String(value);
    else if (key === 'text') element.textContent = String(value);
    else if (key === 'dataset') Object.entries(value).forEach(([name,dataValue]) => { element.dataset[name] = String(dataValue); });
    else if (key === 'checked') element.checked = !!value;
    else if (key === 'disabled') element.disabled = !!value;
    else if (key === 'hidden') element.hidden = !!value;
    else if (key in element && !key.startsWith('aria-')) { try { element[key] = value; } catch { element.setAttribute(key,String(value)); } }
    else element.setAttribute(key, String(value));
  }
  const source = Array.isArray(children) ? children : [children];
  for (const child of source) {
    if (child == null || child === false) continue;
    element.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return element;
}

export function cleanMetadataText(value, max = 4000) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max);
}

export function metadataCoverVisual(className, url, title, alt = '') {
  url = coverThumbnailUrl(url);
  const fallback = () => metadataNode('div', {
    class:`${className} metadata-work-cover-fallback`,
    text:(String(title || '?').trim().slice(0, 1) || '?'),
    dataset:{ assetFallback:'cover', userContent:'' }
  });
  if (!url) return fallback();
  return installImageFallback(
    metadataNode('img', { class:className, src:url, alt, loading:'lazy', decoding:'async' }),
    fallback,
    { label:'metadata-cover', url }
  );
}

export function metadataFields(candidate) {
  const data = candidate?.data || {};
  return Object.keys(METADATA_FIELD_LABELS).filter(field => field === 'cover'
    ? !!(data.coverAssetId && data.coverUrl)
    : Array.isArray(data[field]) ? data[field].length > 0 : data[field] != null && String(data[field]).trim() !== '');
}

export function metadataValueText(data, field) {
  if (field === 'cover') return data.coverUrl || '';
  return Array.isArray(data[field]) ? data[field].join(', ') : String(data[field] ?? '');
}

export function metadataPageButton(label, action, options = {}) {
  return metadataNode('button', { type:'button', class:`metadata-page-button${options.primary ? ' primary' : ''}${options.danger ? ' danger' : ''}`, disabled:options.disabled, dataset:{ metadataAction:action }, text:label });
}

export function metadataTagList(data) {
  const tags = [...(data?.genres || []), ...(data?.tags || [])].slice(0,24);
  return tags.length ? metadataNode('div', { class:'metadata-detail-tags' }, tags.map(tag => metadataNode('span',{ text:`#${tag}` }))) : null;
}

export function installMetadataHeaderMenu() {
  const toggle = document.getElementById('metadata-page-menu-toggle');
  const menu = document.querySelector('.metadata-page-overflow');
  const actions = document.getElementById('metadata-page-header-actions');
  if (!toggle || !menu || !actions || toggle.dataset.bound === 'true') return;
  toggle.dataset.bound = 'true';
  const setOpen = open => {
    const next = !!open;
    menu.classList.toggle('is-open', next);
    toggle.setAttribute('aria-expanded', next ? 'true' : 'false');
  };
  toggle.addEventListener('click', event => { event.stopPropagation(); setOpen(!menu.classList.contains('is-open')); });
  actions.addEventListener('click', event => { if (event.target.closest('button,a')) setOpen(false); });
  document.addEventListener('click', event => { if (!menu.contains(event.target)) setOpen(false); });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !menu.classList.contains('is-open')) return;
    event.preventDefault();
    setOpen(false);
    toggle.focus({ preventScroll:true });
  });
}

