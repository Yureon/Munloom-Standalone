# 신규 설치 가이드

기존 설치는 [업데이트](UPDATE.md)를 사용하세요.

## 환경 준비

- Linux에서 Docker Engine, Compose v2, Buildx가 정상적으로 동작해야 합니다. 자동 APT 설치는 Ubuntu/Debian을 대상으로 합니다.
- 소설 원본 폴더는 프로젝트 외부에 준비합니다. Docker 내부 서비스는 UID 1000/GID 0으로 실행합니다.
- 최초 빌드에는 npm, Rust 및 Chromium 다운로드를 위한 인터넷 연결과 충분한 디스크 공간이 필요합니다. 호스트 Rust는 필요하지 않습니다. 호스트 Node/npm은 이후 업데이트에 필요하며 `--install-update-tools`로 신규 설치 시 함께 준비할 수 있습니다.

## 설치

```bash
# 배포 소스 ZIP의 munloom/을 /opt에 푼 경우
cd /opt/munloom
sudo bash install.sh
```

언어, 라이브러리 절대 경로, 관리자(Owner) ID, 배포 방식, 수신 주소, 포트, 실제 접속 Origin, `ro`/`rw` 및 비밀번호를 입력합니다. 기본값은 `owner_admin`, 127.0.0.1:3000, direct, ro, Sharp입니다.

이미지 처리 엔진은 1(Sharp, 기본값·권장) 또는 2(ImageMagick)에서 선택합니다. Sharp를 선택하면 `MUNLOOM_INSTALL_SHARP=1`, `IMAGE_NATIVE_ENGINE=sharp`가 저장되고 ImageMagick도 대체 경로로 유지됩니다. ImageMagick 선택 시 각각 `0`, `imagemagick`이 저장됩니다. `--yes`도 Sharp가 기본이며 자동화에서는 `--image-engine imagemagick`으로 변경할 수 있습니다. 설치기는 실행 전 선택한 엔진을 이미지 내부에서 검사합니다. 기존 설치의 `bash update.sh` 및 신규 설치의 `--resume`은 저장된 엔진을 유지합니다.

배포 방식은 1(직접 HTTP), 2(신뢰할 리버스 프록시), 3(Cloudflare Tunnel)에서 선택합니다. 2와 3은 실제 HTTPS Origin과 애플리케이션에 직접 접속하는 신뢰할 프록시의 IP/CIDR을 요구합니다. 별도 호스트의 리버스 프록시에서 전달하는 경우 수신 주소를 `0.0.0.0`으로 설정하고 방화벽으로 접근을 제한합니다. 여러 프록시를 거치는 경우 애플리케이션에 직접 연결하는 프록시를 기준으로 설정하세요. 설치기가 프록시나 터널 자체를 생성하지는 않습니다.

관리자 ID는 기존 정책대로 소문자 ASCII 영문·숫자·`_ . -` 조합 3~32자(첫 글자는 영문 또는 숫자)입니다. 비밀번호 입력은 숨겨지며 직접 입력 시 두 번 확인합니다. 14~128자의 ASCII 영문·숫자·기호를 허용하되, 공백·작은따옴표·역슬래시는 dotenv 파서 간 호환성을 위해 제외합니다. 공개 예제 비밀번호는 거부합니다. Enter만 입력하면 기존과 같이 48자리 무작위 16진수 비밀번호를 생성합니다. `--yes`에서도 자동 생성하며 `--owner`로 ID를 지정할 수 있습니다. 비밀번호를 명령줄 옵션으로 전달하지 않습니다. 비밀번호(`LOGINPW`)와 별도로 자동 생성된 세션 비밀값은 `.env`(0600)에 보존되며 설치 요약/로그에 출력하지 않습니다. `--resume`은 최초 설정을 그대로 사용합니다.

비대화형 내부망 예시(192.0.2.0/24는 문서 전용 주소 대역입니다. 주소와 폴더를 실제 값으로 바꾼 뒤 실행하세요):

