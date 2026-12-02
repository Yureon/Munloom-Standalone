'use strict';

const LIBRARY_REQUEST_ACCESS_PASS = 'v843-library-request-async-only-adapter-pass';
const LIBRARY_REQUEST_ACCESS_UNAVAILABLE = 'LIBRARY_REQUEST_ACCESS_UNAVAILABLE';

function selectLibraryReader(libraryService) {
  if (!libraryService || typeof libraryService !== 'object') return null;
  if (typeof libraryService.getLibraryCachedForRequestAsync === 'function') {
    return { mode:'request-async', read:options => libraryService.getLibraryCachedForRequestAsync(options) };
  }
  return null;
}

function hasLibraryRequestReader(libraryService) {
  return !!selectLibraryReader(libraryService);
}

async function readLibraryForRequest(libraryService, options = {}) {
  const reader = selectLibraryReader(libraryService);
  if (!reader) {
    const error = new Error('request-aware asynchronous library reader is unavailable');
    error.code = LIBRARY_REQUEST_ACCESS_UNAVAILABLE;
    error.status = 503;
    throw error;
  }
  return await reader.read(options);
}

async function findNovelForRequest(libraryService, novelId, options = {}) {
  const id = String(novelId || '').trim();
  if (!id) return null;
  if (libraryService && typeof libraryService.getNovelByIdCachedAsync === 'function') {
    return await libraryService.getNovelByIdCachedAsync(id, options);
  }
  const library = await readLibraryForRequest(libraryService, options);
  if (libraryService && typeof libraryService.getNovelByIdCached === 'function') {
    return libraryService.getNovelByIdCached(id, library);
  }
  return Array.isArray(library) ? library.find(item => String(item?.id || '') === id) || null : null;
}

module.exports = {
  LIBRARY_REQUEST_ACCESS_PASS,
  LIBRARY_REQUEST_ACCESS_UNAVAILABLE,
  selectLibraryReader,
  hasLibraryRequestReader,
  readLibraryForRequest,
  findNovelForRequest
};
