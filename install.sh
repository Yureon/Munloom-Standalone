#!/usr/bin/env bash
# First installation only. Existing installations must use update.sh.
set +x
set -Eeuo pipefail
umask 077
ROOT=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
cd "$ROOT"
[[ $ROOT != /opt/txt-reader && $ROOT != /opt/txt_reader ]] || { echo "Use /opt/munloom for new installations." >&2; exit 1; }
[[ ! -e .migration-pending ]] || { echo "Migration pending; do not run install.sh." >&2; exit 1; }
declare -A given=()
lang='' ui=auto yes=0 auto_docker=0 auto_update_tools=0 resume=0 library='' origin='' port=3000 bind=127.0.0.1 mode=direct mount=ro owner=owner_admin proxy_cidrs='' prebuilt='' image_engine=sharp
# Never inherit or export an operator-entered password.
unset install_password install_password_confirm
install_password='' install_password_confirm=''
log='' phase=preflight current_pid='' env_tmp='' started=$SECONDS done_count=0 total=7
usage(){ cat <<'EOF'
Munloom | INSTALL (new installation only)
Usage: bash install.sh [--resume] [--plain]
  Interactive by default; asks for configuration and missing host tools.
  Advanced / unattended options (normally unnecessary):
  --lang ko|en --yes --pretty
  --library /absolute/novels       Existing library directory (required)
  --origin http://localhost:3000   Exact public origin (no path)
  --port 3000                      Host port (container always 3000)
  --bind 127.0.0.1|0.0.0.0         Default: loopback only
  --mode direct|trusted-proxy|cloudflare-tunnel
  --proxy-cidrs CIDR[,CIDR...]      Required in proxy/tunnel modes
  --mount-mode ro|rw               Default: read-only
  --image-engine sharp|imagemagick Default: Sharp (including --yes)
  --owner owner_admin              Owner login ID; interactive prompt if omitted
                                   Password: enter privately or generate; --yes always generates
  --install-docker                 Allow distro APT Docker install/start (Ubuntu/Debian)
  --install-update-tools           Prepare host helpers and compatible Node/npm before install (Ubuntu/Debian)
  --image ghcr.io/owner/repo@sha256:DIGEST  Use a trusted, matching prebuilt image (optional)
  --resume                         Retry an unfinished install with unchanged .env; no existing container
  --help                           Show this help
Existing .env/data/containers are never overwritten. Docker-only install is supported; host Node/npm are required for later updates.
EOF
}
fail(){ printf 'ERROR: %s\n' "$*" >&2; [[ -z $log ]] || printf 'ERROR: %s\n' "$*" >> "$log"; exit 1; }
while (($#)); do
 case "$1" in
  --help|-h) usage; exit 0;; --yes) yes=1; shift;; --pretty) ui=pretty; shift;; --plain|--verbose) ui=plain; shift;; --install-docker) auto_docker=1; shift;; --install-update-tools) auto_update_tools=1; shift;; --resume) resume=1; shift;;
  --lang|--library|--origin|--port|--bind|--mode|--proxy-cidrs|--mount-mode|--owner|--image|--image-engine)
   (($#>=2)) && [[ $2 != --* ]] || fail "Missing value: $1"
   given[$1]=1
   case "$1" in --lang) lang=$2;; --library) library=$2;; --origin) origin=$2;; --port) port=$2;; --bind) bind=$2;; --mode) mode=$2;; --proxy-cidrs) proxy_cidrs=$2;; --mount-mode) mount=$2;; --owner) owner=$2;; --image) prebuilt=$2;; --image-engine) image_engine=$2;; esac; shift 2;;
  *) fail "Unknown option: $1";;
 esac
done
if [[ -e DEPENDENCY_REFRESH_PENDING || -L DEPENDENCY_REFRESH_PENDING ]]; then
 [[ ${MUNLOOM_DISPOSABLE_CI:-} == 1 && $ROOT == /var/tmp/munloom-ci.*/munloom ]] || fail 'Unqualified dependency candidate; do not install on a real host.'
fi
if [[ -z $lang ]]; then
 if (( !yes )) && [[ -t 0 ]]; then printf '\n  Munloom | INSTALL\n  1. 한국어\n  2. English\n  > '; read -r choice; case "$choice" in 1) lang=ko;; 2|'') lang=en;; *) fail 'Invalid language';; esac
 else case ${LANG:-} in ko*) lang=ko;; *) lang=en;; esac; fi
