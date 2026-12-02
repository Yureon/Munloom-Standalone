'use strict';

const fs = require('node:fs');
const path = require('node:path');

let exportsCache;

function loadContentWasm() {
  if (exportsCache) return exportsCache;
  const file = path.join(__dirname, '../native/content-block-ranges/content-block-ranges.wasm');
  const module = new WebAssembly.Module(fs.readFileSync(file));
  exportsCache = new WebAssembly.Instance(module).exports;
  return exportsCache;
}

module.exports = { loadContentWasm };
