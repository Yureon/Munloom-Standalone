'use strict';
const {hasLibraryManagementPermission} = require('./subadmin-capability-service');
const { authorizeBatchNovelItem } = require('../routes/fileops-routes');

async function metadataFileActions(ctx, { accountService, fileopsService } = {}) {
  if (!hasLibraryManagementPermission(ctx?.session,accountService,'fileDelete')) return { canDeleteFile:false,deleteFileTarget:null };
  const source = ctx?.sourceNovel || ctx?.novel;
  if (!source?.id || !source.singlePath || source.isVirtualEpisodeGroup || !fileopsService) return { canDeleteFile:false, deleteFileTarget:null };
  const owner = ctx.session?.kind === 'owner';
  const mutationAccess = owner ? { deleteFolders:['*'] } : accountService?.getUserFolderMutationAccess?.(ctx.session?.userId) || { deleteFolders:[] };
  try {
    const result = await authorizeBatchNovelItem({ batchMutationAuthorization:{ action:'delete',owner,session:ctx.session,libraryAccess:owner ? {mode:'all',folders:[]} : accountService?.getUserLibraryAccess?.(ctx.session?.userId) || {mode:'none',folders:[]},mutationAccess } },{ novelId:source.id },{ fileopsService });
    if (!result.ok) return { canDeleteFile:false, deleteFileTarget:null };
    return { canDeleteFile:true,deleteFileTarget:{ novelId:String(source.id),name:String(source.fileName || source.title || ''),categoryPath:String(source.categoryPath || '') } };
  } catch { return { canDeleteFile:false,deleteFileTarget:null }; }
}
module.exports = { metadataFileActions };