```bash
sudo bash install.sh --lang ko --yes --pretty --install-docker --install-update-tools \
  --library '/srv/munloom-library' --port 3000 --bind 0.0.0.0 \
  --origin 'http://192.0.2.100:3000' --mount-mode ro
```

외부 서비스는 HTTPS 프록시/Tunnel을 별도로 설치하고 `--mode trusted-proxy` 또는 `--mode cloudflare-tunnel`, HTTPS `--origin`, 실제 프록시의 `--proxy-cidrs`를 사용합니다. direct HTTP는 development 및 비 Secure 쿠키를 사용하므로 인터넷에 공개하지 마세요. TLS, 프록시 및 방화벽을 자동 변경하지 않습니다.

`bash install.sh --help`에서 모든 옵션을 확인합니다. 대화형 터미널에서는 설정 입력 후 진행 화면 전체를 갱신합니다. `--plain`은 상세 출력이며 리다이렉션/파이프에서는 기본적으로 상세 출력으로 전환합니다. 상세 로그는 `/var/tmp/munloom-install.*.log`에 보존됩니다.

## 설치 인자 레퍼런스

기본 `bash install.sh`는 대화형 실행입니다. 값이 지정된 항목은 해당 질문을 생략할 수 있습니다. 비대화형 `--yes`는 필요한 경로와 배포 설정을 명시하고 관리자 비밀번호를 자동 생성합니다.

| 인자 | 허용 값 / 동작 |
| --- | --- |
| `--lang` | `ko`, `en` |
| `--yes` | 비대화형 설치; 비밀번호 자동 생성 |
| `--library` | 존재하는 원본 폴더의 절대 경로 |
| `--owner` | 3~32자 소문자 ASCII 영문·숫자·`_ . -`, 첫 글자는 영문/숫자 |
| `--mode` | `direct`, `trusted-proxy`, `cloudflare-tunnel` |
| `--origin` | `http(s)://host[:port]`, 경로 없음. direct는 HTTP, 프록시 모드는 HTTPS |
| `--port` | 1~65535, 기본 3000 |
| `--bind` | `127.0.0.1` (기본), `0.0.0.0` |
| `--proxy-cidrs` | 직전 프록시 주소/CIDR 쉼표 구분, 프록시 모드 필수, direct에서는 지정하지 않음 |
| `--mount-mode` | `ro` (기본), `rw` |
| `--image-engine` | `sharp` (기본), `imagemagick` |
| `--install-docker` | 지원 APT 환경에서 Docker 설치/시작 허용 |
| `--install-update-tools` | 호스트 업데이트 필수 도구와 Node/npm 준비 허용 |
| `--image` | 실제 신뢰된 `ghcr.io/owner/repo@sha256:...` digest, 대응 소스 필요; 게시된 이미지가 있을 때만 |
| `--resume` | 기존 .env 변경 없이 컨테이너 생성 전 중단된 설치 재개. 구성 변경 인자와 함께 사용하지 않음 |
| `--plain`, `--verbose` | 상세 로그 표시 |
| `--pretty` | 진행 화면 요청 |
| `-h`, `--help` | 사용법 출력 |

관리자 비밀번호는 명령줄로 전달하지 않습니다. 신규 설치 이후에는 `install.sh`로 운영 설정을 다시 생성하지 말고 [환경 설정](environment.md) 및 [업데이트](UPDATE.md)를 따릅니다.

## 설치 사전 검사 및 업데이트 준비

본격적인 빌드 이전에 동일한 UID/GID로 실제 Docker 런타임 및 `/library`, `/app/data` 마운트를 검사합니다. 소설 원본에는 파일을 생성하지 않으며, `rw`에서는 디렉터리 접근 권한만 확인하므로 NAS 서버의 실제 생성/삭제 권한은 운영자가 별도로 검증해야 합니다. 작은 Dockerfile 빌드로 BuildKit/runc 오류도 선행 확인합니다. 설치 헬스체크 재시도에는 기본 300초의 경과시간 상한(개별 요청/진단 제한 시간만큼 초과 가능)이 추가되었습니다. `MUNLOOM_INSTALL_HEALTH_TIMEOUT_SECONDS=600`으로 필요에 따라 조정할 수 있습니다(30–1800초, 최대 90회).

