'use strict';
const {getSessionTokenFromReq}=require('./auth');const {hasFeaturePermission}=require('../services/feature-permissions');
function featureForRequest(req){const p=req.path||'',method=req.method;
 if(p.startsWith('/library/personal-trash'))return 'personalTrash';
 if(p==='/metadata/move-folders')return method==='POST'?'folderCreate':'fileMove';if(p==='/metadata/move-selection')return 'fileMove';
 if(/\/variant-(representative|merge|separate|exclude|undo)$/.test(p)&&method==='POST')return 'variantEdit';
 if(p.startsWith('/trash')&&!['GET','HEAD'].includes(method))return /permanent-delete/.test(p)||method==='DELETE'?'trashPermanentDelete':'trashRestore';
 if(p==='/folders/rename')return 'folderRename';if(p==='/folders/move')return 'folderMove';if(p==='/folders'&&method==='DELETE')return 'folderDelete';
 if(method==='PATCH'&&/\/rename$/.test(p))return 'fileRename';
 if(!['GET','HEAD'].includes(method)&&/^\/novels\/(?:batch|bulk-jobs)\/(move|delete)$/.test(p))return p.endsWith('/move')?'fileMove':'fileDelete';
 if(method==='PATCH'&&/\/move$/.test(p))return 'fileMove';if(method==='DELETE'&&/^\/novels\/[^/]+(?:\/episodes\/[^/]+)?$/.test(p))return 'fileDelete';return null;
}
function createFeaturePermissionGate({sessionStore,accountService}){return(req,res,next)=>{const key=featureForRequest(req);if(!key)return next();const session=sessionStore?.getSession?.(getSessionTokenFromReq(req));if(!session)return next();if(!hasFeaturePermission(session,accountService,key))return res.status(403).json({ok:false,error:'feature_permission_required',feature:key});require('../services/file-operation-authority').withFileOperationAuthority(()=>hasFeaturePermission(session,accountService,key),next);};}
module.exports={featureForRequest,createFeaturePermissionGate};
