'use strict';

let activeBuild = '';
let pendingBuild = '';
let packageBuild = '';

function normalizeBuild(value) {
  const build = String(value || '').trim();
  return /^rebuild-v\d+$/.test(build) ? build : '';
}

function configureReleaseRuntimeContext(snapshot = {}) {
  activeBuild = normalizeBuild(snapshot.activeBuild) || activeBuild;
  pendingBuild = normalizeBuild(snapshot.pendingBuild);
  packageBuild = normalizeBuild(snapshot.packageBuild) || packageBuild;
  return getReleaseRuntimeContext();
}

function getReleaseRuntimeContext() {
  return { activeBuild, pendingBuild, packageBuild };
}

function getActiveBuild(fallback = '') {
  return activeBuild || normalizeBuild(fallback) || packageBuild || '';
}

function isServableBuild(build) {
  const normalized = normalizeBuild(build);
  return !!(normalized && (normalized === activeBuild || normalized === pendingBuild));
}

module.exports = {
  configureReleaseRuntimeContext,
  getReleaseRuntimeContext,
  getActiveBuild,
  isServableBuild,
  normalizeBuild
};
