# Munloom — 프로젝트 구조

Munloom의 서버·브라우저 구성과 데이터 경계를 설명합니다.

## 1. 구성 요소

```mermaid
flowchart LR
    B[PC / Mobile browser] -->|HTTP or HTTPS| G[Optional reverse proxy]
    G --> A[Node.js / Express API]
    B -. Direct LAN .-> A
    A --> L[(Library mount /library)]
    A --> D[(Persistent /app/data)]
    A --> W[Worker / Rust WASM]
    A --> I[Sharp / ImageMagick]
    A --> M[Custom metadata provider / Playwright]
    B --> O[(IndexedDB local library)]
    B --> S[Service Worker / offline app shell]
```

브라우저는 서버 API를 통해 허용된 작품과 계정 데이터를 읽습니다. 서버의 기본 소설 파일은 `/library`에 마운트되며, PWA의 로컬 작품은 브라우저 저장소에 보관합니다. 프록시는 선택 사항이며 직접 HTTP는 신뢰하는 내부망용입니다.

## 2. 소스 위치

| 경로 | 책임 |
| --- | --- |
| `server.js`, `server/app.js` | 진입점, 서버 초기화, 서비스 연결 |
| `server/config/` | 환경 설정·Origin·경로 |
| `server/routes/`, `server/middleware/` | API, 요청 검증, 인증 및 권한 |
| `server/services/` | 콘텐츠·서재·파일·메타데이터·이미지 처리 |
| `server/repositories/` | 카탈로그 등 저장소 계층 |
| `server/native/` | Rust/WASM 모듈 빌드 입력 및 처리 커널 |
| `public/scripts/rebuild/` | 웹 UI와 공통 리더, 상태·설정·동기화·로컬 기능 |
| `public/styles/`, `public/fragments/` | UI 스타일과 분할 로드되는 HTML |
| `public/sw.js` | 서비스 워커 및 오프라인 자산 관리 |
| `native-image-deps/` | 선택적 네이티브 이미지 의존성 잠금 |
| `tools/` | 빌드, 환경 마이그레이션, 회귀 검사, 패키징 |
| `install.sh`, `update.sh` | 설치·업데이트 진입점 |

## 3. 본문과 이미지 처리

TXT는 인코딩 감지·디코딩·전처리 후 청크 단위로 제공됩니다. 일러스트 ZIP은 프리셋에서 본문, 삽화 및 위치 정보를 해석합니다. UTF-16/fileChar 기준 위치는 페이지 표시·읽기 위치·삽화 연결에 중요하므로 변경 시 호환성을 검증해야 합니다. EPUB 및 이미지 ZIP은 해당 형식의 별도 로딩 경로를 사용합니다. 텍스트/이미지 리더 설정에는 공통 항목과 독립적인 항목이 있습니다.

대규모 서재의 카탈로그, 판본 지문·색인 및 본문 준비에는 캐시·Worker·선택적인 Rust/WASM 모듈을 이용합니다. 공유 자원 스케줄러는 직접 읽기 작업과 백그라운드 작업 간 경합을 줄이기 위해 사용됩니다. Sharp는 지원되는 이미지 변환에서 활용되고 다른 이미지 처리 경로는 보존됩니다. 실제 성능은 호스트·파일 형식·저장장치에 따라 달라집니다.

## 4. 저장소와 백업 경계

| 저장 위치 | 내용 | 백업 방식 |
| --- | --- | --- |
| 호스트 원본 폴더 → `/library` | 사용자 소설 및 이미지 원본, 실제 파일 휴지통 기본 위치 | NAS/호스트의 별도 백업 |
| 프로젝트 `data/` → `/app/data` | 계정·세션·읽기 기록·메타데이터·서버 캐시·카탈로그 | 서비스 정지 상태의 일관된 백업; 정식 업데이트 포함 |
| `.env` | 계정 부트스트랩 설정, 세션 비밀값, 연결 및 런타임 정책 | 비공개 권한으로 백업, 서버 데이터와 함께 보존 |
| 브라우저 IndexedDB | 로컬 서재, 기기별 저장 자료 및 오프라인 데이터 | 사용자 내보내기/백업; 서버 백업에 포함되지 않음 |
| Docker 이미지 및 생성 자산 | 실행 코드와 빌드 결과 | 대응 소스·잠금 파일·검증된 이미지 식별자 보존 |

SQLite WAL을 사용하는 서버 데이터는 로컬 영속 볼륨에 둡니다. 소설 원본은 읽기 전용이 기본이며, 데이터 볼륨은 쓰기가 필요합니다. 표준 업데이트 백업이 라이브러리 전체나 브라우저의 로컬 서재를 백업해 주는 것은 아닙니다.

## 5. 빌드와 배포 검증

설치기는 구성·호스트 권한·Docker 런타임을 검사하고 이미지 빌드/검증 및 헬스체크를 수행합니다. 업데이트는 프로젝트를 격리된 staging으로 복사하고 기존 환경 변수를 마이그레이션한 뒤 npm 잠금 파일, Rust/WASM, 프런트엔드 번들 및 회귀 검사, Docker 이미지·브라우저·네이티브 이미지 검사를 수행합니다. 검증된 산출물과 설정을 반영하며 배포 시 기존 서비스를 정지해 `data/`를 백업한 뒤 교체합니다. 정확한 단계 및 예외는 [업데이트](UPDATE.md)를 따릅니다.

프런트엔드 수정에는 esbuild 재컴파일과 자산/오프라인 증명 갱신이 필요합니다. 개발 및 검사 절차는 [품질 검증](QUALITY-VALIDATION.md)을 참고하세요.

## 6. 보안 및 운영 책임

인증, 사용자/폴더 접근 권한, Origin·CSRF 검증, 제한적인 프록시 신뢰, 읽기 전용 원본 정책을 함께 유지합니다. `.env`·사용자 상태·공급자 세션·개인 소설·운영 로그를 공개 저장소에 커밋하지 않습니다. ZIP 가져오기에는 형식별 경로·크기 등의 제약이 있습니다. 세부 운영 설정은 [환경 설정](environment.md), 보안 신고는 [SECURITY.md](../SECURITY.md)를 확인하세요.
