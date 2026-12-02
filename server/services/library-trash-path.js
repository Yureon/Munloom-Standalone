'use strict';
const path = require('node:path');
const DEFAULT_TRASH_DIRNAME = '.txt-reader-trash';
const within = (root, target) => { const rel=path.relative(path.resolve(root),path.resolve(target));return rel===''||rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel); };
function resolveTrashRoot(libraryRoot, configured = process.env.LIBRARY_TRASH_PATH) {
  const library=path.resolve(libraryRoot), value=String(configured || '').trim();
  const resolved=value ? path.resolve(library,value) : path.join(library,DEFAULT_TRASH_DIRNAME);
  if(value.includes('\0') || within(resolved,library))throw Object.assign(new Error('LIBRARY_TRASH_PATH cannot be the library root or its parent.'),{code:'LIBRARY_TRASH_PATH_INVALID',statusCode:400});
  return resolved;
}
module.exports={resolveTrashRoot,within,DEFAULT_TRASH_DIRNAME};
