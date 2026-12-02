import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { THEME_PRESETS, THEME_PRESET_GROUPS, VISIBLE_THEME_PRESETS } from '../../public/scripts/rebuild/features/settings/theme-presets.mjs';
import { EN } from '../../public/scripts/rebuild/features/settings/site-language-en.mjs';
const require=createRequire(import.meta.url);
const { imageFormat, createLoginBackgroundService, MAX_INPUT }=require('../../server/services/login-background-service');
const { createSiteNoticeService }=require('../../server/services/site-notice-service');
const { isPublicAuthPath }=require('../../server/middleware/auth');
const { spawnSync }=require('node:child_process');
const read=p=>fs.readFileSync(p,'utf8');
const app=read('server/app.js');
assert(app.indexOf("app.get('/api/login-background'")<app.indexOf('app.use(createAuthGate('));
assert(app.includes("app.put('/api/admin/login-background', requireOwnerOnly, requireSameOrigin, requireCsrf,"));
assert(app.includes("express.raw({type:'application/octet-stream',limit:'8mb',inflate:false})"));
assert(app.includes("app.delete('/api/admin/login-background', requireOwnerOnly, requireSameOrigin, requireCsrf"));
for(const method of ['GET','PUT','DELETE']) assert.equal(isPublicAuthPath('/api/admin/login-background',{method}),false);
const login=read('public/login.html'),css=read('public/styles/login.css'),owner=read('public/admin/users.html');
assert(login.includes('data-login-palette="munloom"'));assert(login.includes('id="login-background"'));assert(login.includes('ux=munloom-1'));assert(css.includes('--bg:#161c24')&&css.includes('--accent:#8ea6de'));
assert(owner.includes('data-admin-tab="notice">로그인 페이지 관리'));assert(owner.includes('id="site-notice-form"')&&owner.includes('id="login-background-form"'));
assert.equal(THEME_PRESETS.length,20);assert.equal(VISIBLE_THEME_PRESETS.length,6);assert.equal(new Set(THEME_PRESETS.map(x=>x.id)).size,20);
assert.deepEqual(THEME_PRESET_GROUPS.map(g=>[g.mode,g.ids.length]),[['light',3],['dark',3]]);
const luminance=c=>{const rgb=c.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;};
const contrast=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);
for(const p of VISIBLE_THEME_PRESETS){const c=p.colors;assert(contrast(c.text,c.surface)>=7,p.id+' text');assert(contrast(c.readerText,c.readerBg)>=7,p.id+' reader');assert(contrast(c.accent,c.surface)>=4.5,p.id+' accent');}
const additions=JSON.parse(read('docs/validation/v1222-munloom-ux-language-additions.json'));let labels=0;for(const [id,expected] of Object.entries(additions)){const dict=id==='en'?EN:JSON.parse(read('public/scripts/offline-language/'+id+'.mjs').trim().slice(15,-1)).map;for(const [key,value]of Object.entries(expected)){assert.equal(dict[key],value);labels++;}}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'munloom-login-bg-'));
try{
 const filename=path.join(dir,'login-background.jpg'),service=createLoginBackgroundService(filename),notice=createSiteNoticeService(path.join(dir,'site-notice.json'));
 notice.update({title:'Fixture',body:'Existing notice',enabled:true});const originalNotice=fs.readFileSync(path.join(dir,'site-notice.json'));
 assert.equal(await service.read(),null);assert.deepEqual(await service.status(),{enabled:false});
 for(const bytes of [Buffer.from('<svg onload="alert(1)"/>'),Buffer.alloc(MAX_INPUT+1),Buffer.from('GIF89a1111111111111'),Buffer.from('random data 12345')]) {assert.equal(imageFormat(bytes),null);await assert.rejects(service.replace(bytes),e=>e.statusCode===400);}
 const fake=Buffer.concat([Buffer.from([255,216,255]),Buffer.from('not a JPEG')]);assert.equal(imageFormat(fake),'jpeg');
 const available=spawnSync('convert',['-version'],{stdio:'ignore'}).status===0;
 let formats=0;
 if(available){
  for(const format of ['jpeg','png','webp']){
   const image=spawnSync('convert',['-size','3000x120','xc:#8ea6de',format+':-'],{maxBuffer:MAX_INPUT});assert.equal(image.status,0,String(image.stderr));
   assert.equal(imageFormat(image.stdout),format);assert.deepEqual(await service.replace(image.stdout),{enabled:true});const bytes=await service.read();assert.equal(imageFormat(bytes),'jpeg');
   const size=spawnSync('identify',['-format','%wx%h','jpeg:-'],{input:bytes,encoding:'utf8'});assert.equal(size.status,0,size.stderr);assert.equal(size.stdout,'2560x102');
   assert.deepEqual(await createLoginBackgroundService(filename).read(),bytes);formats++;
  }
  const saved=await service.read();await assert.rejects(service.replace(fake),e=>e.statusCode===400);assert.deepEqual(await service.read(),saved);
  const img=spawnSync('convert',['-size','120x60','xc:#e0e8f8','png:-']).stdout;
  const pending=service.replace(img);await assert.rejects(service.remove(),e=>e.statusCode===409);await pending;
 }else{
  // The host build stage may lack ImageMagick; Docker runtime includes it.
  // Missing encoder must fail closed, not replace existing image bytes.
  await assert.rejects(service.replace(fake),e=>e.statusCode===503);
 }
 assert.deepEqual(await service.remove(),{enabled:false});assert.equal(await service.read(),null);assert.deepEqual(await service.remove(),{enabled:false});assert.deepEqual(fs.readFileSync(path.join(dir,'site-notice.json')),originalNotice);
 console.log(JSON.stringify({pass:'v1222-munloom-login-ux',presets:VISIBLE_THEME_PRESETS.length,legacyRecords:THEME_PRESETS.length-2,translatedLabels:labels,realImageFormats:formats,realEncoderAvailable:available,noticeUnchanged:true,invalidInputRejected:true,routeWiring:true,contrast:true}));
}finally{fs.rmSync(dir,{recursive:true,force:true});}
