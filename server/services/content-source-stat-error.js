'use strict';

const CONTENT_SOURCE_STAT_ERROR_PASS = 'v844-content-source-stat-error-pass';

function createSourceStatError(error, filePath = '') {
  const sourceCode = String(error && error.code || '');
  let code = 'SOURCE_STAT_FAILED';
  let status = 503;
  if (sourceCode === 'ENOENT') { code = 'SOURCE_NOT_FOUND'; status = 404; }
  else if (sourceCode === 'EACCES' || sourceCode === 'EPERM') { code = 'SOURCE_PERMISSION_DENIED'; status = 403; }
  else if (['EIO','ESTALE','ENODEV','ENXIO','ETIMEDOUT','EHOSTUNREACH','ENETUNREACH','ECONNRESET'].includes(sourceCode)) {
    code = 'SOURCE_IO_UNAVAILABLE';
    status = 503;
  }
  const wrapped = new Error(`source stat failed${sourceCode ? ` (${sourceCode})` : ''}`);
  wrapped.code = code;
  wrapped.status = status;
  wrapped.statusCode = status;
  wrapped.sourceCode = sourceCode;
  wrapped.filePath = String(filePath || '');
  wrapped.cause = error;
  wrapped.pass = CONTENT_SOURCE_STAT_ERROR_PASS;
  return wrapped;
}

module.exports = { CONTENT_SOURCE_STAT_ERROR_PASS, createSourceStatError };
