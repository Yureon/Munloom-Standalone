'use strict';
const fs=require('fs');
const path=require('path');
const crypto=require('crypto');
const {createInternalChapterParser,normalizeChapterPattern,MAX_CHAPTERS,CHAPTER_PARSER_REVISION}=require('./internal-chapter-parser');
const VERSION=1,MAX_DISK_BYTES=20*1024*1024;
const abortError=()=>Object.assign(new Error('Chapter indexing aborted'),{name:'AbortError',code:'ABORT_ERR'});
function createInternalChapterService({contentService,cacheDir}={}) {
  const hot=new Map(),inflight=new Map();let active=0,hotBytes=0;
  const check=signal=>{if(signal?.aborted)throw abortError();};
  function valid(index,entry,signature) {
    if (index?.version!==VERSION || index.parserRevision!==CHAPTER_PARSER_REVISION || index.contentHash!==entry.textHash || index.preprocessSignature!==signature || index.totalChars!==contentService.getTotalChars(entry) || !Array.isArray(index.chapters) || index.chapters.length>MAX_CHAPTERS) return false;
    if(JSON.stringify(index.chunkBounds)!==JSON.stringify(entry.chunkBounds))return false;
    let end=0;
    return index.chapters.every(chapter=>Number.isSafeInteger(chapter.number) && chapter.number>=0 && typeof chapter.title==='string' && chapter.title.length<=240 && Number.isSafeInteger(chapter.start) && Number.isSafeInteger(chapter.end) && chapter.start>=end && chapter.end>chapter.start && chapter.end<=index.totalChars && ((end=chapter.end),true));
  }
  async function build(filePath,prefs,signal,rebuild,pattern) {
    const entry=await contentService.getCachedFileEntryAsync(filePath,prefs,{signal});check(signal);
    const signature=contentService.serializePreprocessOptions(prefs);
    const key=crypto.createHash('sha256').update(`${VERSION}\0${entry.textHash}\0${entry.statSig}\0${signature}\0${filePath}\0${pattern}`).digest('hex');
    if (!rebuild && hot.has(key)) {const hit=hot.get(key);hot.delete(key);hot.set(key,hit);return hit.index;}
    const diskKey=crypto.createHash('sha256').update(`${VERSION}\0${signature}\0${filePath}`).digest('hex');
    const disk=cacheDir&&!pattern?path.join(cacheDir,diskKey.slice(0,2),diskKey+'.json'):null;
    if (disk && !rebuild) try {
      const stat=await fs.promises.lstat(disk);
      if (stat.isFile() && !stat.isSymbolicLink() && stat.size<=MAX_DISK_BYTES) {
        const index=JSON.parse(await fs.promises.readFile(disk,'utf8'));check(signal);
        if (valid(index,entry,signature)) {remember(key,index);return index;}
      }
    } catch(error) {if(error.name==='AbortError')throw error;}
    const parser=createInternalChapterParser(pattern),chunks=contentService.getTotalChunks(entry);
    const scan=async fileHandle=>{
      for(let chunk=1;chunk<=chunks;chunk++) {
        check(signal);const part=await contentService.getChunkByLineAsync(entry,chunk,{signal,fileHandle});
        parser.append(part.content);await new Promise(resolve=>setImmediate(resolve));
      }
    };
    if (typeof contentService.withCachedFileHandle==='function') await contentService.withCachedFileHandle(entry,scan);else await scan(null);
    check(signal);const result=parser.finish();
    const index={version:VERSION,parserRevision:CHAPTER_PARSER_REVISION,pass:'v931-internal-chapter-index-pass',contentHash:entry.textHash,preprocessSignature:signature,chapterPattern:pattern,
      totalChars:result.totalChars,totalChunks:chunks,chunkBounds:entry.chunkBounds,chapters:result.chapters,truncated:result.truncated};
    if (disk) {
      let tmp='';
      try {
        const data=JSON.stringify(index);if(Buffer.byteLength(data)<=MAX_DISK_BYTES) {
          await fs.promises.mkdir(path.dirname(disk),{recursive:true});
          tmp=disk+`.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
          await fs.promises.writeFile(tmp,data,{mode:0o600,flag:'wx'});check(signal);await fs.promises.rename(tmp,disk);tmp='';
        }
      } catch(error) {if(error.name==='AbortError')throw error;}
      finally {if(tmp)await fs.promises.unlink(tmp).catch(()=>{});}
    }
    remember(key,index);return index;
  }
  function remember(key,index) {
    const bytes=Buffer.byteLength(JSON.stringify(index));if(bytes>8*1024*1024)return;
    hotBytes-=hot.get(key)?.bytes || 0;hot.delete(key);hot.set(key,{index,bytes});hotBytes+=bytes;
    while(hot.size>8 || hotBytes>8*1024*1024){const oldest=hot.keys().next().value;hotBytes-=hot.get(oldest).bytes;hot.delete(oldest);}
  }
  function get(filePath,prefs,{signal,rebuild=false,chapterPattern=''}={}) {
    check(signal);
    const pattern=normalizeChapterPattern(chapterPattern);
    const identity=`${filePath}\0${contentService.serializePreprocessOptions(prefs)}\0${rebuild?'rebuild':'read'}\0${pattern}`;
    let task=inflight.get(identity);if(task?.controller.signal.aborted)task=null;
    if (!task) {
      if (active>=2) throw Object.assign(new Error('Chapter index busy'),{code:'CONTENT_WORKER_QUEUE_FULL',statusCode:503,retryAfterSeconds:1});
      task={controller:new AbortController(),waiters:0};active++;
      task.promise=Promise.resolve().then(()=>build(filePath,prefs,task.controller.signal,rebuild,pattern)).finally(()=>{active--;if(inflight.get(identity)===task)inflight.delete(identity);});
      task.promise.catch(()=>{});inflight.set(identity,task);
    }
    task.waiters++;
    return new Promise((resolve,reject)=>{
      let done=false;
      const finish=(fn,value)=>{if(done)return;done=true;signal?.removeEventListener('abort',abort);task.waiters--;if(!task.waiters)task.controller.abort();fn(value);};
      const abort=()=>finish(reject,abortError());signal?.addEventListener('abort',abort,{once:true});
      if(signal?.aborted)abort();
      task.promise.then(value=>finish(resolve,value),error=>finish(reject,error));
    });
  }
  return {get};
}
module.exports={createInternalChapterService};