fi
[[ $lang == ko || $lang == en ]] || fail 'Language must be ko or en.'
env_template=.env.example
[[ $lang != en ]] || env_template=.env.example.en
[[ -z $prebuilt || $prebuilt =~ ^ghcr\.io/[a-z0-9][a-z0-9._/-]*@sha256:[0-9a-f]{64}$ ]] || fail 'Use a trusted GHCR image by immutable digest (not a tag).'
tr_msg(){ if [[ $lang == ko ]]; then printf '%s' "$1"; else printf '%s' "$2"; fi; }
[[ $ui != auto ]] || { if [[ -t 1 && ${TERM:-dumb} != dumb ]]; then ui=pretty; else ui=plain; fi; }
color=0; live=0; fill='#'; empty='-'
[[ $ui != pretty || ! -t 1 || ${TERM:-dumb} == dumb ]] || live=1
if ((live)) && [[ ! -v NO_COLOR ]]; then color=1; fi
case ${LC_ALL:-${LC_CTYPE:-${LANG:-C}}} in *[Uu][Tt][Ff]*8*) fill='█'; empty='░';; esac
paint(){ local c=$1; shift; if ((color)); then printf '\033[%sm%s\033[0m\n' "$c" "$*"; else printf '%s\n' "$*"; fi; }
bar(){ local a b n=$((20*done_count/total)); printf -v a '%*s' "$n" ''; printf -v b '%*s' "$((20-n))" ''; paint '1;36' "[${a// /$fill}${b// /$empty}] $((100*done_count/total))% ($done_count/$total)"; }
# Keep the setup prompts interactive; redraw the complete progress screen after
# configuration. No alternate-screen/cursor mode to restore on interrupt.
phase_label=''
install_frame(){
 ((live)) || return 0
 printf '\033[H\033[2J'
 paint '1;36' 'Munloom  |  INSTALL'
 printf '\n'; bar; printf '\n'
 paint 1 "  $phase_label"
 printf '  %s | %ss\n' "$phase" "$((SECONDS-started))"
 [[ -z ${1:-} ]] || printf '  %s\n' "$1"
 printf '\n  Log: %s\n' "$log"
}
begin(){ phase=$1; shift; phase_start=$SECONDS; phase_label=$(tr_msg "$1" "$2"); if ((live)); then install_frame; else printf '\n'; bar; paint 1 "  $phase_label"; fi; printf '[%s] phase=%s\n' "$(date -Is)" "$phase" >> "$log"; }
finish(){ done_count=$((done_count+1)); if ((live)); then install_frame "[OK] $phase ($((SECONDS-phase_start))s)"; else paint 32 "  [OK] $phase ($((SECONDS-phase_start))s)"; fi; }
step(){
 local rc=0 s=$SECONDS last=-15 spin='|/-\' n=0; local -a statuses
 # Only the phase is logged here; commands can include sensitive arguments.
 printf '\n===== phase=%s =====\n' "$phase" >> "$log"
 if [[ $ui == plain ]]; then
  if "$@" 2>&1 | tee -a "$log"; then statuses=("${PIPESTATUS[@]}"); else statuses=("${PIPESTATUS[@]}"); fi
  rc=${statuses[0]}; ((rc!=0)) || rc=${statuses[1]}
 else
  "$@" >> "$log" 2>&1 & current_pid=$!
  while kill -0 "$current_pid" 2>/dev/null; do
   if ((live)); then install_frame "${spin:n%4:1} $(tr_msg '작업 중' 'Working') | $((SECONDS-s))s"; n=$((n+1));
   elif ((SECONDS-s-last>=15)); then printf '  > %s | %ss\n' "$phase" "$((SECONDS-s))"; last=$((SECONDS-s)); fi
   sleep 1
  done
  wait "$current_pid" || rc=$?; current_pid=''; if ((live)); then install_frame "Step exit=$rc | $((SECONDS-s))s"; fi
 fi
 printf '[step] phase=%s exit=%s elapsed=%ss\n' "$phase" "$rc" "$((SECONDS-s))" >> "$log"
 ((rc==0)) || { printf 'ERROR: %s (exit=%s)\n' "$phase" "$rc" >&2; return "$rc"; }
}
cleanup(){ local rc=$?; trap - EXIT; set +e
 [[ -z $current_pid ]] || { kill -TERM "$current_pid" 2>/dev/null; wait "$current_pid" 2>/dev/null; }
 [[ -z $env_tmp ]] || rm -f -- "$env_tmp"
 if ((rc)); then paint '1;31' "  [FAILED] $phase | exit=$rc | $((SECONDS-started))s" >&2; [[ -z $log ]] || printf '  Log: %s\n' "$log" >&2; [[ ! -f .install-pending ]] || printf '%s\n' "  $(tr_msg '설정과 데이터는 보존했습니다. 컨테이너 생성 전 실패라면 --resume으로 재시도하세요.' 'Configuration and data preserved. If no container was created, retry with --resume.')" >&2; fi
 exit "$rc"
}
trap cleanup EXIT; trap 'exit 130' INT; trap 'exit 143' TERM
[[ $(id -u) == 0 ]] || fail 'Run as root (sudo bash install.sh).'
for c in bash flock timeout mktemp sha256sum od tr awk grep sed realpath stat chmod chown date sleep tee ln; do command -v "$c" >/dev/null || fail "Missing tool: $c"; done
for f in .env.example .env.example.en docker-compose.yml Dockerfile package.json package-lock.json .npmrc public/version.json tools/run-image-fixture.sh tools/prebuilt-source-proof.js tools/checks/v1222-shared-local-metadata-browser.js; do [[ -f $f && ! -L $f ]] || fail "Missing project file: $f"; done
[[ ! -e munloom/package.json ]] || fail 'Nested project detected; extract into the correct root.'
[[ $ROOT != *','* && $ROOT != *':'* && $ROOT != *'$'* && $ROOT != *$'\n'* ]] || fail 'Project path contains an unsupported character.'
# One installation per host; do not unlink the lock while it may be held.
exec 9>/run/munloom-install.lock; flock -n 9 || fail 'Another installation is running.'
if ((resume)); then
 [[ -f .install-pending && ! -L .install-pending && -f .env && ! -L .env && -d data && ! -L data ]] || fail 'No resumable fresh installation.'
 [[ $(cat .install-pending) == "$(sha256sum .env)" ]] || fail 'Pending configuration changed; inspect .env and finish manually.'
 for option in --library --origin --port --bind --mode --proxy-cidrs --mount-mode --owner --image-engine; do [[ ! -v given[$option] ]] || fail '--resume uses saved configuration, not new configuration arguments.'; done
 # The pending receipt binds these values to the original installation.
 image_engine=$(sed -n 's/^IMAGE_NATIVE_ENGINE=//p' .env)
 saved_sharp=$(sed -n 's/^MUNLOOM_INSTALL_SHARP=//p' .env)
 [[ $image_engine:$saved_sharp == sharp:1 || $image_engine:$saved_sharp == imagemagick:0 ]] || fail 'Invalid saved image engine configuration.'
