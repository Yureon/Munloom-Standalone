# 환경 설정 레퍼런스

대상: v1222 (12.22.0). 실제 설정은 프로젝트 루트의 `.env`이며 [`.env.example`](../.env.example)은 주석이 포함된 기본 템플릿입니다. 신규 설치는 `bash install.sh`를 권장합니다. 기존 `.env`를 새 예제로 덮어쓰지 마세요.

## 1. 기본 원칙

- `.env`는 소유자만 읽을 수 있게 보관합니다 (`chmod 600 .env`). 비밀번호, 세션 비밀값, Tunnel 토큰은 공개 저장소와 이슈에 첨부하지 않습니다.
- 스위치는 `1`(활성) 또는 `0`(비활성)을 사용합니다. 일부 공통 파서는 `true/false`, `on/off`, `yes/no`도 지원하지만 모든 플래그에 적용되지는 않습니다.
- 단위: `_MS`는 밀리초, `_BYTES`는 바이트, `_MIB`는 MiB. 0·빈값의 의미는 각 주석을 우선합니다.
- 표준 Compose의 호스트 소설 경로는 `LIBRARY_PATH`, 컨테이너 내부 원본은 `/library`, 프로젝트 `data/`는 `/app/data`입니다. 호스트 바인딩과 컨테이너 수신 주소는 서로 다릅니다.
- 설치기 기본값과 수동 Compose의 예제 기본값은 일부 다릅니다. 예를 들어 신규 설치기는 Sharp·loopback을 선택하지만 수동 Compose에서 Sharp 미설정 시 ImageMagick이 사용됩니다.

## 2. 접속 모드와 보안

| 변수 | 허용·권장 값 | 설명 |
| --- | --- | --- |
| `DEPLOYMENT_MODE` | `direct`, `trusted-proxy`, `cloudflare-tunnel` | 오타는 서버 파서에서 direct로 처리됩니다. 설치기는 미지원 값을 거부합니다. |
| `NODE_ENV` | `development`, `production`, 빈값 | HTTP 내부망은 development; HTTPS 운영은 production. 빈값의 표준 Compose 기본은 production. production은 Secure 쿠키 및 비밀번호/비밀값 정책을 적용합니다. |
| `MUNLOOM_BIND_ADDRESS` | `127.0.0.1`, `0.0.0.0` (설치기 허용 값) | 호스트 포트 공개 범위. 신규 설치 기본은 loopback. 수동 템플릿은 0.0.0.0입니다. |
| `HOST` | 빈값, `0.0.0.0`, `127.0.0.1` 등 수신 주소 | Node가 컨테이너 내에서 수신하는 주소. Docker 내부를 loopback으로 제한하면 호스트 포트가 연결되지 않을 수 있습니다. |
| `PORT` | 1~65535 정수 (설치기) | 호스트 포트, 표준 Compose 내부는 3000 고정. |
| `URL`, `APP_ORIGIN` | `http(s)://host[:port]` | 정확한 사용 출처. 서버는 두 값을 합쳐 쉼표 구분 Origin 목록으로 판정합니다. 실제 사용하는 주소만 지정합니다. |
| `REQUIRE_STRICT_ORIGIN` | `0`, `1` | 운영 시 `1` 유지. |
| `TRUST_PROXY` | 빈값 또는 `0`/`false`/`off`/`no` | direct에서는 false. 프록시 모드에서 빈값은 CIDR 기반 Express 신뢰 정책, false 계열은 Express 및 인증·IP·Origin·OPDS의 전달 헤더 신뢰를 모두 해제합니다. 다른 값도 전체 신뢰가 아니라 CIDR 정책입니다. |
| `TRUSTED_PROXY_CIDRS` | 쉼표 구분 IPv4/IPv6 주소 또는 CIDR | 실제로 앱에 연결하는 직전 프록시만 좁게 지정. 서버는 `/0` 및 잘못된 CIDR이 포함된 명시적 설정을 신뢰하지 않습니다. 수동 기본 예시의 넓은 Docker CIDR을 무조건 신뢰하지 마세요. |
| `CLIENT_IP_HEADER` | 빈값 또는 신뢰 프록시가 재작성하는 헤더 이름 | trusted-proxy에서 예: `X-Real-IP`. cloudflare-tunnel은 신뢰된 직전 프록시에서 `CF-Connecting-IP` 우선. direct는 전달 헤더를 신뢰하지 않습니다. 단일 IP 헤더는 프록시가 덮어써야 합니다. X-Forwarded-For는 Express가 검증한 체인 결과를 사용합니다. |
| `ALLOW_CLOUDFLARE_INSIGHTS` | `0`, `1` | CSP의 Cloudflare 분석 스크립트 허용. 필요할 때만 활성. |
| `ALLOW_BLOB_WORKER` | `0`, `1` | blob Worker CSP 허용. 필요할 때만 활성. |
| `CLOUDFLARE_TUNNEL_TOKEN` | 빈값 또는 실제 Tunnel 토큰 | 별도 Tunnel Compose 예제 전용. 비밀값입니다. |

