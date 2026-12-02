// The embedded local tab must not fetch an independently cached HTML page.
// Server-library and local-library documents can be on different build generations.
// Keep the embedded DOM contract alongside the local-library controller.
export function createEmbeddedLocalLibrary(){
 const section=document.createElement('section');
 section.id='local-library';
 section.className='local-library local-library-unified';
 section.setAttribute('aria-label','이 기기의 로컬 서재');
 section.innerHTML=`
  
  <section class="local-import" id="local-drop-zone" aria-label="로컬 파일 가져오기"><div class="local-import-copy"><h2>TXT 가져오기</h2><p>파일을 끌어다 놓거나 폴더째 추가하세요. 파일은 서버로 전송되지 않습니다.</p></div><label class="encoding-label">문자 인코딩 <select id="local-encoding"><option value="auto">자동 감지</option><option value="utf-8">UTF-8</option><option value="euc-kr">CP949 / EUC-KR</option><option value="utf-16le">UTF-16 LE</option><option value="utf-16be">UTF-16 BE</option></select></label><div class="local-import-actions"><button type="button" id="local-add-files" class="local-add-files">TXT 추가</button><button type="button" id="local-add-folder" class="local-add-folder">폴더 추가</button></div><input id="local-files" type="file" accept=".txt,text/plain" multiple hidden><input id="local-folder-files" type="file" accept=".txt,text/plain" webkitdirectory directory multiple hidden><p class="local-import-hint">브라우저의 실제 저장 공간 한도 내에서 보관 · 동일 본문 중복 제외</p></section>
  <div id="local-message" role="status" aria-live="polite"></div>
  <section class="local-shelf" aria-label="저장된 로컬 작품"><div class="shelf-toolbar"><div><h2>내 로컬 작품 <span id="local-count"></span></h2><p id="local-storage"></p><p id="local-quota" role="status">브라우저 저장 공간 확인 중…</p><button id="local-persist" type="button" class="local-persist" hidden>저장 데이터 보호 요청</button></div><label class="local-search"><span class="sr-only">작품 검색</span><input id="local-query" type="search" placeholder="로컬 작품 검색" autocomplete="off"></label></div><div class="local-shelf-controls"><div class="local-scope-tabs" role="tablist" aria-label="로컬 작품 분류"><button type="button" class="local-scope active" role="tab" aria-selected="true" data-scope="all">전체 <span id="local-all-count"></span></button><button type="button" class="local-scope" role="tab" aria-selected="false" data-scope="favorites">즐겨찾기 <span id="local-favorites-count"></span></button><button type="button" class="local-scope" role="tab" aria-selected="false" data-scope="recent">최근 <span id="local-recent-count"></span></button></div><label class="local-sort-label">정렬 <select id="local-sort"><option value="added">추가한 순</option><option value="title">제목순</option><option value="recent">최근 읽은 순</option><option value="size">파일 크기순</option></select></label></div>
  <div class="local-card-settings-row"><button type="button" id="local-settings-trigger" class="local-settings-trigger" aria-haspopup="dialog" aria-controls="local-settings-dialog">카드 크기 설정</button></div><div class="local-pathbar" id="local-pathbar" hidden></div><div class="local-grid" id="local-books" data-view="shelf"></div><button type="button" id="local-load-more" class="local-load-more" hidden>더 보기</button><p class="local-empty" id="local-empty" hidden>저장된 작품이 없습니다.</p></section>
  <footer class="local-footer" hidden><span id="local-offline-status"></span><button id="local-retry-app" type="button" hidden>오프라인 앱 다시 준비</button></footer>`;
 const dialog=document.createElement('dialog');
 dialog.id='local-delete-dialog';
 dialog.dataset.embedded='true';
 dialog.innerHTML='<form method="dialog"><h2>로컬 작품 삭제</h2><p id="local-delete-name"></p><p>기기에 보관된 본문이 삭제됩니다.</p><div class="dialog-actions"><button value="cancel">취소</button><button class="danger" value="delete">삭제</button></div></form>';
 const settingsDialog=document.createElement('dialog');
 settingsDialog.id='local-settings-dialog';settingsDialog.className='local-settings-dialog';settingsDialog.dataset.embedded='true';
 settingsDialog.innerHTML='<form method="dialog"><h2 id="local-settings-title">로컬 카드 크기</h2><p class="local-settings-subtitle">이 기기의 로컬 카드 표시에만 적용됩니다.</p><div class="local-settings-field"><label for="local-card-size">카드 너비 <output id="local-card-size-value" for="local-card-size">144px</output></label><input id="local-card-size" type="range" min="112" max="224" step="8" value="144" aria-label="로컬 카드 너비"><div class="local-card-size-ends"><span>작게</span><span>크게</span></div></div><div class="dialog-actions"><button type="submit">닫기</button></div></form>';
 settingsDialog.setAttribute('aria-labelledby','local-settings-title');
 return {section,dialog,settingsDialog};
}