신뢰할 수 있는 사전 빌드 이미지가 별도로 제공되는 경우 `--image ghcr.io/owner/repo@sha256:<64자리 digest>`로 소스 컴파일을 생략할 수 있습니다. 반드시 신뢰할 수 있는 digest와 일치하는 배포 소스 ZIP을 사용하세요. 사전 빌드 이미지에 Sharp가 없으면 ImageMagick을 선택해야 합니다 (`--image-engine imagemagick`). 프런트엔드 빌드 증명과 백엔드 소스 비교 및 WASM·브라우저·마운트·헬스체크는 유지됩니다. 소스 ZIP을 삭제하지 마세요.

설치 전 `--install-update-tools`를 지정하면 Ubuntu/Debian에서 OS 보조 도구와 호환 Node/npm을 준비하고 검사합니다. 대화형 설치는 도구가 부족할 때 준비 여부를 묻습니다. Docker만 설치할 수도 있으며 그 경우 이후 업데이트 전에 `sudo bash tools/check-update-host.sh --install-apt --install-node`를 실행하세요. 호환 Node/npm이 있으면 유지하고, 없으면 Dockerfile의 Node 버전에 해당하는 공식 Linux 바이너리(x64/arm64)를 HTTPS로 내려받아 공식 SHA-256 목록과 대조합니다. 별도의 디렉터리와 /usr/local/bin 심볼릭 링크를 사용하며 기존 임의의 로컬 바이너리를 덮어쓰지 않습니다. 다운로드 또는 PATH 문제가 있으면 호스트 설치를 중단하고 수동 준비를 안내합니다.

## LXC 전용 AppArmor 예외 (선택)

기본 설치는 AppArmor 보호를 유지합니다. `docker-default` 로딩 오류가 확인된 환경에서만, 격리 약화 위험을 검토한 후 `docker-compose.lxc.override.example.yml`을 `docker-compose.override.yml`로 복사하여 명시적으로 사용합니다. 이미 override가 있으면 덮어쓰지 않습니다. 설치기는 이 파일을 함께 로드하며, 임시 검증 컨테이너 예외는 별도 환경 변수로 명시합니다.

```bash
cp -n docker-compose.lxc.override.example.yml docker-compose.override.yml
MUNLOOM_IMAGE_FIXTURE_APPARMOR=unconfined bash install.sh
```

설치 재개 시에도 같은 환경 변수를 사용합니다. 기본 `no-new-privileges:true`는 원본 Compose에서 유지됩니다. BuildKit 자체가 실행되지 않는 LXC 환경은 이 설정만으로 해결되지 않을 수 있으며, 호스트의 nesting/AppArmor 정책을 확인해야 합니다. 자세한 내용은 [업데이트 가이드](UPDATE.md)를 참조하세요.

## 실패 시

| 현상 | 조치 |
| --- | --- |
| Docker 데몬은 정상이나 runc/AppArmor 오류 | Proxmox 호스트의 nesting 및 LXC 런타임 정책 확인. `docker run --rm hello-world`와 최소 Dockerfile 빌드로 분리 진단. 보안 설정을 자동 해제하지 않습니다. |
| `/library` EACCES | 원본 디렉터리 UID/GID와 읽기/탐색 권한 확인. rw이면 쓰기 권한도 필요합니다. NAS 측 ACL과 클라이언트 마운트 권한은 별개입니다. |
| EXDEV 번들 이동 오류 | 최신 빌드 스크립트에는 EXDEV 복사 대체 경로가 포함됩니다. 최신 소스 사용 여부를 확인합니다. |
| 헬스체크 대기 | `docker compose ps -a`, `docker compose logs --tail=100 munloom`, 실제 포트의 `/healthz` 및 최신 설치 로그를 확인합니다. |

CIFS 예시 (`/etc/fstab`의 실제 공유/인증 파일/경로에 맞춰 적용):

