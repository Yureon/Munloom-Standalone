'use strict';
const assert=require('node:assert/strict');
const p=require('./package.json'), l=require('./package-lock.json');
assert.match(p.dependencies.sharp,/^\d+\.\d+\.\d+$/,'Sharp must be an exact stable version');
assert.equal(l.lockfileVersion,3);assert.deepEqual(l.packages[''].dependencies,p.dependencies);
assert.equal(l.packages['node_modules/sharp'].version,p.dependencies.sharp);
for(const [name,r] of Object.entries(l.packages)){
  if(!name)continue;
  assert(r.version&&/^https:\/\/registry\.npmjs\.org\//.test(r.resolved||'')&&/^sha(512|384|256)-/.test(r.integrity||''),'Unpinned or unverified dependency: '+name);
}
// This project production image uses Debian/glibc; require both actual native
// artifacts for its architecture, rather than relying on npm optional skips.
if(process.platform==='linux'&&['x64','arm64'].includes(process.arch)){
  for(const name of [`@img/sharp-linux-${process.arch}`,`@img/sharp-libvips-linux-${process.arch}`])assert(l.packages['node_modules/'+name], 'Native lock entry missing: '+name);
}
console.log('LOCK_STRUCTURE_OK');
