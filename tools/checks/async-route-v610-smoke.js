#!/usr/bin/env node
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..', '..');

function checkRouteSources() {
  const routeDir = path.join(root, 'server', 'routes');
  const routeFiles = fs.readdirSync(routeDir).filter(name => name.endsWith('-routes.js'));
  for (const name of routeFiles) {
    const source = fs.readFileSync(path.join(routeDir, name), 'utf8');
    const inherited = { 'metadata-move-routes.js':['metadata-routes.js','registerMetadataMoveRoutes'], 'personal-trash-routes.js':['novels-routes.js','registerPersonalTrashRoutes'], 'txt-batch-download-routes.js':['txt-download-routes.js','registerTxtBatchDownloadRoutes'] }[name];
    if (inherited) {
      const [parentName,register] = inherited;
      assert(new RegExp('function\\s+'+register+'\\(\\{\\s*router,').test(source), `${name} must accept the inherited router`);
      const parent=fs.readFileSync(path.join(routeDir,parentName),'utf8');
      assert(parent.includes('createAsyncSafeRouter()') && new RegExp(register+"\\(\\{\\s*router,").test(parent), `${name} must inherit the safe parent router`);
    } else assert.ok(source.includes('createAsyncSafeRouter()'), `${name} bypasses the async-safe router contract`);
    assert.ok(!/express\s*\.\s*Router\s*\(/.test(source), `${name} still constructs a raw Express 4 router`);
  }

  const appSource = fs.readFileSync(path.join(root,'server/app.js'),'utf8');
  for (const [file,factory,register] of [
    ['illustrated-preset-routes','createIllustratedPresetRouter','register'],
    ['txt-download-routes','createTxtDownloadAdminRouter','registerTxtDownloadAdminRoutes'],
    ['opds-routes','createOpdsTokenRouter','registerOpdsTokenRoutes']
  ]) {
    const source=fs.readFileSync(path.join(routeDir,file+'.js'),'utf8');
    assert(appSource.includes(`app.use(require('./routes/${file}').${factory}(`), `${file} safe router must be mounted in production`);
    const body=source.split(`function ${factory}(`)[1];
    assert(body && body.includes('const router') && body.includes('createAsyncSafeRouter()') && body.includes(`${register}({...options,app:router})`), `${factory} must pass the safe router to registration`);
  }
  const novels = fs.readFileSync(path.join(routeDir,'novels-routes.js'),'utf8');
  assert(/registerTxtDownloadRoutes\(\{\s*router,/.test(novels),'TXT download routes must inherit the novels router');
  assert(novels.includes("require('./opds-routes').createOpdsRouter("),'OPDS feed must use its own safe router');
  return routeFiles.length;
}

async function main() {
  const routeCount = checkRouteSources();
  if (process.argv.includes('--static-only')) {
    console.log(JSON.stringify({pass:'v610-async-route-source-contract',routes:routeCount,http:false}));
    return;
  }
  const express = require('express');
  const { createAsyncSafeRouter, createApiErrorMiddleware } = require('../../server/utils/async-route');
  const app = express();
  const router = createAsyncSafeRouter();
  router.get('/reject', async () => {
    const error = new Error('safe client detail');
    error.statusCode = 418;
    error.code = 'async_route_probe';
    throw error;
  });
  router.get('/explode', async () => { throw new Error('secret server detail'); });
  router.param('probe', async (req, res, next, value, name) => {
    assert.strictEqual(name, 'probe');
    if (value === 'reject') throw Object.assign(new Error('param rejected'), {statusCode:422,code:'param_probe'});
    req.probe = value;
    next();
  });
  router.get('/param/:probe', (req,res) => res.json({value:req.probe}));
  const {createIllustratedPresetRouter}=require('../../server/routes/illustrated-preset-routes');
  app.use(createIllustratedPresetRouter({
    requireOwnerOnly:(_req,_res,next)=>next(), requireSameOrigin:(_req,_res,next)=>next(), requireCsrf:(_req,_res,next)=>next(),
    setNoStore(){},registry:{snapshot(){throw new Error('private preset error');}}
  }));
  app.use('/api', router);
  let forwardedErrors=0;
  app.use('/api',(error,req,res,next)=>{forwardedErrors++;next(error);});
  app.use('/api', createApiErrorMiddleware({ logger:{ error() {} } }));
  const server = await new Promise(resolve => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const clientResponse = await fetch(`${base}/api/reject`);
    const clientBody = await clientResponse.json();
    assert.strictEqual(clientResponse.status, 418);
    assert.strictEqual(clientBody.error, 'async_route_probe');
    assert.strictEqual(clientBody.message, 'safe client detail');

    const serverResponse = await fetch(`${base}/api/explode`);
    const serverBody = await serverResponse.json();
    assert.strictEqual(serverResponse.status, 500);
    assert.strictEqual(serverBody.error, 'internal_server_error');
    assert.strictEqual(serverBody.message, 'Internal server error.');
    const paramResponse=await fetch(`${base}/api/param/value-42`);
    assert.deepStrictEqual(await paramResponse.json(),{value:'value-42'});
    const rejectedParam=await fetch(`${base}/api/param/reject`);
    assert.strictEqual(rejectedParam.status,422);
    assert.strictEqual((await rejectedParam.json()).error,'param_probe');
    const preset=await fetch(`${base}/api/admin/illustrated-presets`);
    assert.strictEqual(preset.status,500);
    assert.strictEqual((await preset.json()).message,'Internal server error.');
    await new Promise(resolve=>setImmediate(resolve));
    assert.strictEqual(forwardedErrors,4,'Every rejected handler must forward exactly once');
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
  console.log(JSON.stringify({ pass:'v610-async-route-error-pass', routes:routeCount }));
}

main().catch(error => { console.error(error); process.exit(1); });
