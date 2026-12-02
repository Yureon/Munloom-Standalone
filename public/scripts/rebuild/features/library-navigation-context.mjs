import {CURRENT_BUILD_ID} from '../version.mjs';
import {sanitizeLibraryId} from '../shared/library-identifiers.mjs';
export const LIBRARY_NAVIGATION_CONTEXT_PASS = 'v575-library-navigation-context-pass';

function clean(value, max = 240) {
  return String(value || '').trim().slice(0, max);
}

export function readLibraryNavigationContext(locationObject = globalThis.location) {
  try {
    const url = new URL(locationObject?.href || '', locationObject?.origin || 'http://local.invalid');
    const requestedView = url.searchParams.get('view');
    const view = ['files','explorer'].includes(requestedView) ? requestedView : 'shelf';
    const novelId = sanitizeLibraryId(url.searchParams.get('focusNovelId') || url.searchParams.get('novelId'));
    const episodeId = sanitizeLibraryId(url.searchParams.get('focusEpisodeId') || url.searchParams.get('episodeId'));
    return {
      pass:LIBRARY_NAVIGATION_CONTEXT_PASS,
      novelId,
      episodeId,
      view,
      explicitView:['shelf','files','explorer'].includes(requestedView),
      source:clean(url.searchParams.get('from'), 40),
      requested:!!novelId,
      shelfPending:!!novelId,
      treePending:!!novelId,
      createdAt:Date.now()
    };
  } catch {
    return { pass:LIBRARY_NAVIGATION_CONTEXT_PASS, novelId:'', episodeId:'', view:'shelf', source:'', requested:false, shelfPending:false, treePending:false, createdAt:Date.now() };
  }
}

export function currentReaderIdentity(app, locationObject = globalThis.location) {
  const current = app?.state?.current || null;
  if (current?.novel?.id) {
    return {
      novelId:sanitizeLibraryId(current.novel.id),
      episodeId:sanitizeLibraryId(current.episode?.id)
    };
  }
  try {
    const url = new URL(locationObject?.href || '', locationObject?.origin || 'http://local.invalid');
    return {
      novelId:sanitizeLibraryId(url.searchParams.get('novelId')),
      episodeId:sanitizeLibraryId(url.searchParams.get('episodeId'))
    };
  } catch {
    return { novelId:'', episodeId:'' };
  }
}

const localLibraryUrl='/local-library.html?from=reader&v='+encodeURIComponent(CURRENT_BUILD_ID);

export function buildLocalReaderLibraryUrl(locationObject=globalThis.location,referrer=globalThis.document?.referrer) {
  if(globalThis.navigator?.onLine===false)return localLibraryUrl;
  const serverUrl=(view,local)=>{
    const safeView=['files','explorer'].includes(view)?view:'shelf';
    return '/library.html?from=local-reader&view='+safeView+(safeView==='shelf'&&local?'&local=1':'');
  };
  try {
    const url=new URL(locationObject?.href||'',locationObject?.origin||'http://local.invalid');
    const from=url.searchParams.get('from');
    if(from==='server-library')return serverUrl(url.searchParams.get('returnView'),url.searchParams.get('returnLocal')==='1');
    // Older links may carry no return context. Only use the referrer for a
    // same-origin server shelf and always construct our own destination.
    if(referrer&&(!from||from==='library')){
      const previous=new URL(referrer);
      if(previous.origin===url.origin&&previous.pathname==='/library.html')
        return serverUrl(previous.searchParams.get('view'),previous.searchParams.get('local')==='1');
    }
  } catch {}
  return localLibraryUrl;
}

export function buildLibraryPageUrlForReader(app, options = {}) {
  const locationObject = options.locationObject || globalThis.location;
  if(app?.isLocalLibrary)return buildLocalReaderLibraryUrl(locationObject,options.referrer);
  if(globalThis.navigator?.onLine===false || app?.state?.userAccessSnapshot?.offlineRestored===true)return localLibraryUrl;
  const identity = currentReaderIdentity(app, locationObject);
  const url = new URL('/library.html', locationObject?.origin || 'http://local.invalid');
  if (identity.novelId) url.searchParams.set('focusNovelId', identity.novelId);
  if (identity.episodeId) url.searchParams.set('focusEpisodeId', identity.episodeId);
  if (['shelf','files','explorer'].includes(options.view)) url.searchParams.set('view', options.view);
  url.searchParams.set('from', 'reader');
  return `${url.pathname}${url.search}`;
}

export function getLibraryNavigationIdentity(state = {}) {
  const target = state.libraryNavigationTarget || null;
  if (!target?.novelId) return { novelId:'', episodeId:'' };
  return { novelId:String(target.novelId || ''), episodeId:String(target.episodeId || '') };
}

export function novelMatchesNavigationTarget(novel, target) {
  const id = String(target?.novelId || '');
  if (!id || !novel) return false;
  if (String(novel.id || '') === id) return true;
  const aliases = Array.isArray(novel.progressAliases) ? novel.progressAliases : Array.isArray(novel.variantMemberIds) ? novel.variantMemberIds : [];
  return aliases.map(String).includes(id);
}
