// Only show controls that can actually affect a local TXT reader. Server
// administration/account operations cannot be fulfilled by LocalReaderApi.
export const LOCAL_SETTINGS_CAPABILITIES_PASS='v1126-local-settings-capabilities';
export function applyLocalSettingsCapabilities(app){
  if(!app?.isLocalLibrary)return;
  const root=app.els.settingsPanel||document;
  const hide=(id,ancestor=null)=>{
    const node=root.querySelector?.('#'+id)||document.getElementById(id);
    if(!node)return;
    const target=ancestor?node.closest(ancestor)||node:node;
    target.hidden=true;
    target.inert=true;
    target.setAttribute('aria-hidden','true');
    if(node.matches?.('button,input,select'))node.disabled=true;
  };
  // Preprocessing happens in the server's content API. The local adapter
  // returns original TXT ranges and cannot promise equivalent offsets.
  hide('open-preprocess-editor-btn','.sp-section');
  // Local TXT+illustrations and CBZ/ZIP now use the same reader image path.
  // The reader scope handles text-only controls; do not hide image sizing.
  for(const id of ['settings-server-restart-btn','settings-library-refresh-btn',
      'open-account-password-modal-btn'])
    hide(id,'.data-adv-card');
  hide('open-device-management-btn','.data-adv-group');
  hide('open-device-management-advanced-btn','.advanced-management-card');
  hide('settings-logout-btn','.settings-bottom-action-card');
  hide('settings-pending-sync-bar','.data-adv-group');
  hide('reader-offline-prepare-btn','#reader-offline-card');
  hide('settings-reset-preprocess-btn');
}
