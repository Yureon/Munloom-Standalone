// Windows test adapter: FlushFileBuffers needs a writable descriptor.
// Reopen only read-only files for the same real flush; never suppress errors.
const fs=require('node:fs');
const open=fs.openSync,close=fs.closeSync,flush=fs.fsyncSync,files=new Map();
fs.openSync=function(file,flags,...rest){const fd=open.call(fs,file,flags,...rest);files.set(fd,{file,flags});return fd;};
fs.closeSync=function(fd){files.delete(fd);return close.call(fs,fd);};
fs.fsyncSync=function(fd){try{return flush.call(fs,fd);}catch(error){const item=files.get(fd);if(process.platform!=='win32'||error.code!=='EPERM'||item?.flags!=='r')throw error;const writeFd=open.call(fs,item.file,'r+');try{return flush.call(fs,writeFd);}finally{close.call(fs,writeFd);}}};
// Adapt legacy test code that passes URL.pathname into path.resolve on Windows.
const path=require('node:path'),resolve=path.resolve;
path.resolve=(...args)=>resolve(...args.map(v=>typeof v==='string'&&/^\/[A-Za-z]:\//.test(v)?v.slice(1):v));
