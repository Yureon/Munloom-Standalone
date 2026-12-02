import { createState } from '/scripts/rebuild/state/app-state.mjs';
import { installUi } from '/scripts/rebuild/features/ui.mjs';
import { installLibraryShelfControlsRuntime, renderLibraryShelfRuntime } from '/scripts/rebuild/features/library-shelf-runtime.mjs';
import { showPromptDialog } from '/scripts/rebuild/features/ui/dialog-prompts.mjs';
window.auditPrompt=()=>{void showPromptDialog({title:'기기 이름 변경',message:'기기 관리 안에서 여는 입력 창',value:'실측 기기'});};
window.auditErrors=[];
window.addEventListener('error',e=>auditErrors.push(e.message));
window.addEventListener('unhandledrejection',e=>auditErrors.push(String(e.reason)));
try {
 const app=window.auditApp={state:createState({profile:'library'}),isLibraryProfile:true,isMobileProfile:false};
 installUi(app);
 const ids=['theme-editor-modal','preprocess-editor-modal','font-modal','custom-css-panel','account-password-modal','site-language-editor-modal','shortcut-panel','device-management-modal','read-data-modal'];
 const keys=['themeEditorOverlay','preprocessEditorOverlay','fontModalOverlay','customCssOverlay','accountPasswordOverlay','siteLanguageEditorOverlay','shortcutOverlay','deviceManagementOverlay','readDataOverlay'];
 window.auditOpen=id=>{for(const key of keys)app.closeLayer(key,null,{force:true});app.openLayer(keys[ids.indexOf(id)]);};
 window.auditShelf=()=>{
  for(const key of keys)app.closeLayer(key,null,{force:true});app.closeLayer('settingsOverlay',null,{force:true});
  document.body.classList.remove('settings-page-active');app.els.settingsPanel.classList.remove('settings-page');
  app.state.libraryShelfItems=Array.from({length:60},(_,i)=>({id:'audit-'+i,name:'뷰포트 실측용 작품 '+(i+1),title:'뷰포트 실측용 작품 '+(i+1),episodeCount:1}));
  app.state.libraryShelfLoadedCount=60;app.state.libraryShelfTotal=60;app.state.libraryShelfLoading=false;app.state.libraryShelfCounts={all:60};
  installLibraryShelfControlsRuntime(app,(target,type,listener,options)=>target?.addEventListener(type,listener,options));
  renderLibraryShelfRuntime(app,app.els.novelList);
 };
 window.auditReady=true;
} catch(e){auditErrors.push(e.stack);window.auditReady=false;}
