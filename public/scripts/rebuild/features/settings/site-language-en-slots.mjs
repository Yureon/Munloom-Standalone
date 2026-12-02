// Source-audited UI branches and error messages; other captures preserve original content.
const BASE_UI_SLOTS={
  "계정 상태를 {v0}으로 변경했습니다.": {
    "v0": [
      "활성",
      "비활성"
    ]
  },
  "{v0} 계정을 {v1}으로 변경했습니다.": {
    "v1": [
      "활성",
      "비활성"
    ]
  },
  "{v0} 계정을 삭제했습니다. 독서 데이터: {v1}": {
    "v1": [
      "초기화",
      "보존"
    ]
  },
  "user-form-step{v0}": {
    "v0": [
      " is-advanced",
      ""
    ]
  },
  "{v0} · 확인 {v1} / {v2}개 · 검증 통과 {v3}개 · 휴지통 {v4}개 · 건너뜀 {v5}개{v6}{v7}{v8}": {
    "v7": null
  },
  "· {v0}": {
    "v0": null
  },
  "{v0} · {v1}{v2}": {
    "v1": null,
    "v2": [
      " · {value}",
      ""
    ]
  },
  "결과 다운로드 실패: {v0}": {
    "v0": null
  },
  "파일 상태 확인을 건너뛴 항목 {v0}개 · {v1}": {
    "v1": null
  },
  "설정 저장에 실패했습니다: {v0}": {
    "v0": null
  },
  "library-cleanup-candidate-state state-{v0}": {
    "v0": [
      "selected",
      "review"
    ]
  },
  "/api/admin/library-cleanup/plan{v0}": {
    "v0": [
      "?refresh=1",
      ""
    ]
  },
  "미리보기에 실패했습니다: {v0}": {
    "v0": null
  },
  "스크립트 생성에 실패했습니다: {v0}": {
    "v0": null
  },
  "변환 미리보기에 실패했습니다: {v0}": {
    "v0": null
  },
  "변환 스크립트 생성에 실패했습니다: {v0}": {
    "v0": null
  },
  "{v0}: {v1}": {
    "v1": null
  },
  "검사 실패: {v0}": {
    "v0": null
  },
  "{v0} 추가 완료 · {v1} · 자동 적용 꺼짐. 아래 등록된 카드에서 활성화하고, 메타데이터 페이지에서 이 공급자를 선택해 작품을 수집하세요.": {
    "v1": [
      "수집 사용",
      "수집 사용 안 함"
    ]
  },
  "공급자 추가 실패: {v0}": {
    "v0": null
  },
  "URL·selector 직접 수정 {v0}": {
    "v0": [
      "· {value} override 사용 중",
      "· 내장 기본값 사용 중"
    ]
  },
  "· {v0} override 사용 중": {
    "v0": [
      "selector parser",
      "내장 parser"
    ]
  },
  "metadata 설정을 불러오지 못했습니다: {v0}": {
    "v0": null
  },
  "· {v0} · {v1} · {v2}": {
    "v0": [
      "서재에서 사라짐",
      "보존 수 초과"
    ]
  },
  "메타데이터 저장소 통계를 불러오지 못했습니다: {v0}": {
    "v0": null
  },
  "정리 미리보기 실패: {v0}": {
    "v0": null
  },
  "후보 정리 실패: {v0}": {
    "v0": null
  },
  "압축 저장소 갱신 실패: {v0}": {
    "v0": null
  },
  "브라우저 화면 갱신 실패: {v0}": {
    "v0": null
  },
  "브라우저 시작 실패: {v0}": {
    "v0": null
  },
  "브라우저 조작 실패: {v0}": {
    "v0": null
  },
  "로그인 완료 확인 실패: {v0}": {
    "v0": null
  },
  "{v0} · {v1} · {v2}": {
    "v1": null
  },
  "공급자 작업 실패: {v0}": {
    "v0": null
  },
  "<div class=\"diagnostics-history-item grade-{v0}\"><strong>{v1}</strong><span>{v2}</span><code>{v3}</code><span>{v4}</span></div>": {
    "v4": null
  },
  "<tr class=\"grade-{v0}\"><th>{v1}</th><td><code>{v2}</code></td><td>{v3}</td><td>{v4}</td><td>{v5}</td><td>{v6}</td></tr>": {
    "v5": null
  },
  "{v0} · {v1}{v2}/h": {
    "v1": [
      "+",
      ""
    ]
  },
  "{v0} / {v1}{v2}": {
    "v1": [
      "+",
      ""
    ]
  },
  "<div class=\"diagnostics-runtime-warnings\">{v0}</div>": {
    "v0": null
  },
  "<p class=\"grade-{v0}\"><strong>{v1}</strong> {v2}</p>": {
    "v1": null
  },
  "<section class=\"diagnostics-card diagnostics-cf-tunnel-exposure\" data-cf-tunnel-exposure-pass=\"{v0}\"><h3>Cloudflare Tunnel 노출 진단</h3><p class=\"muted small\">현재 요청의 Cloudflare header는 자동 확인할 수 있지만, 공유기/WAN에서 NPM·Node 포트가 직접 열려 있는지는 서버 단독으로 확정할 수 없습니다.</p><div class=\"diagnostics-table-wrap\"><table><thead><tr><th>항목</th><th>값</th><th>설명</th></tr></thead><tbody><tr><th>currentRequestLooksCloudflare</th><td>{v1}</td><td>CF header 조합 기준</td></tr><tr><th>presentHeaders</th><td>{v2}</td><td>감지된 Cloudflare header</td></tr><tr><th>directWanExposure</th><td>{v3}</td><td>{v4}</td></tr><tr><th>safeExternalEntry</th><td>{v5}</td><td>권장 외부 진입점</td></tr><tr><th>CLIENT_IP_HEADER</th><td>{v6}</td><td>{v7}</td></tr>{v8}</tbody></table></div><div class=\"diagnostics-table-wrap\"><table><thead><tr><th>체크 코드</th><th>운영자가 확인할 항목</th><th>상태</th></tr></thead><tbody>{v9}</tbody></table></div></section>": {
    "v4": null
  },
  "{v0} · {v1} · 오류 {v2} / 경고 {v3}{v4}": {
    "v1": null,
    "v4": [
      " · warn/error 필터 적용",
      ""
    ]
  },
  "<div class=\"folder-permission-toolbar\" role=\"toolbar\" aria-label=\"폴더 권한 빠른 작업\"><span class=\"folder-permission-guide\">상위 폴더 하나를 선택하면 하위 폴더가 모두 포함됩니다.</span><span class=\"folder-permission-toolbar-actions\"><button type=\"button\" data-folder-tree-action=\"expand\">모두 펼치기</button><button type=\"button\" data-folder-tree-action=\"collapse\">모두 접기</button>{v0}<button type=\"button\" data-folder-tree-action=\"clear\">선택 해제</button></span></div>": {
    "v0": [
      "<button type=\"button\" data-folder-tree-action=\"select-matches\">검색 결과 선택</button>",
      "<button type=\"button\" data-folder-tree-action=\"select-roots\">최상위 전체 선택</button>"
    ]
  },
  "<div class=\"folder-explorer-row folder-permission-tree-row {v0}\" data-folder-permission-row=\"true\" data-folder-path=\"{v1}\" role=\"treeitem\" aria-level=\"{v2}\"{v3}><button class=\"folder-tree-toggle\" type=\"button\" data-folder-tree-toggle=\"{v4}\" {v5} aria-label=\"{v6} 하위 폴더 {v7}\">{v8}</button><span class=\"folder-explorer-check\"><input type=\"checkbox\" data-path=\"{v9}\" aria-label=\"{v10} 폴더와 하위 폴더 선택\"><span class=\"folder-explorer-state\" aria-hidden=\"true\">미선택</span></span><span class=\"folder-explorer-name\"><span class=\"folder-explorer-icon\" aria-hidden=\"true\">📁</span><strong>{v11}</strong><small>{v12}</small></span><span class=\"folder-line-meta\">작품 {v13} · 하위 {v14}</span></div>": {
    "v5": [
      "",
      "disabled aria-hidden=\"true\""
    ],
    "v7": [
      "접기",
      "펼치기"
    ],
    "v8": [
      "▾",
      "▸",
      ""
    ]
  },
  "aria-expanded=\"{v0}\"": {
    "v0": [
      "true",
      "false"
    ]
  },
  "전체검색: {v0} · 메타데이터: {v1} 이 값은 서버에 원문 저장되지 않으므로 지금 복사하세요.": {
    "v0": [
      "허용",
      "차단"
    ],
    "v1": [
      "허용",
      "차단"
    ]
  },
  "<div class=\"user-row\"><div><div class=\"user-title\">{v0}</div><div class=\"user-meta\"><span class=\"pill {v1}\">{v2}</span><span class=\"pill\">uses {v3}/{v4}</span><span class=\"pill\">{v5}</span><span class=\"pill\">expires {v6}</span><span class=\"pill\">이동 {v7} · 삭제 {v8}</span><span class=\"pill {v9}\">전체검색 {v10}</span><span class=\"pill {v11}\">메타데이터 {v12}</span>{v13}</div><p class=\"muted small\">{v14}</p></div><div class=\"actions\"><button class=\"danger\" type=\"button\" data-signup-delete=\"{v15}\">폐기</button></div></div>": {
    "v2": [
      "enabled",
      "disabled"
    ],
    "v9": [
      "off",
      "ok"
    ],
    "v10": [
      "차단",
      "허용"
    ],
    "v11": [
      "ok",
      "off"
    ],
    "v12": [
      "허용",
      "차단"
    ],
    "v13": [
      "<span class=\"pill warn\">레거시 부관리자 승계</span>",
      ""
    ]
  },
  "<article class=\"user-row language-pack-row\"><div><div class=\"user-title\">{v0}</div><div class=\"user-meta\"><span class=\"pill\">site:{v1}</span><span class=\"pill\">{v2}</span><span class=\"pill {v3}\">{v4}</span><span class=\"pill\">문구 {v5}개</span><span class=\"pill\">{v6}</span></div><p class=\"muted small\">{v7}</p></div><div class=\"actions\"><button type=\"button\" data-lang-edit=\"{v8}\">편집</button><button class=\"danger\" type=\"button\" data-lang-delete=\"{v9}\"{v10}>삭제</button></div></article>": {
    "v3": [
      "off",
      "ok"
    ],
    "v4": [
      "비활성",
      "활성"
    ]
  },
  "문구 형식 오류: {v0}": {
    "v0": null
  },
  "<div class=\"user-row\"><div><div class=\"user-title\">{v0}</div><div class=\"user-meta\"><span class=\"pill\">{v1}</span><span class=\"pill\">{v2}</span><span class=\"pill\">{v3} bytes</span></div></div><div class=\"actions\"><button type=\"button\" data-snapshot-download=\"{v4}\">다운로드</button><button class=\"danger\" type=\"button\" data-snapshot-restore=\"{v5}\">복원</button></div></div>": {
    "v2": null
  },
  "<article class=\"user-row admin-user-list-row\" data-user-id=\"{v0}\"><div class=\"user-identity\"><div class=\"user-title\">{v1}</div><div class=\"muted small\">{v2}</div></div><div class=\"user-access-summary\"><div class=\"user-access-pills user-access-pills-primary\"><span class=\"pill {v3}\">{v4}</span><span class=\"pill\">{v5}</span><span class=\"pill {v6}\">{v7}</span><span class=\"pill {v8}\">메타데이터 {v9}</span><span class=\"pill {v10}\">부관리자 {v11}</span></div><details class=\"user-access-details\"><summary aria-controls=\"{v12}\">권한 상세</summary><div id=\"{v13}\" class=\"user-access-pills user-access-pills-detail\"><span class=\"pill\">{v14}</span><span class=\"pill {v15}\">전체검색 {v16}</span><span class=\"pill\">session v{v17}</span><span class=\"pill\">login {v18}</span></div></details></div><div class=\"actions user-row-actions\"><button type=\"button\" data-action=\"edit\" data-id=\"{v19}\">편집</button><button type=\"button\" data-action=\"preview\" data-id=\"{v20}\">미리보기</button><details class=\"user-row-more\"><summary>작업</summary><div class=\"user-row-more-menu\"><button type=\"button\" data-action=\"toggle\" data-id=\"{v21}\">{v22}</button><button class=\"danger\" type=\"button\" data-action=\"delete\" data-id=\"{v23}\">삭제</button></div></details></div></article>": {
    "v3": [
      "ok",
      "off"
    ],
    "v4": [
      "enabled",
      "disabled"
    ],
    "v6": [
      "warn",
      ""
    ],
    "v8": [
      "ok",
      "off"
    ],
    "v9": [
      "허용",
      "차단"
    ],
    "v10": [
      "ok",
      "off"
    ],
    "v11": [
      "허용",
      "차단"
    ],
    "v15": [
      "off",
      "ok"
    ],
    "v16": [
      "차단",
      "허용"
    ],
    "v22": [
      "비활성",
      "활성"
    ]
  },
  "<p class=\"muted\">{v0}</p>": {
    "v0": [
      "조건에 맞는 사용자가 없습니다.",
      "아직 생성된 일반 사용자가 없습니다."
    ]
  },
  "운영 진단 pass: {v0} grade: {v1} message: {v2}": {
    "v2": null
  },
  "라이브러리 갱신 실패: {v0}": {
    "v0": null
  },
  "error={v0}": {
    "v0": null
  },
  "/api/user-access/snapshot{v0}": {
    "v0": [
      "?includeNovelIds=1",
      ""
    ]
  },
  "/api/trash/usage{v0}": {
    "v0": [
      "?{value}",
      ""
    ]
  },
  "목록에서 찾을 수 없는 작품{v0}": {
    "v0": [
      " · {value}",
      ""
    ]
  },
  "rdm-tab{v0}": {
    "v0": [
      " active",
      ""
    ]
  },
  "rdm-item rdm-folder-item{v0}": {
    "v0": [
      " is-stale",
      ""
    ]
  },
  "rdm-item{v0}{v1}": {
    "v0": [
      " rdm-folder-item",
      ""
    ],
    "v1": [
      " is-stale",
      ""
    ]
  },
  "rdm-item{v0}": {
    "v0": [
      " is-stale",
      ""
    ]
  },
  "{v0} · {v1}": {
    "v1": null
  },
  "목록에서 찾을 수 없음{v0}": {
    "v0": [
      " · 식별자 {value}",
      ""
    ]
  },
  "· 목록에서 찾을 수 없음{v0}": {
    "v0": [
      " · 식별자 {value}",
      ""
    ]
  },
  "rdm-detail-row{v0}": {
    "v0": [
      " compact",
      ""
    ]
  },
  "rdm-preview-result-row status-{v0}{v1}": {
    "v1": [
      " is-stale",
      ""
    ]
  },
  "상세 {v0}": {
    "v0": [
      "",
      "없음"
    ]
  },
  "표시 섹션 {v0}개 · {v1}{v2}": {
    "v2": [
      " …",
      ""
    ]
  },
  "표시 상태: {v0}": {
    "v0": [
      "켜짐",
      "꺼짐"
    ]
  },
  "{v0}개 선택{v1}": {
    "v1": [
      " · 서버 범위",
      ""
    ]
  },
  "필터 결과를 서버 선택 범위로 유지합니다.{v0} 현재 화면에서 항목을 눌러 개별 제외/복원할 수 있습니다.{v1}": {
    "v0": [
      " 선택 범위 {value} 남음.",
      ""
    ],
    "v1": [
      " 제외 {value}개",
      ""
    ]
  },
  "{v0}개 작품을 {v1}했습니다.": {
    "v1": [
      "즐겨찾기에서 해제",
      "즐겨찾기에 추가"
    ]
  },
  "{v0} 응답이 끊긴 요청은 서버에서 처리되었을 수 있습니다. 새로 불러온 목록과 대상 폴더·휴지통을 확인한 뒤 재시도하세요. {v1}": {
    "v1": null
  },
  "{v0} — {v1} {v2}": {
    "v2": null
  },
  "{v0} — {v1}": {
    "v1": null
  },
  "{v0}개 이동, {v1}개 실패·미처리·확인 필요{v2}.": {
    "v2": [
      ", {value}개 건너뜀",
      ""
    ]
  },
  "{v0}개 작품을 이동했습니다{v1}.": {
    "v1": [
      " · {value}개 건너뜀",
      ""
    ]
  },
  "library-explorer-nav-item{v0}": {
    "v0": [
      " active",
      ""
    ]
  },
  "library-explorer-nav-branch{v0}": {
    "v0": [
      " is-collapsed",
      ""
    ]
  },
  "library-explorer-nav-toggle{v0}": {
    "v0": [
      "",
      " is-leaf"
    ]
  },
  "{v0} 하위 폴더 {v1}": {
    "v1": [
      "펼치기",
      "접기"
    ]
  },
  "library-explorer-novel-list{v0}": {
    "v0": [
      " library-explorer-large-folder",
      ""
    ]
  },
  "library-explorer-nav-item library-explorer-root{v0}": {
    "v0": [
      "",
      " active"
    ]
  },
  "library-folder-filter-name{v0}{v1}": {
    "v0": [
      " active",
      ""
    ],
    "v1": [
      " excluded",
      ""
    ]
  },
  "{v0} {v1}": {
    "v0": null
  },
  "{v0}{v1}": {
    "v0": [
      "",
      ","
    ]
  },
  "폴더를 불러오지 못했습니다: {v0}": {
    "v0": null
  },
  "{v0} / {v1}개 폴더 경로 로드됨{v2}": {
    "v2": [
      " · 더 보기로 이어서 불러오세요.",
      ""
    ]
  },
  "metadata-btn{v0}{v1}": {
    "v0": [
      " primary",
      ""
    ],
    "v1": [
      " danger",
      ""
    ]
  },
  "metadata-candidate{v0}": {
    "v0": [
      " metadata-candidate-grouped",
      ""
    ]
  },
  "일치 {v0}%{v1}": {
    "v1": [
      " · 동일 후보 {value}개",
      ""
    ]
  },
  "이 작품의 수집 작업이 진행 중입니다{v0}. 완료될 때까지 중복 실행을 막습니다.": {
    "v0": [
      " · {value}",
      ""
    ]
  },
  "불러오기 실패: {v0}": {
    "v0": null
  },
  "{v0} · {v1}%{v2}": {
    "v0": null,
    "v2": [
      " · {value}",
      ""
    ]
  },
  "표지 재시도 실패: {v0}": {
    "v0": null
  },
  "수집 실패: {v0}": {
    "v0": null
  },
  "{v0}개 작품의 후보 자동 합성/적용 작업을 {v1}{v2}.": {
    "v1": [
      "이어갑니다",
      "등록했습니다"
    ]
  },
  "후보 자동 합성/적용 실패: {v0}": {
    "v0": null
  },
  "{v0}개 작품의 전체 수집 작업을 {v1}": {
    "v1": [
      "이어갑니다.",
      "등록했습니다."
    ]
  },
  "전체 수집 실패: {v0}": {
    "v0": null
  },
  "{v0}개 작품의 전체 메타데이터 갱신/합성 작업을 {v1}": {
    "v1": [
      "이어갑니다.",
      "등록했습니다."
    ]
  },
  "전체 메타데이터 갱신 실패: {v0}": {
    "v0": null
  },
  "적용 실패: {v0}": {
    "v0": null
  },
  "후보 삭제 실패: {v0}": {
    "v0": null
  },
  "직접 입력 저장 실패: {v0}": {
    "v0": null
  },
  "제거 실패: {v0}": {
    "v0": null
  },
  "설정 저장 실패: {v0}": {
    "v0": null
  },
  "취소 실패: {v0}": {
    "v0": null
  },
  "active {v0} · {v1}": {
    "v1": [
      "inside",
      "outside"
    ]
  },
  "library-move-picker-option{v0}": {
    "v0": [
      "",
      " invalid"
    ]
  },
  "cat-header{v0}": {
    "v0": [
      " collapsed",
      ""
    ]
  },
  "ep-item{v0}": {
    "v0": [
      " active",
      ""
    ]
  },
  "novel-item{v0}{v1}{v2}": {
    "v0": [
      " active",
      ""
    ],
    "v1": [
      " multi-file",
      ""
    ],
    "v2": [
      " episode-open",
      ""
    ]
  },
  "library-quick-switcher-tab{v0}": {
    "v0": [
      " active",
      ""
    ]
  },
  "{v0} {v1}개{v2}": {
    "v0": [
      "전체",
      "{value}개 표시 · 전체"
    ],
    "v2": [
      " · 누락 {value}개 제외",
      ""
    ]
  },
  "{v0} 없음{v1}": {
    "v1": [
      " · 누락 {value}개 제외",
      ""
    ]
  },
  "library-quick-section library-quick-section-{v0}{v1}{v2}": {
    "v1": [
      " is-collapsed",
      ""
    ],
    "v2": [
      " is-compact",
      ""
    ]
  },
  "{v0} {v1}개, {v2}": {
    "v2": [
      "펼치기",
      "접기"
    ]
  },
  "불러오지 못했습니다: {v0}": {
    "v0": null
  },
  "검색 결과 더 보기{v0}": {
    "v0": [
      " ({value})",
      ""
    ]
  },
  "더 보기{v0}": {
    "v0": [
      " ({value})",
      ""
    ]
  },
  "library-filter-option{v0}{v1}": {
    "v0": [
      " active",
      ""
    ],
    "v1": [
      " excluded",
      ""
    ]
  },
  "{v0}: {v1} · {v2} (누르면 {v3})": {
    "v2": [
      "제외",
      "선택",
      "해제"
    ],
    "v3": [
      "제외",
      "해제",
      "선택"
    ]
  },
  "library-active-filter-chip{v0}": {
    "v0": [
      " excluded",
      ""
    ]
  },
  "{v0} {v1}필터 해제": {
    "v1": [
      "제외 ",
      ""
    ]
  },
  "폴더 구조에서 선택{v0}": {
    "v0": [
      " (선택 {value} · 제외 {value})",
      ""
    ]
  },
  "{v0}{v1}{v2} 이어 읽기": {
    "v1": [
      " · 일러스트 포함",
      ""
    ],
    "v2": [
      " · 성인 작품, 19세 이상",
      ""
    ]
  },
  "library-shelf-card novel-item{v0}{v1}{v2}": {
    "v0": [
      " active",
      ""
    ],
    "v1": [
      " has-scope-remove",
      ""
    ],
    "v2": [
      " is-bulk-selected",
      ""
    ]
  },
  "library-shelf-favorite-btn{v0}": {
    "v0": [
      " active",
      ""
    ]
  },
  "library-shelf-auto-loader{v0}": {
    "v0": [
      " is-loading",
      ""
    ]
  },
  "이전 삭제 항목 더 보기{v0}": {
    "v0": [
      " · {value}개 남음",
      ""
    ]
  },
  "원래 위치{v0}로 가는 상위 경로 중 폴더가 아닌 항목이 있어 복원하지 않았습니다.": {
    "v0": [
      " “{value}”",
      ""
    ]
  },
  "원래 위치{v0}에 {v1}이 이미 있어 복원하지 않았습니다.": {
    "v0": [
      " “{value}”",
      ""
    ]
  },
  "복원 {v0}개{v1}": {
    "v1": [
      " · 실패/미처리 {value}개",
      ""
    ]
  },
  "일부 항목을 복원하지 못했습니다: {v0}": {
    "v0": null
  },
  "영구 삭제 {v0}개{v1}": {
    "v1": [
      " · 실패/미처리 {value}개",
      ""
    ]
  },
  "novel-item{v0}{v1}{v2}{v3}": {
    "v0": [
      " active",
      ""
    ],
    "v1": [
      " multi-file",
      ""
    ],
    "v2": [
      " episode-open",
      ""
    ],
    "v3": [
      " duplicate-estimate",
      ""
    ]
  },
  "{v0}{v1}{v2} 열기": {
    "v1": [
      " · 일러스트 포함",
      ""
    ],
    "v2": [
      " · 성인 작품, 19세 이상",
      ""
    ]
  },
  "ep-list{v0}": {
    "v0": [
      " open",
      ""
    ]
  },
  "cat-header{v0}{v1}": {
    "v0": [
      " collapsed",
      ""
    ],
    "v1": [
      " is-loading",
      ""
    ]
  },
  "태그는 서버에 저장됐지만 서재 갱신에 실패했습니다: {v0}": {
    "v0": null
  },
  "태그 저장을 적용하지 못했습니다: {v0}": {
    "v0": null
  },
  "library-variant-group-row{v0}{v1}": {
    "v0": [
      " is-current",
      ""
    ],
    "v1": [
      " is-grouped",
      ""
    ]
  },
  "library-variant-representative-row{v0}": {
    "v0": [
      " selected",
      ""
    ]
  },
  "metadata-candidate-page-card{v0}": {
    "v0": [
      " metadata-candidate-grouped",
      ""
    ]
  },
  "브라우저 캡처 가져오기 실패: {v0}": {
    "v0": null
  },
  "{v0} 브라우저 캡처 후보를 저장했습니다{v1}{v2}": {
    "v2": [
      " · {value}",
      ""
    ]
  },
  "{v0} 후보 저장은 완료됐지만 화면 갱신이 지연됐습니다. 새로고침하면 확인할 수 있습니다. · {v1}": {
    "v1": null
  },
  "브라우저 캡처 시작 실패: {v0}": {
    "v0": null
  },
  "{v0} {v1}/{v2} · 자동 합성 {v3} · 검토 대기 {v4} · {v5}": {
    "v0": [
      "전체 재탐색",
      "전체 갱신",
      "전체 수집"
    ]
  },
  "공급자 상태 불러오기 실패: {v0}": {
    "v0": null
  },
  "작업 상태 불러오기 실패: {v0}": {
    "v0": null
  },
  "{v0}개 표시{v1}": {
    "v1": [
      " · 전체 {value}개",
      ""
    ]
  },
  "작업 이력 불러오기 실패: {v0}": {
    "v0": null
  },
  "처리 {v0}/{v1} · 성공 {v2} · 자동 적용 {v3} · 검토 대기 {v4} · 실패 {v5}{v6} · 재시도 작품 {v7} · 후보 없음 {v8}": {
    "v6": [
      " (조치 필요 {value})",
      ""
    ]
  },
  "metadata-job-card{v0}": {
    "v0": [
      " metadata-job-card-bulk",
      ""
    ]
  },
  "{v0}{v1}{v2}": {
    "v1": [
      "({value})",
      ""
    ],
    "v2": [
      " {value}",
      ""
    ]
  },
  "분류 {v0}{v1}{v2}": {
    "v1": [
      " · 사용자 조치 필요",
      ""
    ],
    "v2": [
      " · 작품 시도 {value}회",
      ""
    ]
  },
  "metadata-page-button{v0}{v1}": {
    "v0": [
      " primary",
      ""
    ],
    "v1": [
      " danger",
      ""
    ]
  },
  "{v0}화{v1}": {
    "v1": [
      " · 검색 {value}개",
      ""
    ]
  },
  "({v0}: {v1} MiB / 허용 {v2} MiB)": {
    "v0": null,
    "v1": null,
    "v2": null
  },
  "완료 {v0}/{v1} · 최근 오류 {v2}": {
    "v2": null
  },
  "linear-gradient({v0},transparent,rgba(0,0,0,.24))": {
    "v0": [
      "90deg",
      "270deg"
    ]
  },
  "대용량 독서 기록 저장 실패: {v0}": {
    "v0": null
  },
  "reader-vrow reader-vrow-body{v0}": {
    "v0": [
      " reader-vrow-chapter-start",
      ""
    ]
  },
  "<figure class=\"reader-illustration\"><img src=\"{v0}{v1}w={v2}&v=reader-image-v3\" alt=\"일러스트\" loading=\"lazy\" decoding=\"async\"></figure>": {
    "v1": [
      "&amp;",
      "?"
    ]
  },
  "기존 읽기 위치로 열었습니다. {v0}": {
    "v0": null
  },
  "손을 떼면 {v0} 화로 이동합니다": {
    "v0": [
      "이전",
      "다음"
    ]
  },
  "default {v0} / {v1} · scheduled {v2} · running {v3}": {
    "v2": [
      "yes",
      "no"
    ],
    "v3": [
      "yes",
      "no"
    ]
  },
  "{v0} · chunk {v1}-{v2} · loaded {v3} chunks": {
    "v0": [
      "ON",
      "OFF"
    ]
  },
  "Prune plan unavailable: {v0}": {
    "v0": null
  },
  "limitedByProtected: {v0}": {
    "v0": [
      "yes",
      "no"
    ]
  },
  "설정: {v0}": {
    "v0": [
      "있음",
      "없음"
    ]
  },
  "읽기 위치: {v0}": {
    "v0": [
      "있음",
      "없음"
    ]
  },
  "shared 원본: {v0} · device 원본: {v1}": {
    "v0": [
      "있음",
      "없음"
    ],
    "v1": [
      "있음",
      "없음"
    ]
  },
  "error: {v0}": {
    "v0": null
  },
  "실패 · chunk {v0}/{v1} · {v2} · v153 live-field 확인 대상": {
    "v2": null
  },
  "차단 · {v0}": {
    "v0": null
  },
  "devdbg-btn{v0}": {
    "v0": [
      " danger",
      ""
    ]
  },
  "{v0}개{v1}": {
    "v1": [
      " · 샘플 기준",
      ""
    ]
  },
  "{v0}개 · 필터 {v1}{v2}": {
    "v2": [
      " · 캐시 전용",
      ""
    ]
  },
  "{v0} · chunk {v1} · {v2} · {v3}": {
    "v0": null
  },
  "검색 결과 이동 실패 · chunk {v0}/{v1} · {v2} · 재시도 가능": {
    "v2": null
  },
  "검색 가능 범위 확인 실패: {v0}": {
    "v0": null
  },
  "nsr-item{v0}": {
    "v0": [
      " active",
      ""
    ]
  },
  "실패{v0}": {
    "v0": [
      " · 최근 오류: {value}",
      ""
    ]
  },
  "검색 결과 이동 실패: chunk {v0} / {v1} · {v2}": {
    "v2": null
  },
  "이동 실패 · chunk {v0} · {v1}": {
    "v1": null
  },
  "검색 결과 이동 재시도 취소 · {v0}": {
    "v0": null
  },
  "{v0}": {
    "v0": null
  },
  "{v0}에 저장하지 않은 변경이 있습니다. {v1} 이 변경을 잃습니다. 계속할까요?": {
    "v1": [
      "다른 범위로 전환하면",
      "편집기를 닫으면"
    ]
  },
  "변경 항목: {v0}{v1}": {
    "v1": [
      " 외 {value}개",
      ""
    ]
  },
  "read-only readiness summary · {v0} · blockers {v1} · final audit {v2} · freshness {v3} · enable action {v4}": {
    "v4": [
      "invalid/exposed",
      "not exposed"
    ]
  },
  "blocking 없음 · full render {v0}": {
    "v0": null
  },
  "최근 기록 {v0}개 · PC {v1} · 모바일 {v2} · 검색 {v3} · 이슈 {v4} · LiveDOM {v5}{v6}{v7}": {
    "v1": [
      "부드러움",
      "미확인/문제"
    ],
    "v2": [
      "부드러움",
      "미확인/문제"
    ],
    "v3": [
      "정상",
      "문제",
      "미확인"
    ]
  },
  "선택 중: {v0} · {v1} · 프리셋 내 {v2}개 켜짐 · 부분 적용 {v3}/{v4}개{v5}": {
    "v1": [
      "기본 프리셋",
      "사용자 프리셋"
    ]
  },
  "{v0}|{v1}|{v2}": {
    "v2": [
      "mobile",
      "desktop"
    ]
  },
  "sc-key-btn {v0}": {
    "v0": [
      "recording",
      ""
    ]
  },
  "문구 형식을 확인하세요: {v0}": {
    "v0": null
  },
  "테마 공유 저장 실패: {v0}": {
    "v0": null
  },
  "설정 공유: 글꼴 {v0} · 화면 {v1}": {
    "v0": [
      "ON",
      "OFF"
    ],
    "v1": [
      "ON",
      "OFF"
    ]
  },
  "settings-sync-live-item info{v0}": {
    "v0": [
      " current",
      ""
    ]
  },
  "ui-dialog-btn primary{v0}": {
    "v0": [
      " danger",
      ""
    ]
  },
  "ui-dialog-btn {v0}{v1}": {
    "v0": [
      "primary",
      "secondary"
    ],
    "v1": [
      " danger",
      ""
    ]
  },
  "{v0}개 태그 · {v1}{v2}": {
    "v2": [
      " 외",
      ""
    ]
  },
  "갱신 실패: {v0}": {
    "v0": null
  },
  "mobile-sheet-backdrop{v0}": {
    "v0": [
      " {value}",
      ""
    ]
  },
  "{v0}. {v1}{v2}": {
    "v2": [
      " — {value}",
      ""
    ]
  },
  "되돌리기 대기 {v0}개 · {v1}{v2}": {
    "v2": [
      " 외 {value}개",
      ""
    ]
  },
  "작업 화면 불러오기 실패: {v0}": {
    "v0": null
  },
  "{v0}개 작품을 수집 큐에 넣을까요? {v1}": {
    "v1": [
      "메타데이터가 없는 작품을 수집합니다.",
      "기존 웹 메타데이터도 다시 조회합니다. 수동 적용 값은 보호합니다."
    ]
  },
  "범위 수집 실패: {v0}": {
    "v0": null
  },
  "폴더 필터 불러오기 실패: {v0}": {
    "v0": null
  },
  "재시도 실패: {v0}": {
    "v0": null
  },
  "metadata-work-item{v0}{v1}{v2}": {
    "v0": [
      " active",
      ""
    ],
    "v1": [
      " marked",
      ""
    ],
    "v2": [
      " select-mode",
      ""
    ]
  },
  "metadata-work-state{v0}": {
    "v0": [
      " applied",
      ""
    ]
  },
  "작품 목록 불러오기 실패: {v0}": {
    "v0": null
  },
  "수집 작업은 등록됐지만 상태 확인이 지연되고 있습니다. {v0}": {
    "v0": null
  },
  "{v0}개 작품의 전체 수집 작업을 {v1}.{v2}{v3}": {
    "v1": [
      "이어갑니다",
      "등록했습니다"
    ]
  },
  "{v0}개 작품의 {v1} 작업을 {v2}.": {
    "v1": [
      "전체 재탐색",
      "전체 메타데이터 갱신/합성"
    ],
    "v2": [
      "이어갑니다",
      "등록했습니다"
    ]
  },
  "{v0}개 작품의 후보 자동 합성/적용 작업을 {v1}.{v2}": {
    "v1": [
      "이어갑니다",
      "등록했습니다"
    ]
  },
  "작업 실행 실패: {v0}": {
    "v0": null
  },
  "로그아웃 실패: {v0}": {
    "v0": null
  },
  "새로고침 실패: {v0}": {
    "v0": null
  },
  "화면 초기화 실패: {v0}": {
    "v0": null
  },
  "재시작 요청 실패: {v0}": {
    "v0": null
  },
  "shutdown persistence failed: {v0}": {
    "v0": null
  },
  "{v0}={v1}": {
    "v1": null
  },
  "release baseline pack gzip invalid: {v0}": {
    "v0": null
  },
  "release baseline pack JSON invalid: {v0}": {
    "v0": null
  },
  "{v0} / {v1} 처리 중{v2}": {
    "v2": [
      " · 재시작 복구",
      ""
    ]
  },
  "source stat failed{v0}": {
    "v0": [
      " ({value})",
      ""
    ]
  },
  "webp:lossless={v0}": {
    "v0": [
      "true",
      "false"
    ]
  },
  "{v0}\u0000{v1}\u0000{v2}": {
    "v2": [
      "rebuild",
      "read"
    ]
  },
  "explicit-invalidation:{v0}": {
    "v0": null
  },
  "library scan failed ({v0})": {
    "v0": null
  },
  "표지 다운로드 실패: {v0}": {
    "v0": null
  },
  "표지 보호 상태 정리 실패: {v0}": {
    "v0": null
  },
  "전체 수집 {v0}/{v1} · 성공 {v2} · 실패 {v3}{v4}": {
    "v4": [
      " · {value}",
      ""
    ]
  },
  "Playwright 브라우저를 시작하지 못했습니다: {v0}": {
    "v0": null
  },
  "api:{v0}:{v1}:{v2}": {
    "v0": [
      "mobile",
      "desktop"
    ]
  },
  "{v0} 저장된 로그인 프로필로 조회 중{v1}": {
    "v1": [
      " · {value}",
      ""
    ]
  },
  "{v0}|{v1}|{v2}|{v3}": {
    "v2": null
  },
  "applied manifest deferred: {v0}": {
    "v0": null
  }
};

