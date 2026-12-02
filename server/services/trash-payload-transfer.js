'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {fsyncDirectoryAsync}=require('../repositories/json-file-store');
const stamp=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':');
const changed=()=>Object.assign(new Error('Trash transfer source changed. The remaining originals were preserved.'),{code:'LIBRARY_TRASH_SOURCE_CHANGED',statusCode:409});
async function digest(file) { const hash=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(file))hash.update(chunk);return hash.digest('hex'); }

// The usual same-volume move is still a single rename. EXDEV uses bounded-memory,
// verified copies; only the verified source entries may subsequently be removed.
async function transferTrashPayload(source,destination,{validate=async()=>{},signal=null}={}) {
  await validate();
  try {await fs.promises.rename(source,destination);return;}
  catch(error){if(error.code!=='EXDEV')throw error;}
  const temporary=destination+'.transfer-'+crypto.randomUUID(), records=[];
  let published=false,removed=0;
  const checkAbort=()=>{if(signal?.aborted)throw Object.assign(new Error('Trash transfer cancelled.'),{code:'FILEOPS_REQUEST_ABORTED',statusCode:499});};
  async function copy(from,to,relative='') {
    checkAbort();if(records.length>=250000)throw Object.assign(new Error('Trash transfer contains too many entries.'),{statusCode:413,code:'LIBRARY_TRASH_TRANSFER_LIMIT'});
    const stat=await fs.promises.lstat(from);
    if(stat.isSymbolicLink()||!stat.isFile()&&!stat.isDirectory())throw Object.assign(new Error('Trash transfer does not follow symbolic links or special files.'),{code:'LIBRARY_TRASH_TRANSFER_UNSAFE',statusCode:409});
    const record={relative,stamp:stamp(stat),directory:stat.isDirectory(),dev:stat.dev,ino:stat.ino,mode:stat.mode,atime:stat.atime,mtime:stat.mtime};records.push(record);
    if(record.directory){
      record.names=(await fs.promises.readdir(from)).sort();await fs.promises.mkdir(to,{mode:0o700});
      for(const name of record.names)await copy(path.join(from,name),path.join(to,name),path.join(relative,name));
      await fsyncDirectoryAsync(to);
    }else{
      let input,output;
      try{
        input=await fs.promises.open(from,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
        if(stamp(await input.stat())!==record.stamp)throw changed();
        output=await fs.promises.open(to,'wx',stat.mode&0o777);
        const hash=crypto.createHash('sha256');
        const buffer=Buffer.allocUnsafe(64*1024);let position=0;
        while(position<stat.size){
          checkAbort();const {bytesRead}=await input.read(buffer,0,Math.min(buffer.length,stat.size-position),position);
          if(!bytesRead)throw changed();hash.update(buffer.subarray(0,bytesRead));
          let written=0;while(written<bytesRead){const result=await output.write(buffer,written,bytesRead-written,position+written);if(!result.bytesWritten)throw new Error('Trash copy made no progress.');written+=result.bytesWritten;}
          position+=bytesRead;
        }
        await output.sync();
        if(stamp(await input.stat())!==record.stamp||stamp(await fs.promises.lstat(from))!==record.stamp)throw changed();
        if(hash.digest('hex')!==await digest(to))throw Object.assign(new Error('Trash copy verification failed.'),{code:'LIBRARY_TRASH_COPY_MISMATCH',statusCode:503});
        await fs.promises.utimes(to,stat.atime,stat.mtime);await output.sync();
      }finally{await input?.close().catch(()=>{});await output?.close().catch(()=>{});}
    }
  }
  try{
    await copy(source,temporary);
    checkAbort();await validate();
    for(const record of records){
      const current=path.join(source,record.relative);
      if(stamp(await fs.promises.lstat(current))!==record.stamp)throw changed();
      if(record.directory&&JSON.stringify((await fs.promises.readdir(current)).sort())!==JSON.stringify(record.names))throw changed();
    }
    if(await fs.promises.lstat(destination).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;}))throw Object.assign(new Error('Target already exists'),{code:'EEXIST'});
    await fs.promises.rename(temporary,destination);published=true;await fsyncDirectoryAsync(path.dirname(destination));
    for(const record of records.filter(row=>!row.directory)){
      checkAbort();const current=path.join(source,record.relative);
      if(stamp(await fs.promises.lstat(current))!==record.stamp)throw changed();
      await fs.promises.unlink(current);removed++;
    }
    for(const record of records.filter(row=>row.directory).reverse()){
      const current=path.join(source,record.relative),stat=await fs.promises.lstat(current);
      if(stat.isSymbolicLink()||stat.dev!==record.dev||stat.ino!==record.ino)throw changed();
      // rmdir refuses any newly arrived/unverified files. Never recursively erase originals.
      await fs.promises.rmdir(current);removed++;
    }
    for(const record of records.filter(row=>row.directory).reverse()){
      const copied=path.join(destination,record.relative);await fs.promises.chmod(copied,record.mode&0o777);await fs.promises.utimes(copied,record.atime,record.mtime);await fsyncDirectoryAsync(copied);
    }
    await fsyncDirectoryAsync(path.dirname(source));
  }catch(error){
    if(removed){throw Object.assign(error,{operationApplied:true,fileOperationApplied:true,recoveryRequired:true,code:'LIBRARY_TRASH_TRANSFER_PARTIAL',statusCode:503});}
    await fs.promises.rm(published?destination:temporary,{recursive:true,force:true}).catch(()=>{});
    throw error;
  }
}
module.exports={transferTrashPayload};
