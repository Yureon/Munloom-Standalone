'use strict';
const fs=require('node:fs'),path=require('node:path');
const fixtures=require('./projection-browser-fixtures.json');
const base=path.resolve(__dirname,'../../public/scripts/rebuild/features/reader');
const plain=fs.readFileSync(path.join(base,'paged-projection-window.mjs'),'utf8').replaceAll('export function','function');
const mixed=fs.readFileSync(path.join(base,'paged-mixed-projection-window.mjs'),'utf8').replaceAll('export function','function');
const surface=fs.readFileSync(path.join(base,'paged-page-surface.mjs'),'utf8').replace(/^import .*;\r?$/gm,'').replaceAll('export function','function').replaceAll('export const','const');
const moduleSource='const classifyPageIllustrationBox=(top,bottom,start,end)=>top>=start&&bottom<=end?"complete":"partial";\n'+plain+'\n'+mixed+'\n'+surface+'\nwindow.createReaderPageSurface=createReaderPageSurface;window.projectPlain=createPlainTextProjectionWindow;window.projectMixed=createMixedIllustrationProjectionWindow;';
const evaluate=(page,source,arg)=>page.evaluate(Function('return ('+source+')')(),arg);
async function mount(page,fixture){
  await page.goto('about:blank');await page.setContent(fixture.html);
  await page.addScriptTag({content:'(()=>{'+moduleSource+'})();'});
  if(fixture.setup)await page.addScriptTag({content:'(()=>{'+fixture.setup+'})();'});
}
module.exports={fixtures,evaluate,mount};