else
 for p in .env data .install-pending; do [[ ! -e $p && ! -L $p ]] || fail "Existing $p; use update.sh for installed systems or --resume for a pending install."; done
fi
if ((!yes)) && [[ ! -t 0 ]]; then fail 'Non-interactive installation requires --yes.'; fi
if ((!resume)); then
 if [[ -z $library && $yes == 0 ]]; then printf '%s: ' "$(tr_msg '소설 폴더 절대 경로' 'Absolute library directory')"; read -r library; fi
 [[ $library == /* && -d $library ]] || fail 'Specify an existing absolute library directory with --library.'
 library=$(realpath -e -- "$library")
 [[ $library != / && $library != "$ROOT" && "$ROOT/" != "$library/"* && "$library/" != "$ROOT/"* ]] || fail 'Library must be separate from the project/data.'
 [[ $library != *','* && $library != *':'* && $library != *'$'* && $library != *"'"* && $library != *'\'* && $library != *$'\n'* && $library != *$'\r'* ]] || fail 'Library path contains unsupported Compose characters.'
 if [[ $yes == 0 ]]; then
  if [[ ! -v given[--owner] ]]; then
   while :; do
    printf '%s [owner_admin]: ' "$(tr_msg '관리자(Owner) 아이디' 'Owner login ID')"; read -r answer; owner=${answer:-owner_admin}
    [[ $owner =~ ^[a-z0-9][a-z0-9_.-]{2,31}$ ]] && break
    printf '%s\n' "$(tr_msg '영문 소문자·숫자로 시작하는 3~32자 ID를 입력하세요. (영문 소문자, 숫자, _, ., -)' 'Use 3–32 lowercase ASCII letters, digits, _, ., -; start with a letter or digit.')"
   done
  fi
  if [[ ! -v given[--mode] ]]; then
   while :; do
    printf '\n%s\n' "$(tr_msg '배포 방식 선택' 'Select deployment mode')"
    printf '  1. %s\n  2. %s\n  3. %s\n' "$(tr_msg '직접 접속 (HTTP, 내부망)' 'Direct access (HTTP, private network)')" "$(tr_msg '리버스 프록시 (NPM 등, HTTPS)' 'Trusted reverse proxy (NPM etc., HTTPS)')" "$(tr_msg 'Cloudflare Tunnel (HTTPS)' 'Cloudflare Tunnel (HTTPS)')"
    printf '%s [1]: ' "$(tr_msg '선택' 'Choice')"; read -r answer
    case "$answer" in ''|1|direct) mode=direct; break;; 2|trusted-proxy) mode=trusted-proxy; break;; 3|cloudflare-tunnel) mode=cloudflare-tunnel; break;; esac
    printf '%s\n' "$(tr_msg '1~3 중 선택하세요.' 'Choose 1–3.')"
   done
  fi
  if [[ ! -v given[--port] ]]; then printf '%s [3000]: ' "$(tr_msg '호스트 포트' 'Host port')"; read -r answer; port=${answer:-3000}; fi
  if [[ ! -v given[--bind] ]]; then printf '%s [127.0.0.1]: ' "$(tr_msg '수신 주소 (외부/LAN 연결: 0.0.0.0)' 'Bind address (LAN/external: 0.0.0.0)')"; read -r answer; bind=${answer:-127.0.0.1}; fi
  if [[ $mode != direct && ! -v given[--proxy-cidrs] ]]; then printf '%s: ' "$(tr_msg '실제 직전 프록시 IP/CIDR (쉼표 구분, 예: 192.168.1.10/32)' 'Actual immediate proxy IP/CIDRs (comma-separated, e.g. 192.168.1.10/32)')"; read -r proxy_cidrs; fi
  if [[ ! -v given[--image-engine] ]]; then
   while :; do
    printf '\n%s\n' "$(tr_msg '이미지 처리 엔진 선택' 'Select image processing engine')"
    printf '  1. %s\n  2. %s\n' "$(tr_msg 'Sharp (권장, 고속 이미지 처리 + ImageMagick 대체 경로)' 'Sharp (recommended, fast image processing + ImageMagick fallback)')" "$(tr_msg 'ImageMagick (기존 호환 엔진)' 'ImageMagick (legacy compatibility engine)')"
    printf '%s [1]: ' "$(tr_msg '이미지 엔진 선택' 'Image engine choice')"; read -r answer
    case "$answer" in ''|1|sharp) image_engine=sharp; break;; 2|imagemagick) image_engine=imagemagick; break;; esac
    printf '%s\n' "$(tr_msg '1 또는 2를 선택하세요.' 'Choose 1 or 2.')"
   done
  fi
  if [[ ! -v given[--mount-mode] ]]; then printf '%s [ro]: ' "$(tr_msg '소설 폴더 권한 (ro / rw)' 'Library mount mode (ro / rw)')"; read -r answer; mount=${answer:-ro}; fi
 fi
 [[ $port =~ ^[1-9][0-9]{0,4}$ ]] && ((port<=65535)) || fail 'Invalid host port.'
 [[ $bind == 127.0.0.1 || $bind == 0.0.0.0 ]] || fail 'Invalid bind address.'
 [[ $image_engine == sharp || $image_engine == imagemagick ]] || fail 'Invalid image engine: use sharp or imagemagick.'
 [[ $mount == ro || $mount == rw ]] || fail 'Invalid mount mode.'
 [[ $mode == direct || $mode == trusted-proxy || $mode == cloudflare-tunnel ]] || fail 'Invalid deployment mode.'
 [[ $owner =~ ^[a-z0-9][a-z0-9_.-]{2,31}$ ]] || fail 'Invalid owner ID (3..32 lowercase ASCII letters, digits, _, ., -).'
 if [[ -z $origin && $yes == 0 ]]; then
  if [[ $mode == direct ]]; then printf '%s [http://localhost:%s]: ' "$(tr_msg '실제 접속 주소 (LAN 접속 시 CT IP 입력)' 'Actual origin (use CT IP for LAN access)')" "$port"
  else printf '%s (https://reader.example.com): ' "$(tr_msg '외부 HTTPS 접속 주소' 'External HTTPS origin')"; fi
  read -r origin
 fi
 origin=${origin:-http://localhost:$port}; origin=${origin%/}
 [[ $origin =~ ^https?://[A-Za-z0-9][A-Za-z0-9.-]*(:[0-9]{1,5})?$ ]] || fail 'Invalid origin: use http(s)://hostname[:port], no path.'
 if [[ $origin =~ :([0-9]+)$ ]]; then op=${BASH_REMATCH[1]}; ((10#$op>=1 && 10#$op<=65535)) || fail 'Invalid origin port.'; fi
 if [[ $mode != direct ]]; then [[ $origin == https://* && $proxy_cidrs =~ ^[0-9A-Fa-f:./]+(,[0-9A-Fa-f:./]+)*$ ]] || fail 'Proxy mode requires HTTPS and explicit --proxy-cidrs.'; else [[ -z $proxy_cidrs && $origin == http://* ]] || fail 'Direct mode uses HTTP; HTTPS requires a configured proxy/tunnel.'; fi
 if [[ $mode == direct ]]; then printf '%s\n' "$(tr_msg '주의: 직접 HTTP 접속은 development 모드와 비 Secure 세션 쿠키를 사용합니다. 신뢰할 수 있는 내부망에서만 이용하세요.' 'Warning: direct HTTP uses development mode and non-Secure session cookies; use only on a trusted private network.')"; fi
 if ((!yes)); then
  # Single-quoted dotenv values are literal in Compose and Node's parseEnv.
  # Disallow quotes/backslashes that differ across parsers; never pass secrets in argv.
  while :; do
   printf '%s: ' "$(tr_msg '관리자 비밀번호 (입력 숨김, Enter: 자동 생성)' 'Owner password (hidden; Enter to generate)')"
   IFS= read -rs install_password; printf '\n'
   [[ -n $install_password ]] || break
   if ! (LC_ALL=C; [[ $install_password =~ ^[[:graph:]]{14,128}$ && $install_password != *"'"* && $install_password != *'\'* ]]); then
    printf '%s\n' "$(tr_msg '14~128자 ASCII 영문·숫자·기호를 사용하세요. 공백, 작은따옴표, 역슬래시는 제외합니다.' 'Use 14–128 printable ASCII characters, without spaces, single quotes or backslashes.')"; continue
   fi
   case "${install_password,,}" in change_this_to_14_chars_or_more|change_this_to_a_long_random_secret_32_chars_or_more|change_this_to_10_chars_or_more|your_password|your_local_password|txt-reader-dev-session-store-secret)
    printf '%s\n' "$(tr_msg '공개 예제 비밀번호는 사용할 수 없습니다.' 'Published example passwords are not allowed.')"; continue;; esac
   printf '%s: ' "$(tr_msg '비밀번호 재입력' 'Confirm password')"; IFS= read -rs install_password_confirm; printf '\n'
   if [[ $install_password == "$install_password_confirm" ]]; then unset install_password_confirm; break; fi
   unset install_password_confirm
   printf '%s\n' "$(tr_msg '비밀번호가 일치하지 않습니다. 다시 입력하세요.' 'Passwords do not match. Try again.')"
  done
  password_label=$(tr_msg '자동 생성' 'Generated')
  [[ -z $install_password ]] || password_label=$(tr_msg '직접 입력 (숨김)' 'Custom (hidden)')
  printf '\n  Library: %s (%s)\n  Mode: %s\n  Image engine: %s\n  Origin: %s\n  Bind: %s:%s\n  Owner: %s\n  Password: %s\n%s [y/N] ' "$library" "$mount" "$mode" "$image_engine" "$origin" "$bind" "$port" "$owner" "$password_label" "$(tr_msg '설치를 시작할까요?' 'Start installation?')"; read -r choice; [[ $choice == y || $choice == Y ]] || { trap - EXIT; exit 0; }; fi
fi
# Dockerfile validates the exact lock before npm ci. Reject incomplete source
# packages before creating persistent configuration, even without host Node.
install_sharp=0
if [[ $image_engine == sharp ]]; then
 install_sharp=1
 for f in native-image-deps/package.json native-image-deps/package-lock.json native-image-deps/check-lock.js; do
  [[ -s $f && ! -L $f ]] || fail "Sharp requires the bundled dependency file: $f"
 done
fi
log=$(mktemp /var/tmp/munloom-install.XXXXXXXX.log); chmod 600 "$log"
paint '1;36' '========================================================'; paint '1;36' '                 Munloom  |  INSTALL'; paint '1;36' '========================================================'
printf '  Log: %s\n' "$log"
# Explicit local Docker daemon; ignore ambient compose and app environment overrides.
unset DOCKER_CONTEXT DOCKER_TLS_VERIFY DOCKER_CERT_PATH COMPOSE_FILE COMPOSE_PROJECT_NAME COMPOSE_PROFILES COMPOSE_ENV_FILES COMPOSE_DISABLE_ENV_FILE
export DOCKER_HOST=unix:///var/run/docker.sock
while IFS= read -r key; do unset "$key"; done < <(awk '/^(# )?[A-Za-z_][A-Za-z0-9_]*=/{sub(/^# /,"");sub(/=.*/,"");print}' "$env_template")
# Commented optional defaults are not in the active template.
unset MUNLOOM_INSTALL_SHARP IMAGE_NATIVE_ENGINE SYSTEM_RESTART_ENABLED
build_timeout=${MUNLOOM_BUILD_TIMEOUT_SECONDS:-7200}; health_attempts=90; health_limit=${MUNLOOM_INSTALL_HEALTH_TIMEOUT_SECONDS:-300}
[[ $health_limit =~ ^[1-9][0-9]{0,3}$ ]] && ((health_limit>=30 && health_limit<=1800)) || fail 'Invalid health timeout (30..1800 seconds).'
[[ $build_timeout =~ ^[1-9][0-9]{0,4}$ ]] && ((build_timeout>=60 && build_timeout<=86400)) || fail 'Invalid build timeout.'
begin docker 'Docker 및 Compose 준비' 'Prepare Docker and Compose'
if ! command -v docker >/dev/null; then
 if ((!auto_docker && !yes)) && [[ -t 0 ]]; then printf '%s [y/N] ' "$(tr_msg '배포판 패키지로 Docker를 설치할까요?' 'Install Docker from distro packages?')"; read -r choice; [[ $choice != y && $choice != Y ]] || auto_docker=1; fi
 ((auto_docker)) || fail 'Docker is missing. Re-run with --install-docker or install Docker manually.'
 distro=$(awk -F= '$1=="ID"{gsub(/"/,"",$2);print $2}' /etc/os-release)
 [[ $distro == ubuntu || $distro == debian ]] || fail 'Automatic Docker installation supports Ubuntu/Debian only.'
 command -v apt-get >/dev/null && command -v apt-cache >/dev/null || fail 'APT unavailable.'
 step timeout --kill-after=15s "${build_timeout}s" apt-get update
 candidate(){ local p v; for p in "$@"; do v=$(LC_ALL=C apt-cache policy "$p" | awk '/Candidate:/{print $2;exit}'); [[ -n $v && $v != '(none)' ]] || continue; if [[ $p == docker-compose ]]; then [[ ${v#*:} == 2.* ]] || continue; fi; printf '%s\n' "$p"; return; done; return 1; }
 compose_pkg=$(candidate docker-compose-v2 docker-compose-plugin docker-compose) || fail 'No Compose v2 package in configured repositories.'
 buildx_pkg=$(candidate docker-buildx docker-buildx-plugin) || fail 'No Buildx package in configured repositories.'
 step timeout --kill-after=15s "${build_timeout}s" env DEBIAN_FRONTEND=noninteractive apt-get install -y docker.io "$compose_pkg" "$buildx_pkg"
fi
if ! timeout 30s docker info >> "$log" 2>&1; then
 ((auto_docker)) && command -v systemctl >/dev/null || fail 'Docker daemon unavailable. Check Docker service/LXC nesting.'
 step timeout --kill-after=5s 90s systemctl enable --now docker
fi
step timeout 30s docker info; step timeout 30s docker compose version; step timeout 30s docker buildx version
# Before writing any .env/data, optionally prepare the host used by update.sh.
if [[ -f tools/check-update-host.sh ]]; then
 if (( !auto_update_tools && !yes )) && [[ -t 0 ]] && ! bash tools/check-update-host.sh --local-only >> "$log" 2>&1; then
  printf '%s [Y/n] ' "$(tr_msg '향후 업데이트용 호스트 Node.js 및 도구를 준비할까요?' 'Prepare host Node.js and tools for future updates?')"
  read -r choice; case "$choice" in ''|y|Y) auto_update_tools=1;; esac
 fi
 if ((auto_update_tools)); then
  step timeout --kill-after=15s "${build_timeout}s" bash tools/check-update-host.sh --install-apt --install-node
 elif ! bash tools/check-update-host.sh --local-only >> "$log" 2>&1; then
  printf '%s\n' "$(tr_msg '[INFO] 호스트 업데이트 도구가 부족합니다. Docker 설치는 계속 진행하며, 이후 --install-update-tools 또는 check-update-host.sh를 사용하세요.' '[INFO] Update host prerequisites missing; Docker installation can continue. Use --install-update-tools or check-update-host.sh later.')"
 fi
elif ((auto_update_tools)); then fail 'Missing tools/check-update-host.sh'; fi
finish
begin config '설정 및 데이터 디렉터리 준비' 'Prepare configuration and data'
assert_no_container(){ local names; names=$(timeout 30s docker ps -a --filter 'name=^/munloom$' --filter 'name=^/txt_reader$' --format '{{.Names}}') || fail 'Cannot list Docker containers.'; [[ -z $names ]] || fail 'Existing Munloom or TXT Reader container; use update.sh or migrate.sh.'; }
assert_no_container
if ((!resume)); then
 randhex(){ od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }
 if [[ -n $install_password ]]; then password="$install_password"; custom_password=1
 else password=$(randhex 24); custom_password=0; [[ ${#password} == 48 ]] || fail 'Secure random generation failed.'; fi
 unset install_password
 secret=$(randhex 32); [[ ${#secret} == 64 ]] || fail 'Secure random generation failed.'
 export -n password secret
 env_tmp=$(mktemp "$ROOT/.env.install.XXXXXX")
 while IFS= read -r line || [[ -n $line ]]; do
  case "$line" in
   LOGINID=*) printf 'LOGINID=%s\n' "$owner";; LOGINPW=*) if ((custom_password)); then printf "LOGINPW='%s'\n" "$password"; else printf 'LOGINPW=%s\n' "$password"; fi;; SESSION_STORE_SECRET=*) printf 'SESSION_STORE_SECRET=%s\n' "$secret";; NODE_ENV=*) if [[ $mode == direct ]]; then printf 'NODE_ENV=development\n'; else printf 'NODE_ENV=production\n'; fi;;
   PORT=*) printf 'PORT=%s\n' "$port";; MUNLOOM_BIND_ADDRESS=*) printf 'MUNLOOM_BIND_ADDRESS=%s\n' "$bind";; DEPLOYMENT_MODE=*) printf 'DEPLOYMENT_MODE=%s\n' "$mode";; URL=*) printf 'URL=%s\n' "$origin";; APP_ORIGIN=*) printf 'APP_ORIGIN=%s\n' "$origin";;
   LIBRARY_PATH=*) printf "LIBRARY_PATH='%s'\n" "$library";; LIBRARY_MOUNT_MODE=*) printf 'LIBRARY_MOUNT_MODE=%s\n' "$mount";; TRUSTED_PROXY_CIDRS=*) if [[ -n $proxy_cidrs ]]; then printf 'TRUSTED_PROXY_CIDRS=%s\n' "$proxy_cidrs"; else printf '%s\n' "$line"; fi;; *) printf '%s\n' "$line";;
  esac
 done < "$env_template" > "$env_tmp"
 printf '\nMUNLOOM_INSTALL_SHARP=%s\nIMAGE_NATIVE_ENGINE=%s\n' "$install_sharp" "$image_engine" >> "$env_tmp"
 unset password secret
 # Atomic no-clobber creation; never chown a pre-existing directory.
 mkdir -m 770 data; chown 1000:0 data
 # Seed the same persisted language used by the Owner console. Never overwrite it on resume/update.
 mkdir -m 770 data/site-languages; chown 1000:0 data/site-languages
 (umask 077; set -o noclobber; printf "%s\n" "$lang" > data/site-languages/.default-language.conf)
 chown 1000:0 data/site-languages/.default-language.conf
 ln -- "$env_tmp" .env; rm -f -- "$env_tmp"; env_tmp=''
 (set -o noclobber; sha256sum .env > .install-pending)
