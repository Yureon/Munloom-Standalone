import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]);
const {recoveryAdvice,recoveryMessage}=await import(pathToFileURL(path.join(root,'recovery-message.mjs')).href);
const en=(_ko,en)=>en,ko=(ko)=>ko;
const remote={context:'remote',provider:'google'},sync={context:'sync'},transfer={context:'transfer'};
const cases=[
 [new DOMException('full','QuotaExceededError'),{},/Device storage is insufficient/],
 [Error('Insufficient estimated device storage for remote transfer'),remote,/Device storage is insufficient/],
 [new DOMException('stopped','AbortError'),{},/Completed changes may remain/],
 [Object.assign(Error('busy'),{code:'BACKUP_BUSY'}),sync,/Another backup/],
 [Error('Download in use in another tab'),remote,/Another backup/],
 [Error('Own remote snapshot changed outside this session; stop and review before restarting.'),sync,/Do not force an overwrite/],
 [Error('Remote snapshot conflict; no overwrite attempted again.'),sync,/Review the remote file/],
 [Error('Upload returned no strong ETag. Restart after reviewing the remote file.'),sync,/version verification failure/],
 [Error('Storage must expose a strong ETag for safe sync'),sync,/ETag.*CORS/],
 [Error('Stop the active sync session first'),sync,/Stop it before/],
 [Error('Original file changed. Remove the connection and link it again to avoid using stale reading coordinates.'),{},/without overwriting existing reading positions/],
 [Error('Cloud file changed; refresh the listing'),remote,/Refresh the listing/],
 [Error('Remote file changed or ETag not exposed; refresh the listing'),remote,/version could not be verified/],
 [Error('File permission expired. Reopen it from the connected library.'),{},/grant access/],
 [Error('Temporary file expired. Select it again from the library.'),{},/Select the book again/],
 [Error('Source removed. Return to the library.'),{},/Refresh the library/],
 [Error('Encrypted backup authentication failed'),transfer,/passphrase.*damaged/],
 [Error('Portable backup checksum mismatch'),transfer,/verified copy/],
 [Error('Large OPFS originals exceed the single-file portable backup limit; use split portable backup'),{},/split portable backup/],
 [Error('Download checkpoint data damaged; discard and restart'),remote,/Explicitly discard/],
 [Error('A different download is retained; resume that file or discard it first'),remote,/Resume it or explicitly discard/],
 [Error('Cloud library HTTP 401 (authorization expired; sign in again)'),remote,/same account.*HTTP 401/],
 [Error('Cloud library HTTP 403'),remote,/read permission.*API configuration.*HTTP 403/],
 [Error('Cloud library HTTP 404'),remote,/file ID or path.*HTTP 404/],
 [Error('Remote range rejected (HTTP 412); reopen or use full download'),remote,/Refresh the listing.*HTTP 412/],
 [Error('Dropbox backup HTTP 401'),transfer,/storage credentials.*HTTP 401/],
 [Error('Box backup HTTP 403'),transfer,/permissions required for backup or sync.*HTTP 403/],
 [Error('Storage HTTP 404'),transfer,/file ID or path.*HTTP 404/],
 [Error('Split backup storage HTTP 409'),transfer,/Review the remote file.*HTTP 409/],
 [Error('Cloud split storage HTTP 429'),transfer,/Try again later.*HTTP 429/],
 [Error('Remote range temporarily unavailable (HTTP 503)'),remote,/temporarily unavailable.*HTTP 503/],
 [new DOMException('timeout','TimeoutError'),remote,/timed out/],
 [new TypeError('Failed to fetch'),remote,/HTTPS certificate, CORS, redirects/],
 [Error('Portable restore stopped after 3 source additions. Existing entries are preserved; retry the same backup after resolving the error. full',{cause:new DOMException('full','QuotaExceededError')}),transfer,/Sources added: 3.*Device storage is insufficient/],
 [Error('Restore stopped after 2 source additions; retry the same set. unknown cause'),transfer,/Sources added: 2.*unknown cause/],
];
for(const [error,opts,pattern] of cases){assert.match(recoveryMessage(error,en,opts),pattern,error.message);assert.match(recoveryMessage(error,ko,opts),/[가-힣]/,error.message);}
// Provider-specific legacy guidance and diagnostics still handle unclassified cases.
for(const [error,opts] of [[Error('Remote library HTTP 401'),{context:'remote',provider:'dav-basic'}],[Error('Remote library HTTP 405'),{context:'remote',provider:'dav-bearer'}],[Error('Remote library HTTP 403'),{context:'remote',provider:'s3'}],[Error('Cloud library HTTP 200'),remote],[Error('unrelated HTTP 401 diagnostic'),remote],[new TypeError('local parser bug'),{}]]){assert.equal(recoveryAdvice(error,en,opts),null);assert.equal(recoveryMessage(error,en,opts),error.message);}
// A known provider error must not echo arbitrary response text or credentials.
assert(!recoveryMessage(Error('Cloud library HTTP 401 secret=fixture'),en,remote).includes('secret'));
// Check actual shared display adapter using the built application modules.
const {operationError}=await import(pathToFileURL(path.join(root,'source-ui.mjs')).href);
globalThis.document={documentElement:{dataset:{siteLanguage:'ko'}}};
assert.match(operationError(new DOMException('full','QuotaExceededError')),/저장 공간/);
document.documentElement.dataset.siteLanguage='en';assert.match(operationError(Error('Box backup HTTP 403'),'transfer'),/storage permissions/);
// Confirm wiring at the UI boundary, not the business logic or retry path.
for(const file of ['cloud-ui','portable-backup','portable-sync','remote-backup','remote-split','split-backup','unified-search'])assert.match(fs.readFileSync(path.join(root,file+'.mjs'),'utf8'),/operationError\(e/);
assert.match(fs.readFileSync(path.join(root,'remote-library-ui.mjs'),'utf8'),/canOfferStoredCopy\(e,signal\)/);
console.log(JSON.stringify({pass:'stage141-recovery',bilingualCases:cases.length,legacyFallbacks:6,actualAdapter:true}));
