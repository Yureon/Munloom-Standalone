'use strict';
const { AsyncLocalStorage } = require('node:async_hooks');
const authority = new AsyncLocalStorage();

function assertMetadataWriteAuthority() {
  const allowed = authority.getStore();
  if (allowed && allowed() !== true) throw Object.assign(new Error('Metadata permission was revoked. Review permissions before retrying.'), { code:'METADATA_PERMISSION_REVOKED',statusCode:403 });
}
function withMetadataWriteAuthority(allowed, operation) {
  return authority.run(allowed,() => { assertMetadataWriteAuthority(); return operation(); });
}
module.exports = { assertMetadataWriteAuthority,withMetadataWriteAuthority };
