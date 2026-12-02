import {createState} from '/scripts/rebuild/state/app-state.mjs';
import {installUi} from '/scripts/rebuild/features/ui.mjs';
import * as language from '/scripts/rebuild/features/settings/site-language-runtime.mjs';
import {applyThemeColors} from '/scripts/rebuild/features/settings/appearance-runtime.mjs';
import {bindThemeEditor,renderThemePresets} from '/scripts/rebuild/features/settings/theme-editor.mjs';
import {applyPrefs} from '/scripts/rebuild/features/settings/appearance.mjs';
const libraryTemplate=document.getElementById('library-qa-source');
if(libraryTemplate){for(const panel of libraryTemplate.content.querySelectorAll('[role=dialog]')){let el=panel;while(el.parentElement&&el.parentElement.id!=='app')el=el.parentElement;document.body.append(el);}libraryTemplate.remove();}
const novel={id:'fixture',title:'A very long English title for checking dialog controls and action rows',author:'A long author name',categoryPath:'Library/Fantasy',isVariantGroup:true,isMultiFile:true,episodeCount:120,variants:[{id:'fixture',title:'Current edition',fileName:'Current edition.txt',relation:'canonical'},{id:'other',title:'An older edition with a long descriptive name',fileName:'Older edition.txt',relation:'superseded'}],progressAliases:['fixture','other'],hiddenVariantCount:1};
const candidate={id:'candidate',providerId:'fixture',providerName:'Fixture provider with a long display name',matchScore:.8,data:{title:novel.title,author:novel.author,synopsis:'A sufficiently detailed sample description for the metadata review dialog.',genres:['Fantasy'],tags:['Adventure']},availableFields:['title','author','synopsis','genres','tags']};
const api={putShared:async()=>({ok:true}),libraryAdultPreferences:async()=>({showAdultWorks:true}),novelMetadata:async()=>({novel,applied:null,candidates:[candidate],candidateGroups:[],fields:['title','author','synopsis','genres','tags'],providers:[{id:'fixture',name:'Fixture',enabled:true}],canEdit:true,metadataAvailableForLocale:true}),metadataJobs:async()=>({jobs:[]}),setNovelVariantRepresentative:async()=>({ok:true}),novelVariantCandidates:async()=>({current:novel,candidates:[{...novel,id:'candidate-work',title:'Another work to compare',relation:'duplicate-copy'}],items:[]}),novelShelf:async()=>({items:[novel],total:1}),novelShelfFilterFolders:async()=>({items:[{value:'Library/Fantasy',count:12}],total:1,nextCursor:''})};
window.app={state:createState(),api,reader:{invalidateLayout(){},getViewportAddress:()=>({chunk:1,charIndex:0})}};
app.state.prefs.siteLanguage=new URL(location).searchParams.get('lang')||'en';app.state.prefs.uiFontSize=Number(new URL(location).searchParams.get('font'))||15;
app.state.prefs.themeMode='dark';app.state.libraryNovels=[novel];app.state.novels=[novel];
installUi(app);bindThemeEditor(app,{applyPrefs});renderThemePresets(app);
applyThemeColors({bg:'#16202a',surface:'#213345',text:'#eef4fa',accent:'#8fbded',readerBg:'#142232',readerText:'#e6effa'});
document.documentElement.style.setProperty('--ui-fs',app.state.prefs.uiFontSize+'px');
language.applySiteLanguage(app);language.installSiteLanguageRuntime(app);await language.ensureEnglishMap(app);if(app.state.prefs.siteLanguage!=='en')await language.loadSiteLanguagePacks(app);
const pairs={
 'settings-panel':['settingsOverlay','settingsPanel'],'bookmark-modal':['bookmarkOverlay','bookmarkModal'],'nsearch-panel':['nsearchOverlay','nsearchPanel'],
 'theme-editor-modal':['themeEditorOverlay','themeEditorModal'],'preprocess-editor-modal':['preprocessEditorOverlay','preprocessEditorModal'],'font-modal':['fontModalOverlay','fontModal'],
 'read-data-modal':['readDataOverlay','readDataModal'],'custom-css-panel':['customCssOverlay','customCssPanel'],'devdbg-modal':['devdbgModalOverlay','devdbgModal'],
 'recovery-center-modal':['recoveryCenterOverlay','recoveryCenterModal'],'shortcut-panel':['shortcutOverlay','shortcutPanel'],'device-management-modal':['deviceManagementOverlay','deviceManagementModal'],
 'site-language-editor-modal':['siteLanguageEditorOverlay','siteLanguageEditorModal'],'account-password-modal':['accountPasswordOverlay','accountPasswordModal']
};
let cleanup=()=>{};
window.openFixture=async name=>{
 cleanup();cleanup=()=>{};
 if(name.startsWith('settings:')){
  const [_,tab,sub]=name.split(':');app.openReaderSettings();
  const root=app.els.settingsPanel;
  for(const el of root.querySelectorAll('.sp-tab-panel')){el.classList.toggle('active',el.id===tab);el.hidden=el.id!==tab;}
  for(const el of root.querySelectorAll('.vsp-panel,.vsp-tab-panel')){if(sub){el.classList.toggle('active',el.id===sub);el.hidden=el.id!==sub;}}
  root.dataset.settingsMobileView='detail';for(const d of root.querySelectorAll('details'))d.open=true;cleanup=()=>app.closeLayer('settingsOverlay','settingsPanel',{force:true});return root;
 }
 if(name==='recovery-backup-menu'||name==='recovery-nav-menu'){app.openLayer('recoveryCenterOverlay','recoveryCenterModal');const root=app.els.recoveryCenterModal;for(const d of root.querySelectorAll('details'))d.open=false;const details=root.querySelector(name==='recovery-backup-menu'?'.recovery-center-more':'.recovery-center-nav-more');details.open=true;cleanup=()=>{details.open=false;app.closeLayer('recoveryCenterOverlay','recoveryCenterModal',{force:true});};return details.querySelector('div');}
 if(pairs[name]){const [o,p]=pairs[name];app.openLayer(o,p);if(name==='recovery-center-modal'){for(const d of app.els[p].querySelectorAll('details'))if(!d.className.includes('nav-more')&&!d.classList.contains('recovery-center-more'))d.open=true;}if(name==='read-data-modal'){const {renderReadData}=await import('/scripts/rebuild/features/bookmarks/read-data-modal.mjs');app.state.bookmarks=[{id:'bm',novelId:'fixture',note:'Sample bookmark note',chunk:1,charIndex:0}];renderReadData(app);}cleanup=()=>app.closeLayer(o,p,{force:true});return app.els[p];}
 if(name==='confirm'||name==='prompt'||name==='choice'||name==='copy'){
  const ui=await import('/scripts/rebuild/features/ui/dialog-prompts.mjs');
  const options={title:'저장하지 않은 변경사항',message:'직접 입력한 메타데이터 변경사항이 저장되지 않았습니다.\n\n저장하지 않고 닫을까요?',confirmLabel:'변경 버리고 닫기',cancelLabel:'계속 편집'};
  if(name==='confirm')void ui.showConfirmDialog(options);
  if(name==='prompt')void ui.showPromptDialog({...options,value:novel.title});
  if(name==='copy')void ui.showCopyDialog({...options,text:'A very long line without spaces: '+('example.test/').repeat(30)});
  if(name==='choice')void ui.showChoiceDialog({...options,choices:[{label:'현재 공유 설정을 이 기기로 가져오기',value:'download'},{label:'이 기기 설정을 계정 공유 설정으로 덮어쓰기',value:'upload',primary:true},{label:'기기에서 삭제하고 서버 기록도 삭제',value:'delete',danger:true}]});
  const panel=document.querySelector('[data-ui-dialog-prompts-pass] .ui-dialog-panel');cleanup=()=>(panel?.querySelector('.ui-dialog-btn.secondary:not([hidden])')||panel?.querySelector('.ui-dialog-btn.primary:not([hidden])'))?.click();return panel;
 }
 if(name==='library-metadata') {const {openLibraryMetadataModal}=await import('/scripts/rebuild/features/library-metadata-runtime.mjs');const controller=await openLibraryMetadataModal(app,novel);cleanup=()=>controller.close({force:true});const panel=document.getElementById('library-metadata-modal');for(const d of panel.querySelectorAll('details'))d.open=true;return panel;}
 if(name.startsWith('variant-')){const mode=name.slice(8);if(mode==='representative'){const {openLibraryVariantRepresentativeDialog}=await import('/scripts/rebuild/features/library-variant-representative-dialog.mjs');void openLibraryVariantRepresentativeDialog(app,novel);const panel=document.querySelector('.library-variant-representative-dialog');cleanup=()=>panel?.querySelector('.library-variant-representative-close')?.click();return panel;}
  const {openLibraryVariantGroupDialog}=await import('/scripts/rebuild/features/library-variant-group-dialog.mjs');void openLibraryVariantGroupDialog(app,novel,mode);const panel=document.querySelector('.library-variant-group-dialog');cleanup=()=>panel?.querySelector('.library-variant-group-close')?.click();return panel;
 }
 if(name==='move'){const {chooseLibraryMoveTarget}=await import('/scripts/rebuild/features/library-move-picker.mjs');void chooseLibraryMoveTarget(app,{type:'novel',title:novel.title,novelId:novel.id},{formatFolderPath:v=>v,getCurrentLibraryPath:()=>novel.categoryPath});const panel=document.querySelector('.library-move-picker');cleanup=()=>panel.querySelector('.library-move-picker-cancel').click();return panel;}
 if(name==='folder-filter'){const {chooseLibraryFilterFolders}=await import('/scripts/rebuild/features/library-folder-filter-picker.mjs');void chooseLibraryFilterFolders(app,{},{});const panel=document.querySelector('.library-folder-filter-dialog');cleanup=()=>panel.querySelector('.library-folder-filter-footer button:nth-child(2)')?.click();return panel;}
 if(name==='import-detail'){const {openReadDataImportDetailModal}=await import('/scripts/rebuild/features/bookmarks/read-data-preview-detail-modal.mjs');app.state.readDataImportPreview={details:{bookmarks:{added:[],conflicts:[{key:'fixture-key',label:novel.title,incoming:{note:'A long note'},current:{note:'Existing note'}}],stale:[]}},overrides:{}};openReadDataImportDetailModal(app,'bookmarks');const panel=document.querySelector('.rdm-detail-modal');cleanup=()=>panel.querySelector('.rdm-detail-close').click();return panel;}
 if(name==='coverage'){const {createRecoveryCoverageModalShell}=await import('/scripts/rebuild/features/recovery/search-coverage-modal-renderers.mjs');const {markRecoverySubModalLayer}=await import('/scripts/rebuild/features/recovery/modal-layer.mjs');const ui=createRecoveryCoverageModalShell([],{});document.body.append(ui.overlay);markRecoverySubModalLayer(ui.overlay,ui.modal);cleanup=()=>ui.overlay.remove();return ui.modal;}
 if(name==='cache-novels'){const {openRecoveryCachedNovelsModal}=await import('/scripts/rebuild/features/recovery/cache-actions.mjs');await openRecoveryCachedNovelsModal(app);const panel=document.querySelector('.recovery-novels-modal');cleanup=()=>panel?.parentElement.remove();return panel;}
 if(name==='chapters'){const {createChapterDrawer}=await import('/scripts/rebuild/features/reader/chapter-drawer.mjs');app.state.current={novel,chunk:1,internalChapters:{chapters:[{id:'ep-1',number:1,title:'A long chapter title',fileChar:0}],chunkBounds:[[0,100]]}};const controller=await createChapterDrawer(app,{jump:async()=>{},onPositionJump:()=>{}});controller.open();cleanup=()=>controller.dispose();return document.querySelector('.reader-chapter-drawer');}
 const panel=document.querySelector(name==='owner-login'?'.owner-metadata-login-card':'#'+name);if(!panel)throw Error('Missing panel '+name);
 const ancestors=[];for(let n=panel;n&&n!==document.body;n=n.parentElement){ancestors.push({n,hidden:n.hidden,open:n.classList.contains('open')});n.hidden=false;n.removeAttribute('inert');n.setAttribute('aria-hidden','false');n.classList.add('open');}
 if(name==='settings-adult-tags-panel')panel.setAttribute('role','dialog');
 cleanup=()=>ancestors.forEach(({n,hidden,open})=>{n.hidden=hidden;if(!open)n.classList.remove('open');});return panel;
};
window.modalCases=[...Object.keys(pairs),'settings:viewer-panel','settings:func-panel:fcontrol-panel','settings:func-panel:fstatusbar-panel','settings:debug-panel','chunk-jumper-panel','list-action-sheet','user-tag-dialog','library-trash-dialog','settings-adult-tags-panel','confirm','prompt','choice','copy','library-metadata','variant-representative','variant-merge','variant-candidates','variant-separate','move','folder-filter','import-detail','coverage','cache-novels','chapters','recovery-backup-menu','recovery-nav-menu'];
window.ready=true;
