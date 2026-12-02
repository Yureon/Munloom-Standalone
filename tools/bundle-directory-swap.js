'use strict';
// OverlayFS may reject rename of lower-layer directories (EXDEV). Copy before removing.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
function digestTree(dir,io=fs){const records=[];function walk(rel){for(const e of io.readdirSync(path.join(dir,rel),{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){const n=path.join(rel,e.name);if(e.isDirectory()){records.push([n,'dir']);walk(n);}else if(e.isFile())records.push([n,crypto.createHash('sha256').update(io.readFileSync(path.join(dir,n))).digest('hex')]);else throw Error('Nonregular bundle file: '+n);}}walk('');return JSON.stringify(records);}
module.exports={digestTree};
