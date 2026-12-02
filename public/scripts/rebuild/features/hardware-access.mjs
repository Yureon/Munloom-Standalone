import { toast } from './ui/notifications.mjs';
import { normalizeGamepadPrefs } from './settings/gamepad-model.mjs';
import { t, tf, currentSiteLanguage } from './settings/site-language-runtime.mjs';

const keyboardIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M5 9h2m2 0h2m2 0h2m2 0h2M5 12h2m2 0h2m2 0h2m2 0h2M7 16h10"/></svg>';
const gamepadIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M7 7h10c3 0 4 4 4 8 0 3-2 4-4 1l-1-1H8l-1 1c-2 3-4 2-4-1 0-4 1-8 4-8Z"/><path d="M8 9v5m-2.5-2.5h5M16 10h.01M18 12h.01" stroke-linecap="round"/></svg>';

// Browsers do not enumerate keyboards or report keyboard disconnections.
// A trusted, non-IME physical key code confirms input only for this page.
export function confirmsKeyboardInput(event) {
  return event?.isTrusted===true && !event.isComposing && event.keyCode!==229 &&
    !!event.code && !['Unidentified','Process','Dead'].includes(event.key) &&
    !['Unidentified',''].includes(event.code);
}
export function usableGamepadNames(app, state) {
  if(!state?.supported || !state.enabled || !state.connected || state.error || state.hasBindings===false)return [];
  const prefs=normalizeGamepadPrefs(app.state.prefs.gamepad);
  const maps=app.isLibraryProfile?[prefs.libraryMappings,prefs.mappings]:[prefs.mappings];
  if(!maps.some(map=>Object.values(map).some(values=>values.length))&&!Object.values(prefs.deviceProfiles).some(profile=>Object.values(profile.mappings).some(v=>v.length)||Object.values(profile.libraryMappings).some(v=>v.length)))return [];
  return [...new Set((state.names||[]).map(name=>String(name).trim().slice(0,100)||'게임패드'))];
}

export function installHardwareAccess(app, { openSettings, env=globalThis }={}) {
  const doc=env.document,win=env.window||env;
  const buttons=Array.from(doc.querySelectorAll('[data-hardware-quick]'));
  let disposed=false,pending=false,keyboard=false,knownNames=new Set(),signature='';
  const removers=[];
  const on=(target,type,handler,options)=>{target?.addEventListener(type,handler,options);removers.push(()=>target?.removeEventListener(type,handler,options));};
  for(const button of buttons){
    button.setAttribute('data-i18n-skip','');
    button.innerHTML='<span class="hardware-default-icon" aria-hidden="true">'+keyboardIcon+'</span><span class="hardware-device-icons" aria-hidden="true" hidden><span data-hardware-indicator="keyboard" hidden>'+keyboardIcon+'</span><span data-hardware-indicator="gamepad" hidden>'+gamepadIcon+'</span></span>';
    on(button,'click',async()=>{
      if(disposed||pending)return;
      pending=true;button.setAttribute('aria-busy','true');
      try{await openSettings?.();}catch{if(!disposed)toast(app,'error','단축키 설정','설정 화면을 불러오지 못했습니다. 다시 시도해 주세요.');}
      finally{pending=false;button.removeAttribute('aria-busy');}
    });
  }
  function render({announce=true}={}){
    if(disposed||doc.hidden)return;
    const state=app.hardwareInput?.status(),names=usableGamepadNames(app,state),next=new Set(names);
    if(announce)for(const name of next)if(!knownNames.has(name))toast(app,'success','입력 장치',`${name} 연결됨`);
    // A temporary API error or empty bindings may hide readiness without a
    // physical disconnect. Recovery must not produce another connection toast.
    if(!state?.enabled||!state?.connected)knownNames.clear();
    else knownNames=new Set([...knownNames,...next].filter(name=>state.names.includes(name)));
    const nextSignature=JSON.stringify([keyboard,names,currentSiteLanguage()]);
    if(signature===nextSignature)return;signature=nextSignature;
    const label=[t('키보드·게임패드 설정'),...(keyboard?[t('키보드 입력 확인됨')]:[]),...names.map(name=>tf('{v0} 연결됨',{v0:name}))].join(' · ');
    for(const button of buttons){
      button.querySelector('[data-hardware-indicator="keyboard"]').hidden=!keyboard;
      button.querySelector('[data-hardware-indicator="gamepad"]').hidden=!names.length;
      button.querySelector('.hardware-device-icons').hidden=!keyboard&&!names.length;
      button.querySelector('.hardware-default-icon').hidden=keyboard||!!names.length;
      button.classList.toggle('hardware-input-ready',keyboard||!!names.length);
      if(button.getAttribute('title')!==label)button.setAttribute('title',label);
      if(button.getAttribute('aria-label')!==label)button.setAttribute('aria-label',label);
    }
  }
  on(win,'txt-reader:gamepad-status',()=>render());
  on(win,'txt-reader:hardware-prefs',()=>render());
  on(doc,'keydown',event=>{
    if(disposed||doc.hidden||keyboard||!confirmsKeyboardInput(event))return;
    keyboard=true;toast(app,'success','입력 장치','키보드 입력 확인됨');render();
  },{capture:true});
  on(doc,'visibilitychange',()=>{if(!doc.hidden)render();});
  on(win,'pageshow',()=>render());
  on(win,'txt-reader:site-language-catalog-ready',()=>{signature='';render({announce:false});});
  render();
  return ()=>{disposed=true;removers.splice(0).forEach(remove=>remove());};
}