### 예시 A — 서버 자체에서만 접속

```dotenv
NODE_ENV=development
DEPLOYMENT_MODE=direct
MUNLOOM_BIND_ADDRESS=127.0.0.1
PORT=3000
URL=http://localhost:3000
APP_ORIGIN=http://localhost:3000
REQUIRE_STRICT_ORIGIN=1
```

### 예시 B — 신뢰할 LAN에서 접속

```dotenv
NODE_ENV=development
DEPLOYMENT_MODE=direct
MUNLOOM_BIND_ADDRESS=0.0.0.0
PORT=3000
URL=http://192.0.2.100:3000
APP_ORIGIN=http://192.0.2.100:3000
REQUIRE_STRICT_ORIGIN=1
```

192.0.2.0/24는 문서 전용 주소 대역입니다. 실제 서버 IP로 변경하세요. 인터넷 포트 포워딩 없이 내부망에서만 접근하게 구성합니다.

### 예시 C — 별도 리버스 프록시에서 HTTPS 전달

```dotenv
NODE_ENV=production
DEPLOYMENT_MODE=trusted-proxy
MUNLOOM_BIND_ADDRESS=0.0.0.0
PORT=3000
URL=https://reader.example.com
APP_ORIGIN=https://reader.example.com
REQUIRE_STRICT_ORIGIN=1
TRUST_PROXY=
TRUSTED_PROXY_CIDRS=192.0.2.10/32
CLIENT_IP_HEADER=
```

192.0.2.0/24는 문서 전용 주소 대역입니다. 예시 주소는 실제 직전 프록시 주소로 변경합니다. 동일 호스트 프록시라면 실제 연결 경로에 따라 loopback 바인딩이 적합할 수 있습니다. 여러 프록시를 거치는 경우 앱에 직접 연결하는 프록시를 신뢰 대상으로 지정합니다. 방화벽으로 앱의 직접 포트 접근을 차단하고, 프록시에서 전달 헤더를 안전하게 재작성합니다.

### 예시 D — cloudflared가 직접 연결하는 Tunnel

```dotenv
NODE_ENV=production
DEPLOYMENT_MODE=cloudflare-tunnel
URL=https://reader.example.com
APP_ORIGIN=https://reader.example.com
REQUIRE_STRICT_ORIGIN=1
TRUST_PROXY=
TRUSTED_PROXY_CIDRS=192.0.2.20/32
CLIENT_IP_HEADER=
```

실제 cloudflared 연결 주소와 배포 네트워크에 맞는 호스트 바인딩을 별도로 선택합니다. [Tunnel Compose 예제](../docker-compose.cloudflare-tunnel.example.yml)는 참고 구성으로, 자체 environment 및 네트워크가 `.env`의 일부 설정을 덮어쓸 수 있습니다. 그대로 적용하기 전에 실제 신뢰 CIDR을 확인하세요. 설치기 `--mode cloudflare-tunnel`만으로 Tunnel은 생성되지 않습니다. 표준 루트 업데이트는 표준 Compose 구성만 지원합니다.

## 3. 계정·데이터·파일 권한