else
 # Only parse our own unchanged single-line values; never source .env.
 library=$(sed -n "s/^LIBRARY_PATH='\(.*\)'$/\1/p" .env); origin=$(sed -n 's/^URL=//p' .env); port=$(sed -n 's/^PORT=//p' .env); bind=$(sed -n 's/^MUNLOOM_BIND_ADDRESS=//p' .env); mount=$(sed -n 's/^LIBRARY_MOUNT_MODE=//p' .env); mode=$(sed -n 's/^DEPLOYMENT_MODE=//p' .env); proxy_cidrs=$(sed -n 's/^TRUSTED_PROXY_CIDRS=//p' .env); owner=$(sed -n 's/^LOGINID=//p' .env)
 [[ -d $library ]] || fail 'Saved library path is unavailable.'
fi
compose=(docker compose --env-file "$ROOT/.env" --project-directory "$ROOT" -f "$ROOT/docker-compose.yml")
# Local overrides are never distributed or created implicitly. Accept the
# documented filename for fresh installs and resume; keep the base protections.
if [[ -e "$ROOT/docker-compose.override.yml" || -L "$ROOT/docker-compose.override.yml" ]]; then
 [[ -f "$ROOT/docker-compose.override.yml" && ! -L "$ROOT/docker-compose.override.yml" ]] || fail 'Unsafe Compose override file.'
 compose+=(-f "$ROOT/docker-compose.override.yml")