```fstab
//nas.example.com/books /srv/munloom-library cifs credentials=/etc/samba/munloom-example.credentials,vers=3.1.1,uid=1000,gid=0,forceuid,forcegid,file_mode=0644,dir_mode=0755,iocharset=utf8,_netdev,nofail 0 0
```

NAS 인증정보를 저장소에 커밋하지 마세요. 마운트 변경 전 사용하는 서비스를 확인하고, `findmnt -T /srv/munloom-library` 및 `ls -ldn /srv/munloom-library`로 검사합니다. NAS가 접속되지 않아 빈 로컬 폴더로 대체되지 않았는지 확인합니다. 라이브러리 권한을 무조건 777로 바꾸지 마세요.

컨테이너 생성 전에 실패했다면 기존 `.env`를 수정하지 않고 원인을 해결한 후:

```bash
sudo bash install.sh --resume
```

이미 컨테이너가 올라왔으면 삭제/재설치하지 말고 서비스 상태와 로그를 확인합니다. `--resume`은 기존 컨테이너가 있거나 `.env`가 변경되면 차단합니다. 설치 성공 판정이 지연될 수 있으나 실제 접속 가능 여부와 스크립트 종료 여부는 구분합니다.

## 확인

```bash
docker compose ps -a
curl --max-time 5 -sS http://127.0.0.1:3000/healthz
```

호스트 포트를 변경했다면 URL에도 반영하세요. 최초 설치는 빌드 증명·브라우저 저장소 fixture·마운트·헬스체크를 검사하지만 전체 릴리스 회귀 검사는 수행하지 않습니다.

### 환경설정 언어 및 고급 기본값

`install.sh --lang en`은 `.env.example.en`, `--lang ko`는 `.env.example`을 사용합니다. 업데이트는 기존 파일의 언어 표시를 자동 인식합니다. 고급 기본값은 주석 처리되어 필요한 경우에만 활성화합니다. 기존 사용자 설정은 자동 삭제하지 않습니다. 표준 Compose에서만 `node tools/migrate_env.js --prune-defaults --check`로 정리 대상을 확인한 뒤, 원할 때 `node tools/migrate_env.js --prune-defaults --apply`로 백업 후 적용하세요. 사용자 정의 Compose 및 셸 환경 덮어쓰기는 먼저 검토하세요.

### 서버 기본 언어 및 로그인 언어

신규 설치에서 선택한 언어(한국어 또는 English)는 최초 서버 기본 언어가 됩니다. Owner 콘솔 상단의 **서버 기본 언어**를 변경하면 서버에 저장되며 다음 로그인 화면부터 반영됩니다. 로그인 화면은 이전 사용자의 언어보다 서버 언어를 우선합니다. 일반 사용자가 `서버 기본 언어`를 선택하면 서버 설정을 따르고, 명시적으로 선택한 개인 언어와 오프라인 수동 언어는 유지됩니다. Owner가 브라우저 언어를 선택하면 각 브라우저의 기본 언어를 사용합니다. 기존 서버의 저장된 기본 언어는 유지되며 저장값이 없으면 브라우저 기본값을 사용합니다. 로그인에 적용한 활성 공통 언어팩은 비로그인 상태에서도 해당 사전을 읽을 수 있으므로 민감한 정보를 번역값에 넣지 마세요. 네트워크 장애 시 마지막 서버 언어 캐시를 활용합니다.

## Munloom 운영 식별자 및 기존 서버 전환

신규 설치: ZIP의 `munloom/`을 `/opt/munloom/`에 풀고 `bash install.sh`를 실행합니다. 기존 TXT Reader 서버는 일반 덮어쓰기 대신 `bash migrate.sh`의 사전 점검과 `bash migrate.sh --apply`를 사용합니다. 자세한 절차와 실패 시 복구 방법은 [마이그레이션 가이드](MIGRATE-MUNLOOM.md)를 참조하세요. 기존 IndexedDB, localStorage, 쿠키, 라이브러리 표식/휴지통 및 백업 포맷은 데이터 호환성을 위해 유지합니다.