| 변수 | 허용 값 및 기본값 |
| --- | --- |
| `LOGINID` | 설치기: 소문자 ASCII 영문·숫자·`_ . -`, 3~32자, 첫 글자 영문/숫자. 기본 `owner_admin`. |
| `LOGINPW` | 설치기: 14~128자 ASCII, 공백·작은따옴표·역슬래시 제외. 예제값 금지. 자동 생성 가능. |
| `OWNER_PASSWORD_MIN_LENGTH` | 서버 파서 10~128, 기본 14. 기존 비밀번호보다 높이면 로그인 또는 시작에 영향을 줄 수 있습니다. |
| `USER_PASSWORD_MIN_LENGTH` | 서버 파서 8~128, 기본 8. |
| `SESSION_STORE_SECRET` | 예제값이 아닌 최소 16자(운영 정책), 32자 이상 무작위 권장. 기존 설치의 값을 유지하세요. |
| `LIBRARY_PATH` | Compose 호스트 절대 원본 경로. 직접 Node 실행은 실제 서버 경로. |
| `LIBRARY_MOUNT_MODE` | `ro`(기본/권장), `rw`(실제 파일 변경 허용). 계정 권한 및 파일시스템 권한도 필요. |
| `MUNLOOM_DATA_DIR` | 표준 Compose에서는 `/app/data` 유지. 업데이트는 표준 `./data` 바인드만 지원합니다. |
| `LIBRARY_TRASH_PATH` | 빈값=원본 아래 `.txt-reader-trash`. 별도 폴더를 쓰려면 컨테이너 경로/쓰기 가능한 바인드를 추가. |
| `LIBRARY_CATALOG_STORAGE` | `sqlite`(기본/권장), `json`(기존 압축 카탈로그). SQLite 파일 및 sidecar가 남아 있으면 JSON 전환을 거부합니다. |
| `LIBRARY_FINGERPRINT_SQLITE`, `METADATA_SQLITE_SHARDS` | `1`(전환 활성), `0`(기존 저장소 전환 비활성). 커밋된 SQLite 저장소 다운그레이드 옵션이 아닙니다. |
| `SYSTEM_RESTART_ENABLED` | `0`, `1`. 표준 Compose 기본 1, 직접 Node 실행 기본 비활성. |

실제 파일 휴지통 변경은 원본 `rw`와 별도 쓰기 권한을 필요로 합니다. 기존 휴지통은 자동 이동되지 않습니다. SQLite 카탈로그의 JSON 전환은 서버를 정지하고 카탈로그와 WAL/SHM 등 sidecar를 보존한 뒤 전체 재구축해야 합니다. 데이터를 임의 삭제하지 마세요.

### 외부 디스크에 실제 파일 휴지통 연결

원본 및 대상 디렉터리에 쓰기 권한이 있을 때만 설정하세요. 미설정 시 원본 아래 `.txt-reader-trash`를 사용합니다. 상대 경로는 `LIBRARY_PATH` 아래에서 해석됩니다. 새 경로는 비어 있거나 아직 없는 전용 폴더여야 하며, 라이브러리 자체·상위 폴더·심볼릭 링크는 사용할 수 없습니다.

표준 Compose의 `.env` 예시:

```dotenv
LIBRARY_MOUNT_MODE=rw
LIBRARY_TRASH_PATH=/trash
```

기존 `docker-compose.yml`의 `munloom` 서비스 `volumes` 목록에 다음 항목을 **추가**합니다. 기존 `/app/data`, `/library` 바인드는 삭제하지 마세요.

```yaml
- /absolute/host/trash:/trash:rw
```

실제 호스트 경로의 UID 1000/GID 0 실행 계정 쓰기 권한을 확인하고, Compose 변경 사항을 별도로 보존합니다. 다른 파일시스템 간 이동은 검증 복사에 추가 공간과 시간이 필요합니다. 기존 휴지통 내용은 자동 이전되지 않으며 개인 휴지통(계정의 숨김 기록)과도 별개입니다.

## 4. 이미지 엔진

| 엔진 | `MUNLOOM_INSTALL_SHARP` | `IMAGE_NATIVE_ENGINE` |
| --- | --- | --- |
| Sharp (신규 설치 기본) | `1` | `sharp` |
| ImageMagick | `0` | `imagemagick` |

Sharp는 빌드에 포함되어 있어야 실행할 수 있습니다. ImageMagick은 Sharp 선택 시에도 대체 경로에 남습니다. 두 값을 수동으로 바꾸는 대신 `bash update.sh --sharp` 또는 `bash update.sh --imagemagick`으로 빌드·검증·설정을 함께 처리합니다. 기존 설정이 없는 수동 Compose는 ImageMagick 기본입니다. `METADATA_COVER_SHELF_THUMB_EXECUTABLE`은 컨테이너에서 실행 가능한 프로그램 이름/경로(`convert`, 환경에 따라 `magick`)입니다. `METADATA_PLAYWRIGHT_EXECUTABLE_PATH` 빈값은 내장 브라우저를 사용합니다. `METADATA_PLAYWRIGHT_NO_SANDBOX=0`을 기본으로 유지하고 필요 없이 샌드박스를 해제하지 않습니다.