fi
step timeout 60s "${compose[@]}" config -q
image=$(timeout 60s "${compose[@]}" config --images) || fail 'Cannot resolve Compose image.'
[[ $image =~ ^[a-zA-Z0-9_./:-]+$ ]] || fail 'Expected exactly one Compose image.'
# Probe the production UID and mounts using the project's Node base before expensive compilation.
# The source image is fixed by Dockerfile; prebuilt mode uses the supplied immutable image.
base=$(awk '$1=="FROM" && $2 ~ /^node:[A-Za-z0-9._-]+$/ {print $2;exit}' Dockerfile)
[[ $base =~ ^node:[A-Za-z0-9._-]+$ ]] || fail 'Cannot resolve Node base image for preflight.'
probe_image=${prebuilt:-$base}
if [[ -n $prebuilt ]]; then step timeout --kill-after=15s "${build_timeout}s" docker pull "$prebuilt"; fi
library_bind="type=bind,src=$library,dst=/library"
[[ $mount != ro ]] || library_bind+=",readonly"
mount_probe='const fs=require("node:fs"); const p=fs.mkdtempSync("/app/data/.install-probe-");try{fs.writeFileSync(p+"/test","ok",{flag:"wx"});try{const d=fs.opendirSync("/library");d.closeSync();}catch(e){console.error("LIBRARY_READ_FAILED",e.code);throw e}if(process.argv[1]==="rw"){try{fs.accessSync("/library",fs.constants.W_OK);}catch(e){console.error("LIBRARY_WRITE_FAILED",e.code);throw e}}}finally{fs.rmSync(p,{recursive:true,force:true})}console.log("MOUNT_PROBE_OK")'
if ! step bash tools/run-image-fixture.sh --rm --network none --user 1000:0 --mount "type=bind,src=$ROOT/data,dst=/app/data" --mount "$library_bind" --entrypoint node "$probe_image" -e "$mount_probe" "$mount"; then
 printf '%s\n' 'Mount/runtime preflight failed. Check library UID 1000/GID 0, NAS ACL, and LXC AppArmor/nesting. No source files were changed.' >&2
 stat -c 'mode=%a uid=%u gid=%g path=%n' "$ROOT/data" "$library" >> "$log" || true
 fail 'Runtime or mount preflight failed; see private log.'
