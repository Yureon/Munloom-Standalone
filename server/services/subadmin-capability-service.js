const TXT_READER_MULTI_SUBADMIN_CAPABILITY_ALLOWLIST_PASS = 'v789-subadmin-capability-allowlist-pass';

const SUBADMIN_OPERATION_ALLOWLIST = Object.freeze(['systemUpdate', 'trashPermanentDelete', 'libraryRefresh', 'systemRestart']);
const SUBADMIN_OPERATION_SET = new Set(SUBADMIN_OPERATION_ALLOWLIST);

function isSubAdminSession(session, accountService) {
  if (!session || session.kind !== 'user') return false;
  if (typeof accountService?.getUserAccessSnapshot === 'function') {
    const current = accountService.getUserAccessSnapshot(session.userId);
    if (!current || current.enabled === false) return false;
  }
  if (accountService && typeof accountService.canUserSubAdmin === 'function') {
    return accountService.canUserSubAdmin(session.userId) === true;
  }
  if (accountService && typeof accountService.getUserAccessSnapshot === 'function') {
    const snapshot = accountService.getUserAccessSnapshot(session.userId);
    if (snapshot && snapshot.appPermissions) return snapshot.appPermissions.subAdmin === true;
  }
  return !!(session.appPermissions && session.appPermissions.subAdmin === true);
}

function hasLibraryManagementPermission(session, accountService, feature = null) {
  return (session?.kind === 'owner' || isSubAdminSession(session, accountService)) && (!feature || require('./feature-permissions').hasFeaturePermission(session,accountService,feature));
}

function hasMetadataEditPermission(session, accountService) {
  if (session?.kind === 'owner') return true;
  if (session?.kind !== 'user' || !accountService) return false;
  const snapshot = typeof accountService.getUserAccessSnapshot === 'function' ? accountService.getUserAccessSnapshot(session.userId) : null;
  if (typeof accountService.getUserAccessSnapshot === 'function' && (!snapshot || snapshot.enabled === false)) return false;
  const permissions = snapshot?.appPermissions || accountService.getUserAppPermissions?.(session.userId) || {};
  return permissions.metadataAccess === true && require('./feature-permissions').allows(permissions,'metadataEdit');
}

function subAdminCapabilitiesForSession(session, accountService) {
  if (!isSubAdminSession(session, accountService)) return [];
  return SUBADMIN_OPERATION_ALLOWLIST.filter(key=>require('./feature-permissions').hasFeaturePermission(session,accountService,key));
}

function hasSubAdminCapability(session, accountService, capability) {
  if (session && session.kind === 'owner') return true;
  const key = String(capability || '');
  return SUBADMIN_OPERATION_SET.has(key) && isSubAdminSession(session, accountService) && require('./feature-permissions').hasFeaturePermission(session,accountService,key);
}

module.exports = {
  TXT_READER_MULTI_SUBADMIN_CAPABILITY_ALLOWLIST_PASS,
  SUBADMIN_OPERATION_ALLOWLIST,
  hasLibraryManagementPermission,
  hasMetadataEditPermission,
  subAdminCapabilitiesForSession,
  hasSubAdminCapability
};