## 5. 검색·텍스트·자원 정책

| `SEARCH_PERFORMANCE_PROFILE` | 설명 |
| --- | --- |
| `auto` | 기본값. 사용 가능 코어, 메모리 및 저장장치 프로필로 선택 |
| `safe` | 최소 수준의 동시 검색. 느린 저장장치/낮은 자원에 적합 |
| `balanced` | 균형형 |
| `fast` | 높은 동시성 |
| `aggressive` | 더 높은 동시성. 여유 있는 호스트에서 측정 후 선택 |
| `n100_2core` | 2코어에 맞춘 동시성 정책 |

`SEARCH_STORAGE_PROFILE`은 `auto`(기본), `local`(로컬), `network`(SMB/NFS 등), `slow`(느린 디스크) 중 선택합니다. `auto`가 실제 파일시스템 종류를 자동 감지한다는 의미는 아닙니다. `network`/`slow`는 자동 성능 프로필을 더 보수적으로 선택합니다. 미지원 프로필 값은 `auto`로 돌아갑니다. `SEARCH_SERVER_CORES=0`과 동시성 오버라이드의 `0`은 자동값입니다. 예를 들어 SMB 사용 시 다음부터 시작할 수 있습니다(튜닝 권장 예이며 벤치마크 결과는 아님):

```dotenv
SEARCH_PERFORMANCE_PROFILE=auto
SEARCH_STORAGE_PROFILE=network
SEARCH_SERVER_CORES=0
LIBRARY_FINGERPRINT_CONCURRENCY=1
```

`TEXT_FILE_ENCODING=auto`를 권장합니다. 특정 형식을 강제로 사용하려면 설치된 iconv-lite가 지원하는 인코딩 이름을 지정할 수 있습니다. 예: `utf8`, `utf16-le`, `utf16-be`, `utf32-le`, `utf32-be`, `cp949`, `euc-kr`, `shift_jis`, `cp932`, `euc-jp`, `gb18030`, `gbk`, `big5`, `windows-1252`, `windows-1251`. 모든 인코딩 조합의 자동 감지가 보장되지는 않습니다. `TEXT_FILE_ENCODING_CANDIDATES`는 쉼표 구분 후보 목록이며 비워 두면 기본 후보를 사용합니다. 일러스트 ZIP의 본문 인코딩은 별도 파일 형식 프리셋 규칙도 적용됩니다.

`RESOURCE_SCHEDULER_ENABLED=1`을 유지하고 `RESOURCE_SCHEDULER_BACKGROUND_MAX=0`(자동 1~2개)을 기본으로 사용합니다. 명시적 동시성은 1~8 범위로 제한됩니다. Rust/WASM 및 Worker 플래그는 주석의 0/1 설명을 참조하세요. 수치형 설정의 파서 범위는 확인 가능한 항목에 대해 템플릿에 명시되어 있습니다. 기본값을 먼저 사용하고 실제 부하를 측정하여 조정합니다.

## 6. 설정 변경 및 마이그레이션

새 소스 ZIP을 덮어쓴 뒤 표준 `bash update.sh`가 기존 값을 유지하면서 템플릿의 주석과 누락 기본값을 갱신합니다. 주석만 미리 정리하려면 Node 24 환경에서:

```bash
node tools/migrate_env.js --check
node tools/migrate_env.js
```

첫 명령은 검사만, 두 번째 명령은 원본을 보존하고 `.env.updated`를 생성합니다. 생성된 파일에는 비밀값이 있으므로 공유하지 마세요. 직접 적용할 경우:

```bash
node tools/migrate_env.js --apply
```

원본 `.env.backup-...`이 생성되며 기존 값 및 템플릿 밖의 변수도 보존합니다. `--from`, `--template`, `--out`으로 경로를 지정할 수 있습니다. `--apply`와 `--out`은 함께 쓰지 않습니다. Compose 변수 참조 순서가 바뀌어 의미가 변하면 적용을 중단합니다. 중복 변수는 마지막 활성 값이 유지되며 참조되는 중복은 별도 검토를 요구할 수 있습니다. `--check`는 환경 변수의 모든 운영 의미를 검증하는 명령은 아닙니다.

