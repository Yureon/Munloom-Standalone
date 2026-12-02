'use strict';
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const { execFile } = require('node:child_process');
const { atomicWriteFileAsync, durableRemoveAsync } = require('../repositories/json-file-store');
const MAX_INPUT = 8 * 1024 * 1024;
const MAX_OUTPUT = 4 * 1024 * 1024;
function failure(statusCode, code) { return Object.assign(new Error(code), { statusCode, code }); }
function imageFormat(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 12 || bytes.length > MAX_INPUT) return null;
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpeg';
  if (bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'png';
  if (bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP') return 'webp';
  return null;
}
function transcode(bytes, format, executable='convert') {
  // Explicit raster coder, first frame only. Do not pass user filenames, paths or options.
  return new Promise((resolve,reject) => {
    const args=['-limit','thread','1','-limit','memory','192MiB','-limit','map','128MiB','-limit','disk','0','-limit','width','8192','-limit','height','8192','-limit','area','32MP','-limit','time','12','-regard-warnings',`${format}:-[0]`,'-auto-orient','-resize','2560x2560>','-background','#161c24','-alpha','remove','-alpha','off','-colorspace','sRGB','-strip','-quality','85','jpeg:-'];
    const child=execFile(executable,args,{encoding:'buffer',timeout:15000,killSignal:'SIGKILL',maxBuffer:MAX_OUTPUT,windowsHide:true},(err,stdout)=>{
      if(err) return reject(failure(err.code==='ENOENT'?503:400,err.code==='ENOENT'?'login_background_encoder_unavailable':'invalid_login_background'));
      if(imageFormat(stdout)!=='jpeg'||stdout.length>MAX_OUTPUT) return reject(failure(400,'invalid_login_background'));
      resolve(stdout);
    });
    child.stdin.on('error',()=>{}); child.stdin.end(bytes);
  });
}
function createLoginBackgroundService(filePath, { executable='convert' }={}) {
  let busy=false;
  async function read() {
    let handle;
    try {
      handle=await fs.open(filePath,constants.O_RDONLY|constants.O_NOFOLLOW);
      const stat=await handle.stat();
      if(!stat.isFile()||stat.size<12||stat.size>MAX_OUTPUT)throw failure(503,'login_background_unavailable');
      const bytes=await handle.readFile();
      if(imageFormat(bytes)!=='jpeg'||bytes.length>MAX_OUTPUT)throw failure(503,'login_background_unavailable');
      return bytes;
    } catch(err) { if(err.code==='ENOENT')return null; throw err; }
    finally { await handle?.close(); }
  }
  async function status() {
    let handle;
    try {
      handle=await fs.open(filePath,constants.O_RDONLY|constants.O_NOFOLLOW);
      const stat=await handle.stat();
      if(!stat.isFile()||stat.size<12||stat.size>MAX_OUTPUT)throw failure(503,'login_background_unavailable');
      const header=Buffer.alloc(12);const {bytesRead}=await handle.read(header,0,12,0);
      if(bytesRead!==12||imageFormat(header)!=='jpeg')throw failure(503,'login_background_unavailable');
      return {enabled:true};
    } catch(err) {if(err.code==='ENOENT')return {enabled:false};throw err;}
    finally {await handle?.close();}
  }
  async function replace(bytes) {
    if(busy)throw failure(409,'login_background_busy');
    const format=imageFormat(bytes);
    if(!format)throw failure(400,'invalid_login_background');
    busy=true;
    try {const jpeg=await transcode(bytes,format,executable);await atomicWriteFileAsync(filePath,jpeg);return {enabled:true};}
    finally {busy=false;}
  }
  async function remove() {
    if(busy)throw failure(409,'login_background_busy');
    busy=true;
    try {await durableRemoveAsync(filePath);return {enabled:false};}
    finally {busy=false;}
  }
  return {read,status,replace,remove};
}
module.exports={createLoginBackgroundService,imageFormat,MAX_INPUT,MAX_OUTPUT};
