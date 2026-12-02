'use strict';

const LIBRARY_BUILD_CLASSIFICATION_PASS = 'v864-library-build-classification-pass';

function classifyLibraryBuildEntries(entries, currentDir, hideManagedTrash, isVisibleDirectoryEntry, isTxtDirEntry, isLikelyEpisodeFileName) {
  const safeEntries = Array.isArray(entries) ? entries : [];
  const txtEntries = [];
  const dirEntries = [];
  let episodeLikeCount = 0;
  let folderOverride = false;
  let episodeOverride = false;
  for (const entry of safeEntries) {
    if (!entry) continue;
    if (entry.isDirectory && entry.isDirectory()) {
      if (isVisibleDirectoryEntry(currentDir, entry, hideManagedTrash)) dirEntries.push(entry);
      continue;
    }
    if (!(entry.isFile && entry.isFile()) || !entry.name) continue;
    const normalizedName = String(entry.name || '').trim().toLowerCase();
    if (normalizedName === '.txt-reader-folder' || normalizedName === '.txt-reader-category') folderOverride = true;
    else if (normalizedName === '.txt-reader-episodes' || normalizedName === '.txt-reader-novel') episodeOverride = true;
    if (!isTxtDirEntry(entry)) continue;
    txtEntries.push(entry);
    if (isLikelyEpisodeFileName(entry.name)) episodeLikeCount += 1;
  }
  return {
    pass:LIBRARY_BUILD_CLASSIFICATION_PASS,
    txtEntries,
    dirEntries,
    episodeLikeCount,
    entryCount:safeEntries.length,
    overrideMode:folderOverride ? 'folder' : (episodeOverride ? 'episodes' : '')
  };
}

module.exports = { LIBRARY_BUILD_CLASSIFICATION_PASS, classifyLibraryBuildEntries };