표준 Compose에서 런타임 환경만 수정했다면 먼저 `docker compose config -q`로 구성 문법을 확인하고 `docker compose up -d --no-build --force-recreate munloom`로 반영할 수 있습니다. 이미지 엔진 변경, 의존성 변경, 버전 업데이트는 반드시 정식 업데이트 절차를 사용하세요. `docker compose restart`만으로 새 `.env`가 주입되지는 않습니다. 운영 데이터를 보존하고 서비스를 재생성하기 전 필요한 백업을 확보합니다.

## 7. 호스트 전용 스크립트 변수

아래는 앱 `.env`의 일반 런타임 설정이 아니라 **실행하는 셸에 전달하는 설정**입니다.

| 변수 | 기본값 / 의미 |
| --- | --- |
| `MUNLOOM_BUILD_TIMEOUT_SECONDS` | 7200초, 60~86400; 설치/업데이트의 빌드 단계 제한 |
| `MUNLOOM_INSTALL_HEALTH_TIMEOUT_SECONDS` | 300초, 30~1800; 설치의 헬스체크 시간 제한 (개별 작업 제한만큼 초과 가능, 최대 90회) |
| `MUNLOOM_BACKUP_DIR` | `/opt/munloom-backups`; 업데이트 백업 경로, 프로젝트 외부 필수 |
| `MUNLOOM_ROOT` | 루트 `update.sh`의 디렉터리; 고급 자동화용 프로젝트 경로 |
| `NO_COLOR` | 설정 시 ANSI 색상 사용 안 함 (화면 전체 갱신 자체를 끄려면 `--plain`) |

예: `MUNLOOM_BUILD_TIMEOUT_SECONDS=14400 bash update.sh`. 실제 원인을 진단하기 전에 무작정 제한 시간을 늘리지 마세요. 자세한 사용법은 [업데이트](UPDATE.md)를 참고하세요.


## P0 proxy trust boundary (v1222)

- `TRUST_PROXY=` enables CIDR-based forwarding only in proxy modes; `0/false/off/no` disables all forwarded scheme and IP trust, including `CF-Visitor` and explicit `CLIENT_IP_HEADER`. Native socket TLS is still accepted.
- A nonempty CIDR list containing an invalid entry or `/0` trusts no peers. Empty or unset CIDRs default to loopback, including in all Compose examples. Existing explicit CIDRs are preserved. Prefer one exact immediate proxy IP (`/32` or `/128`); confirm the actual source after Docker/NAT.
- `X-Forwarded-Proto` must contain one scheme; a comma-separated or duplicate value is not accepted as HTTPS evidence. `CF-Visitor` fallback is only available in `cloudflare-tunnel` from a trusted immediate peer.
- Explicit client-IP headers must contain one valid IP. `X-Forwarded-For` uses Express's CIDR-validated chain. A trusted proxy must overwrite client-controlled forwarding headers; trust does not authenticate Cloudflare itself. Block direct backend and proxy bypass paths.
- Authentication, origin fallback, OPDS transport, diagnostics and IP rate limiting now share this policy. Test login through the normal external origin after updating.

English environment template: `.env.example.en` has the same assignments as `.env.example`. To migrate existing settings without overwriting values, run:

```sh
node tools/migrate_env.js --template .env.example.en --check
node tools/migrate_env.js --template .env.example.en --apply
```

The updater continues to use the Korean template by default. Comment-only changes do not require recreation.

### 환경설정 언어 및 고급 기본값

`install.sh --lang en`은 `.env.example.en`, `--lang ko`는 `.env.example`을 사용합니다. 업데이트는 기존 파일의 언어 표시를 자동 인식합니다. 고급 기본값은 주석 처리되어 필요한 경우에만 활성화합니다. 기존 사용자 설정은 자동 삭제하지 않습니다. 표준 Compose에서만 `node tools/migrate_env.js --prune-defaults --check`로 정리 대상을 확인한 뒤, 원할 때 `node tools/migrate_env.js --prune-defaults --apply`로 백업 후 적용하세요. 사용자 정의 Compose 및 셸 환경 덮어쓰기는 먼저 검토하세요.
