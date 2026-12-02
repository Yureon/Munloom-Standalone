'use strict';
const {AsyncLocalStorage}=require('node:async_hooks');const authority=new AsyncLocalStorage();
function assertFileOperationAuthority(){if(authority.getStore()?.()===false)throw Object.assign(new Error('File operation permission revoked.'),{statusCode:403,code:'FILEOPS_PERMISSION_REVOKED'});}
function withFileOperationAuthority(check,operation){return authority.run(check,operation);}
module.exports={assertFileOperationAuthority,withFileOperationAuthority};