const UI_SLOTS_V1112={...BASE_UI_SLOTS,...{
  "저장 실패: {v0}": {
    "v0": null
  },
  "현재 화면: {v0}px · {v1}. {v2}": {
    "v2": [
      "로컬 서재 배치는 이 기기에 저장됩니다.",
      "화면 크기별 배치를 같은 계정에서 공유합니다."
    ]
  },
  "삭제 실패: {v0}": {
    "v0": null
  },
  "변환 중단 · {v0} (미완료 작품의 원본은 유지됨)": {
    "v0": null
  },
  "TXT 추출 실패 · {v0}": {
    "v0": null
  },
  "{v0} · 진행 {v1}%{v2}": {
    "v2": [
      " · 최근 열람",
      ""
    ]
  },
  "{v0} · {v1} · 최근 열람": {
    "v1": null
  }
}};

const UI_SLOTS_COMBINED_V1112={...UI_SLOTS_V1112,...{
  "현재 화면: {v0}px · {v1}. {v2}": {
    "v1": null,
    "v2": null
  },
  "추가 {v0}권{v1}{v2}": {
    "v1": null,
    "v2": null
  },
  "로컬 작품 {v0}권 삭제{v1}": {
    "v1": null
  },
  "다운로드 준비 완료 · 로컬 등록 {v0}개 · 중복 {v1}개{v2}": {
    "v2": null
  },
  "완료 {v0}/{v1} · 실패 {v2}개 · {v3}": {
    "v3": null
  },
  "본문 캐시 {v0}/{v1} · 삽화 포함 저장은 오프라인 준비로 확인 · {v2}": {
    "v2": null
  },
  "{v0}개 · {v1} · 브라우저 저장 공간 한도 · {v2}": {
    "v2": null
  },
  "{v0} 프리셋 적용": {
    "v0": null
  },
  "{v0} 한 줄 슬롯 수": {
    "v0": null
  },
  "{v0} · {v1}번 슬롯 · {v2}칸": {
    "v0": null
  },
  "{v0} 표시": {
    "v0": null
  },
  "{v0} 시작 슬롯": {
    "v0": null
  },
  "{v0} 너비": {
    "v0": null
  }
}};