fi
if [[ -z $prebuilt ]]; then
 # Use the actual build driver, not merely docker info, to detect runc/BuildKit failures.
 if ! step timeout --kill-after=5s 120s bash -c 'printf "FROM %s\nRUN node -e \"console.log(123)\"\n" "$1" | docker build --progress=plain -' _ "$base"; then
  fail 'BuildKit preflight failed; check nested Docker/AppArmor configuration. Security policy was not changed.'
 fi
fi
finish
begin build 'Docker 이미지 준비 (빌드 또는 다운로드)' 'Prepare Docker image (build or pull)'
if [[ -z $prebuilt ]]; then
 step timeout --kill-after=15s "${build_timeout}s" "${compose[@]}" build munloom
else
 # Compare the image's frontend and backend source to the local source contract before tagging.
 step bash tools/run-image-fixture.sh --rm --network none --mount "type=bind,src=$ROOT/public,dst=/source/public,readonly" --mount "type=bind,src=$ROOT/tools,dst=/source/tools,readonly" --mount "type=bind,src=$ROOT/server,dst=/source/server,readonly" --mount "type=bind,src=$ROOT/server.js,dst=/source/server.js,readonly" --mount "type=bind,src=$ROOT/docker-entrypoint.sh,dst=/source/docker-entrypoint.sh,readonly" --mount "type=bind,src=$ROOT/package.json,dst=/source/package.json,readonly" --mount "type=bind,src=$ROOT/package-lock.json,dst=/source/package-lock.json,readonly" --entrypoint node "$prebuilt" /source/tools/prebuilt-source-proof.js /source /app # PREBUILT_SOURCE_OK
 pulled_id=$(timeout 30s docker image inspect -f '{{.Id}}' "$prebuilt")
 [[ $pulled_id =~ ^sha256:[0-9a-f]{64}$ ]] || fail 'Invalid pulled image ID.'
 step timeout 30s docker tag "$pulled_id" "$image"
