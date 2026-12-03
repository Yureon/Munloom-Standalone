import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),read=name=>fs.readFileSync(path.join(root,name),'utf8');
const {applyLocalSettingsCapabilities}=await import(pathToFileURL(path.join(root,'scripts/rebuild/features/settings/local-capabilities.mjs')).href);
const nodes=new Map();
function node(id){if(!nodes.has(id))nodes.set(id,{id,hidden:false,inert:false,disabled:false,attrs:{},setAttribute(k,v){this.attrs[k]=v;},matches(){return id.endsWith('-btn');},closest(selector){return node(id+':'+selector);}});return nodes.get(id);}
const panel={dataset:{},querySelector:selector=>node(selector.slice(1))};
applyLocalSettingsCapabilities({isLocalLibrary:false,els:{settingsPanel:panel}});assert.equal(nodes.size,0);
applyLocalSettingsCapabilities({isLocalLibrary:true,els:{settingsPanel:panel}});assert.equal(panel.dataset.standaloneSettings,'true');
for(const id of ['settings-reset-sync-btn','settings-reset-shared-btn','settings-reset-device-btn']){const el=node(id);assert(el.hidden&&el.inert&&el.disabled);assert.equal(el.attrs['aria-hidden'],'true');}
for(const id of ['settings-reset-appearance-btn','settings-reset-controls-btn','settings-reset-all-btn','open-read-data-advanced-btn','open-custom-css-advanced-btn'])assert(!nodes.has(id),id);
const settings=read('fragments/deferred/settings.html');assert(!settings.includes('읽기 위치·북마크·최근 열람은 기기 간 공유됩니다.'));assert(settings.includes('이 브라우저에 저장됩니다.'));assert(settings.includes('<strong>데이터</strong><span>독서 데이터 · 백업</span>'));
const shell=read('standalone-library.mjs'),importer=read('scripts/rebuild/local/import-dialog.mjs'),tools=read('scripts/rebuild/local/library-tools.mjs');assert(!shell.includes('standalone-import-and-read'));assert(!shell.includes('importLocalFile'));assert(importer.includes("id:'standalone-import-and-read'"));assert(importer.includes('quickJob?.abort()'));assert(importer.includes('importLocalFile(file,encoding.value,{signal:job.signal})'));assert(importer.includes('if(active()&&!job.signal.aborted)location.assign'));assert(importer.includes('if(!Object.hasOwn(panels,key))return false'));assert(importer.includes('quickButton.disabled=locked'));assert(tools.includes("importer.open(meter,undefined,{view:'storage'})"));assert(shell.includes('app.standaloneAttachImportActions'));assert(importer.includes('current.releaseStandaloneActions=app.standaloneAttachImportActions?.(importPanel,title)'));assert(importer.includes('releaseStandaloneActions?.()'));assert(!shell.includes('standaloneGeneralImport'));
const {EN}=await import(pathToFileURL(path.join(root,'scripts/rebuild/features/settings/site-language-en.mjs')).href);assert.equal(EN['TXT 추가 후 바로 읽기'],'Import TXT and read');assert.equal(EN['독서 데이터 · 백업'],'Reading data · backups');
console.log(JSON.stringify({pass:'standalone-stage17-ui-policy',settingsCapabilityAdapter:true,serverResetHidden:true,localActionsRetained:true,importOwnerStatic:true,storageRouteStatic:true,englishLabels:true,browserBoot:false}));
