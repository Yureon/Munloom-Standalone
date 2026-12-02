import {normalizeLibraryShelfFilters} from '../state/app-state.mjs';

export function libraryFacetContext(app, filters) {
  const state=app?.state || {};
  return {scope:['all','favorites','recent'].includes(state.libraryShelfScope)?state.libraryShelfScope:'all',query:String(state.libraryFilter || '').trim().slice(0,80),filters:normalizeLibraryShelfFilters(filters ?? state.libraryShelfFilterDraft ?? state.libraryShelfFilters)};
}

export function libraryFacetContextKey(app) {
  const context=libraryFacetContext(app);
  for(const key of Object.keys(context.filters))context.filters[key].sort();
  return JSON.stringify(context);
}

export function assertLibraryFacetContext(app,key) {
  if(key!==libraryFacetContextKey(app))throw Object.assign(new Error('Facet scope changed'),{name:'AbortError'});
}