fi
qualified=$(timeout 30s docker image inspect -f '{{.Id}}' "$image")
[[ -z $prebuilt || $qualified == "$pulled_id" ]] || fail 'Prebuilt image tag changed.' 
[[ $qualified =~ ^sha256:[0-9a-f]{64}$ ]] || fail 'Unable to identify built image.'
finish
begin verify '런타임 및 브라우저 저장소 검증' 'Qualify runtime and browser storage'
# Test the selected engine inside the exact image before starting the service.
# ImageMagick remains installed for fallback even when Sharp is selected.
step bash tools/run-image-fixture.sh --rm --network none --entrypoint node "$qualified" -e 'const r=require("node:child_process").spawnSync("convert",["-version"],{encoding:"utf8",timeout:5000});if(r.status!==0||!/ImageMagick/.test(r.stdout||""))throw Error("ImageMagick unavailable");console.log("INSTALL_IMAGEMAGICK_OK")'
if [[ $install_sharp == 1 ]]; then
 step bash tools/run-image-fixture.sh --rm --network none --entrypoint node "$qualified" -e '(async()=>{const a=require("node:assert/strict"),s=require("/opt/munloom-image/node_modules/sharp");a.equal(s.versions.sharp,require("/opt/munloom-image/package.json").dependencies.sharp);a.ok(s.versions.vips);const {data,info}=await s({create:{width:8,height:8,channels:3,background:"white"}}).resize(4,4).webp().toBuffer({resolveWithObject:true});a.equal(info.width,4);a.equal(info.height,4);a.equal(info.format,"webp");a.ok(data.length>0);console.log("INSTALL_SHARP_OK",s.versions.sharp,s.versions.vips)})().catch(e=>{console.error(e);process.exitCode=1})'
fi
if [[ $mode != direct ]]; then
 step bash tools/run-image-fixture.sh --rm --network none --entrypoint node "$qualified" -e 'const p=process.argv[1],a=p.split(","),r=require("./server/services/trusted-proxy-policy").parseTrustedProxyCidrs(p);if(a.length!==r.length||a.some((x,i)=>x!==r[i]||x.split("/").length>2||/\/0+$/.test(x)))throw Error("Invalid or overly broad proxy CIDRs");console.log("PROXY_CIDRS_OK")' "$proxy_cidrs"
