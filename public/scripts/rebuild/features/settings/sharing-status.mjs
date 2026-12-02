import { isImageReaderSetting, isImageAppearanceSetting, readerControlEditingType } from '../reader/control-prefs.mjs';
import { SETTINGS_SHARING_POLICY as policy } from '../sync/settings-sharing-policy.mjs';
import { getSettingsSyncScopes, isSettingsSyncEnabled } from '../sync/settings-sync-toggle.mjs';
import { getScopedStorageKey } from '../../core/storage.mjs';
import { isDeviceFontOverrideActive } from './font-resources.mjs';
import { SITE_LANGUAGE_CHANGED_EVENT, setSiteLanguageText, setSiteLanguageAttribute } from './site-language-runtime.mjs';

const common=new Set(policy.common),device=new Set(policy.deviceOnly);
const categories=new Map(Object.entries(policy.scopes).flatMap(([scope,keys])=>keys.map(key=>[key,scope])));
const scopeLabels={font:'글꼴 공유',theme:'테마 공유',reading:'읽기 방식·효과 공유',shortcuts:'키보드 단축키 공유'};
const renderers=new WeakMap();

// This describes routing policy, not whether the latest network write succeeded.
export function describeSettingSharing(keys,{enabled=true,scopes=policy.defaultScopes}={}){
  const shared=keys.map(key=>enabled&&!device.has(key)&&(common.has(key)||scopes[categories.get(key)]===true));
  const state=shared.every(Boolean)&&shared.length?'shared':shared.some(Boolean)?'mixed':'device';
  const reasons=[...new Set(keys.map(key=>device.has(key)||(!common.has(key)&&!categories.has(key))?'항상 기기별':!enabled?'설정 공유 사용':scopeLabels[categories.get(key)]||'기본 공유'))];
  return{state,label:state==='shared'?'기기 간 공유':state==='mixed'?'항목별 적용':'이 기기만',reasons};
}

export function refreshSettingSharingStatus(app,force=false){renderers.get(app)?.(force);}

export function bindSettingSharingStatus(app,{on}){
  const nodes=Array.from(app.els.settingsPanel?.ownerDocument?.querySelectorAll('[data-setting-prefs]')||[]);
  if(app.isLocalLibrary){for(const node of nodes)node.remove();return()=>{};}
  let previous='';
  const render=(force=false)=>{
    const enabled=!app.isLocalLibrary&&isSettingsSyncEnabled(),scopes=getSettingsSyncScopes(),font=isDeviceFontOverrideActive(app.state.prefs),css=app.state.customCssScope||'shared';
    const type=readerControlEditingType(app);
    const signature=JSON.stringify([enabled,scopes,font,css,type]);
    if(!force&&signature===previous)return;
    previous=signature;
    for(const node of nodes){
      let keys=node.dataset.settingPrefs.split(/\s+/).filter(Boolean);
      if(node.dataset.sharingEffective==='font'&&font)keys=['fontFamilyDevice'];
      if(node.dataset.sharingEffective==='css')keys=css==='all'?['customCssShared','customCssDevice']:[css==='device'?'customCssDevice':'customCssShared'];
      if(type==='image' && keys.length && keys.every(key=>isImageAppearanceSetting(key)||(node.closest('#fcontrol-panel')&&isImageReaderSetting(key))))keys=['imageReaderControls'];
      const description=describeSettingSharing(keys,{enabled,scopes});
      const title=description.reasons.join(' · ')+(description.state==='device'&&!description.reasons.includes('항상 기기별')?' OFF':'');
      setSiteLanguageText(node,description.label);
      setSiteLanguageAttribute(node,'title',title);
      if(node.dataset.sharingState!==description.state)node.dataset.sharingState=description.state;
    }
  };
  // Each referenced input retains its label; the badge is an additional description.
  nodes.forEach((node,index)=>{
    if(!node.id)node.id='setting-sharing-status-'+index;
    for(const id of(node.dataset.sharingControls||'').split(/\s+/).filter(Boolean)){
      const control=node.ownerDocument.getElementById(id);if(!control)continue;
      const descriptions=new Set((control.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean));descriptions.add(node.id);control.setAttribute('aria-describedby',[...descriptions].join(' '));
    }
  });
  renderers.set(app,render);render(true);
  on(globalThis,'txt-reader:preference-sync-pending',()=>render());
  on(globalThis,SITE_LANGUAGE_CHANGED_EVENT,()=>render(true));
  on(globalThis,'storage',event=>{if(event.key===null||['settingsSyncEnabled.v900','settingsSyncScopes.v1024','settingsSyncScopes.v901'].some(key=>getScopedStorageKey(key)===event.key))render();});
  return()=>{if(renderers.get(app)===render)renderers.delete(app);};
}