const EN_UI_SLOTS_PRE1145={...UI_SLOTS_COMBINED_V1112,"원본 {v0}×{v1}px · 화면 표시 {v2}×{v3} CSS px · DPR {v4} · {v5}":{"v5":null}};

export const EN_UI_SLOTS={...EN_UI_SLOTS_PRE1145,...{
  "{v0} {v1}×{v2}px · 화면 표시 {v3}×{v4} CSS px · DPR {v5} · {v6}": {"v0":["표시 이미지","원본"],"v6":null},
  "선택 범위 {v0} 남음.": {
    "v0": ["{value}분 {value}초", "{value}초"]
  },
  "{v0} {v1}개의 유효시간을 갱신했습니다.": {
    "v0": [
      "선택 범위",
      "서버 선택 범위"
    ]
  },
  "{v0}{v1} 현재 화면에서 항목을 눌러 개별 제외/복원할 수 있습니다.{v2}": {
    "v0": [
      "필터 결과를 이 기기의 선택 범위로 유지합니다.",
      "필터 결과를 서버 선택 범위로 유지합니다."
    ],
    "v1": [
      " 선택 범위 {value} 남음.",
      ""
    ],
    "v2": [
      " 제외 {value}개",
      ""
    ]
  },
  "{v0}IndexedDB reader cache {v1}개({v2})를 삭제할까요?{v3}": {
    "v0": null,
    "v3": null
  },
  "{v0} · 선택 {v1}작품/{v2} · signature {v3}": {
    "v0": null
  },
  "{v0}개를 {v1}로 유지합니다.": {
    "v1": [
      "이 기기의 선택 범위",
      "서버 선택 범위"
    ]
  },
  "이동 처리 {v0}/{v1} · 성공 {v2} · 건너뜀 {v3} · 실패 {v4}{v5}": {
    "v5": [
      " · 취소됨",
      ""
    ]
  }
}};