fi
step bash tools/run-image-fixture.sh --rm --network none --entrypoint node "$qualified" tools/frontend-build-proof.js --outputs-only
step bash tools/run-image-fixture.sh --rm --network none --entrypoint node "$qualified" -e 'const a=require("node:assert/strict");a.equal(require("./server/services/library-shelf-bitmap").kernelStatus(),"rust-wasm");a.equal(require("./server/services/content-text-preprocessing").prepareKernelStatus(),"rust-wasm");console.log("RUNTIME_MODULES_OK")' 
step bash tools/run-image-fixture.sh --rm --network none --mount "type=bind,src=$ROOT/tools/checks/v1222-shared-local-metadata-browser.js,dst=/app/v1222-shared-local-metadata-browser.js,readonly" --entrypoint node "$qualified" /app/v1222-shared-local-metadata-browser.js
# Recheck the final image, not just the preflight base.
step bash tools/run-image-fixture.sh --rm --network none --mount "type=bind,src=$ROOT/data,dst=/app/data" --mount "$library_bind" --entrypoint node "$qualified" -e "$mount_probe" "$mount"
finish
begin launch '신규 컨테이너 실행' 'Start new container'
assert_no_container
[[ $(timeout 30s docker image inspect -f '{{.Id}}' "$image") == "$qualified" ]] || fail 'Image changed after qualification.'
[[ $(cat .install-pending) == "$(sha256sum .env)" ]] || fail 'Configuration changed during build.'
step timeout --kill-after=10s 180s "${compose[@]}" up -d --no-build --no-recreate munloom
[[ $(timeout 30s docker inspect -f '{{.Image}}' munloom) == "$qualified" ]] || fail 'Running image differs from qualified image.'
finish
begin health '서버 상태 및 배포 버전 확인' 'Verify health and release version'
build=$(awk -F'"' '/"buildId"/{print $4;exit}' public/version.json); [[ $build =~ ^rebuild-v[0-9]+$ ]] || fail 'Invalid package build ID.'
healthy=0
health_start=$SECONDS
for ((i=1;i<=health_attempts;i++)); do
 # Keep diagnostics bounded and free of response bodies or configuration secrets.
 if health_result=$(timeout --kill-after=2s 8s "${compose[@]}" exec -T munloom node -e 'fetch("http://127.0.0.1:3000/healthz",{signal:AbortSignal.timeout(3000)}).then(async r=>{if(!r.ok){console.log("HEALTH_HTTP_"+r.status);process.exitCode=1;return}const j=await r.json();if(!j.ok){console.log("HEALTH_NOT_READY");process.exitCode=1;return}if(j.packageBuild!==process.argv[1]){console.log("HEALTH_BUILD_MISMATCH");process.exitCode=1;return}console.log("HEALTH_OK")}).catch(e=>{const c=e.cause?.code||e.name;console.log("HEALTH_"+(/^[A-Za-z0-9_]+$/.test(c)?c:"ERROR"));process.exitCode=1})' "$build" 2>> "$log"); then
  printf '  %s\n' "$health_result" >> "$log"; healthy=1; break
 else
  health_rc=$?
 fi
 # Only known diagnostic tokens reach the console, not arbitrary container output.
 case "$health_result" in HEALTH_HTTP_[0-9][0-9][0-9]|HEALTH_NOT_READY|HEALTH_BUILD_MISMATCH|HEALTH_ECONNREFUSED|HEALTH_ECONNRESET|HEALTH_ETIMEDOUT|HEALTH_TimeoutError|HEALTH_SyntaxError|HEALTH_TypeError|HEALTH_ERROR) health_reason=$health_result;; *) health_reason="EXEC_EXIT_$health_rc";; esac
 printf '[health] attempt=%s/%s elapsed=%ss reason=%s exit=%s\n' "$i" "$health_attempts" "$((SECONDS-health_start))" "$health_reason" "$health_rc" >> "$log"
 if ((i==1 || i%5==0 || i==health_attempts)); then
  health_state=$(timeout --kill-after=2s 5s docker inspect -f '{{.State.Status}} restarts={{.RestartCount}} oom={{.State.OOMKilled}} exit={{.State.ExitCode}}' munloom 2>> "$log") || health_state=unavailable
  [[ $health_state =~ ^(created|running|restarting|removing|paused|exited|dead)\ restarts=[0-9]+\ oom=(true|false)\ exit=[0-9]+$ ]] || health_state=unavailable
  health_note="health $i/$health_attempts | $((SECONDS-health_start))s | $health_reason | $health_state"
  printf '%s\n' "$health_note" >> "$log"
  if ((live)); then install_frame "$health_note"; else printf '  > %s\n' "$health_note"; fi
 fi
 if ((SECONDS-health_start>=health_limit)); then printf '[health] deadline %ss reached\n' "$health_limit" >> "$log"; break; fi
 if ((i<health_attempts)); then sleep 3; fi
done
if ((!healthy)); then
 printf '%s\n' '===== Container startup logs (private install log) =====' >> "$log"
 timeout --kill-after=2s 10s "${compose[@]}" logs --no-color --tail=80 munloom >> "$log" 2>&1 || true
 fail 'Health/version check failed. See the private install log; container and data preserved.'
fi
[[ $(timeout 30s docker inspect -f '{{.Image}}' munloom) == "$qualified" ]] || fail 'Running image changed during health check.'
# Confirm port publishing from the host where curl is available, without proxy variables.
if command -v curl >/dev/null; then step timeout 15s curl --noproxy '*' --fail --silent --show-error --max-time 8 "http://127.0.0.1:$port/healthz" -o /dev/null; else printf '  [SKIP] host HTTP probe: curl unavailable\n'; fi
finish
begin complete '설치 결과 저장' 'Finalize installation'
rm -- .install-pending
finish; if ((!live)); then bar; fi; paint '1;32' "  INSTALL_OK | $build | $((SECONDS-started))s"
printf '  Image engine: %s\n' "$image_engine"
printf '  %s: %s\n  %s: %s\n  %s: %s\n  Log: %s\n' "$(tr_msg '접속 주소' 'Origin')" "$origin" 'Owner' "$owner" "$(tr_msg '관리자 비밀번호 저장 위치 (LOGINPW)' 'Owner password location (LOGINPW)')" "$ROOT/.env" "$log"
if [[ $mode != direct ]]; then printf '%s\n' "$(tr_msg '외부 HTTPS 프록시와 방화벽은 별도로 설정하고 실제 로그인까지 확인하세요.' 'Configure the external HTTPS proxy and firewall separately, then verify actual login.')"; fi
if [[ -f tools/check-update-host.sh ]] && bash tools/check-update-host.sh --local-only >> "$log" 2>&1; then
 printf '%s\n' "$(tr_msg '  이후 업데이트: bash update.sh' '  Future updates: bash update.sh')"
else
 printf '%s\n' "$(tr_msg '  업데이트 도구 준비 필요: bash tools/check-update-host.sh --install-apt --install-node' '  Prepare update tools: bash tools/check-update-host.sh --install-apt --install-node')"
fi
