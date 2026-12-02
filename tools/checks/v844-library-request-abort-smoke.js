#!/usr/bin/env node
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('node:events');
const { createNovelsContentRouteHandlers } = require('../../server/routes/novels-content-route-handlers');
const { createRequestAbortContext, isAbortError } = require('../../server/utils/novels-route-http-utils');
const { createLibraryService, LIBRARY_REQUEST_ABORT_PASS } = require('../../server/services/library-service');
const { findNovelForRequest } = require('../../server/services/library-request-access');

async function run() {
  assert.equal(LIBRARY_REQUEST_ABORT_PASS, 'v844-library-request-abort-pass');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'txt-reader-v844-library-abort-'));
  try {
    fs.writeFileSync(path.join(tmp, 'sample.txt'), 'hello');
    const service = createLibraryService({
      libraryPath:tmp,
      encodeStableId:value => Buffer.from(String(value)).toString('base64url'),
      libraryRequestColdWaitMs:5000,
      catalogCachePath:''
    });
    const controller = new AbortController();
    const pending = service.getLibraryCachedForRequestAsync({ signal:controller.signal, waitMs:5000 });
    controller.abort();
    await assert.rejects(() => pending, error => error?.name === 'AbortError' && error?.code === 'ABORT_ERR' && error?.pass === LIBRARY_REQUEST_ABORT_PASS);
    const library = await service.getLibraryCachedForRequestAsync({ waitMs:5000 });
    assert(Array.isArray(library), 'shared cold build must remain usable after one waiter aborts');
    assert(service.getCacheStatus().metrics.requestColdAborts >= 1, 'aborted cold waiter must be observable');

    const preAborted = new AbortController();
    preAborted.abort();
    await assert.rejects(() => service.getNovelByIdCachedAsync('missing', { signal:preAborted.signal }), error => error?.code === 'ABORT_ERR');

    let forwardedSignal = null;
    const signal = new AbortController().signal;
    await findNovelForRequest({
      async getNovelByIdCachedAsync(id, options) { forwardedSignal = options?.signal; return { id }; }
    }, 'novel-1', { signal });
    assert.equal(forwardedSignal, signal, 'request adapter must forward AbortSignal to targeted lookup');
  } finally {
    fs.rmSync(tmp, { recursive:true, force:true });
  }

  const root = path.resolve(__dirname, '../..');
  const routes = fs.readFileSync(path.join(root, 'server/routes/novels-routes.js'), 'utf8');
  assert(/getNovelByIdCachedAsync\(\s*novelId\s*,\s*options\s*\)/.test(routes), 'authorized targeted lookup must forward request options');
  assert(isAbortError({code:'ABORT_ERR'}), 'route abort classifier must recognize library abort errors');
  const routeCases = [];
  for (const name of ['content', 'episodeContent', 'chapters']) {
    for (const phase of ['normal', 'lookup-aborted', 'lookup-close', 'body-close']) {
      const req = Object.assign(new EventEmitter(), {params:{novelId:'novel-1',episodeId:'ep-1'},query:{},headers:{}});
      const res = Object.assign(new EventEmitter(), {writableEnded:false,setHeader(){}});
      const novel = {id:'novel-1',title:'sample',singlePath:'sample.txt',isMultiFile:name==='episodeContent',episodes:[{id:'ep-1',title:'episode',path:'episode.txt'}]};
      let contextSignal, lookupSignal, bodySignal, lookups=0, reads=0, responses=0, errors=0;
      const interrupt = (event, signal) => {
        const target = event==='aborted' ? req : res;
        target.emit(event);
        signal.throwIfAborted();
        assert.fail('request cancellation did not reach active operation');
      };
      const read = async options => {
        reads++;
        bodySignal=options?.signal;
        assert.strictEqual(bodySignal,contextSignal,'body must receive the same request AbortSignal');
        if(phase==='body-close') interrupt('close',bodySignal);
        return {content:'sample',start:0,end:6,currentChunk:1,totalChunks:1,textHash:'hash'};
      };
      const handlers=createNovelsContentRouteHandlers({
        setNoStore(){},libraryPath:os.tmpdir(),libraryService:{},
        createRequestAbortContext(q,r){const context=createRequestAbortContext(q,r);contextSignal=context.signal;return context;},
        async getAuthorizedNovelForRead(q,r,id,options){
          lookups++;
          assert.strictEqual(q,req);assert.strictEqual(r,res);assert.equal(id,'novel-1');
          lookupSignal=options?.signal;
          assert(lookupSignal instanceof AbortSignal,'lookup must receive an AbortSignal');
          assert.strictEqual(lookupSignal,contextSignal,'lookup must receive the actual request AbortSignal');
          if(phase==='lookup-aborted')interrupt('aborted',lookupSignal);
          if(phase==='lookup-close')interrupt('close',lookupSignal);
          return {novel,auth:{access:{mode:'all'}}};
        },
        contentService:{parsePreprocessOptionsFromQuery:()=>({}),serializePreprocessOptions:()=>'',
          getContentChunkAsync:(_file,_prefs,_idx,opts)=>read(opts),
          getInternalChapterIndexAsync:(_file,_prefs,opts)=>read(opts)},
        isSearchScanRequest:()=>false,buildWeakEtag:()=>'',buildContentChunkEtag:()=>'',isAbortError,
        sendConditionalContentJson(q,r,body){assert.strictEqual(q,req);assert.strictEqual(r,res);assert.equal(body.content,'sample');responses++;r.writableEnded=true;r.emit('close');},
        sendRouteError(_r,error){errors++;throw error;}
      });
      await handlers[name](req,res);
      assert.equal(lookups,1);
      assert.equal(reads,phase.startsWith('lookup-')?0:1,'cancelled lookup must not start content work');
      assert.equal(responses,phase==='normal'?1:0,'cancelled request must not publish a response');
      assert.equal(errors,0);
      assert.equal(contextSignal.aborted,phase!=='normal','normal completion must not abort');
      assert.equal(req.listenerCount('aborted'),0,'request listener must be cleaned up');
      assert.equal(res.listenerCount('close'),0,'response listener must be cleaned up');
      routeCases.push(`${name}:${phase}`);
    }
  }
  return { pass:'v844-library-request-abort-smoke-pass',routeCases,sharedColdBuild:true,targetedLookup:true,actualRouteSignals:true };
}

run().then(result => console.log(JSON.stringify(result))).catch(error => { console.error(error); process.exit(1); });
