# TXT Reader → Munloom 운영 전환 (v1222)

새 이름: `/opt/munloom`, Compose 프로젝트/서비스/컨테이너 `munloom`, 이미지 `munloom:local`, Sharp 경로 `/opt/munloom-image`, 환경 변수 `MUNLOOM_*`, 신규 CLI `munloom`, 백업 `/opt/munloom-backups`.

## 신규 설치

`munloom/` 디렉터리가 포함된 ZIP을 `/opt`에 풀고 `cd /opt/munloom; bash install.sh`를 실행한다. 기존 서버에는 install.sh를 실행하지 않는다.

## 기존 설치 (표준 단일 서비스 Compose만 지원)

1. 기존 `/opt/txt-reader`를 덮어쓰거나 옮기지 않는다. 동일 서버의 `/opt/munloom`에 기존 설치 기능과 호환되는 소스 ZIP을 새로 푼다. 서로 다른 구성을 섞어 덮어쓰지 않는다. 기존 설치가 사용자 정의 Compose, 추가 네트워크, 외부 데이터 볼륨을 쓰면 자동 전환 대신 수동 검토한다.
2. `cd /opt/munloom; bash migrate.sh` — 사전 점검만 실행한다. 기존 환경값은 로그로 출력하지 않는다. 기존 `.env`, 서비스, data는 수정하지 않는다. 새 `.env`를 임시 파일로 준비해 Compose 설정과 실제 마운트를 비교한다. 기존 경로가 `/opt/txt_reader`라면 `--from /opt/txt_reader`를 지정한다.
3. 사전 점검 통과 후 `bash migrate.sh --apply` — 기존 서비스가 실행 중일 때 새 이미지의 전체 빌드 및 회귀 검증을 실행한다. 검증 후 기존 컨테이너 자동 재시작을 끄고 정지한다. 일관된 data를 새 위치로 `rsync -aHAX --numeric-ids` 복사하고 체크섬 비교한다. 새 컨테이너의 이미지, 마운트, healthz를 확인한다. 원본 `.env` 및 data는 삭제하지 않는다. 빌드·복사를 위한 여유 공간이 필요하다.
4. `docker compose ps; docker logs --tail 100 munloom; curl -fsS http://127.0.0.1:3000/healthz`로 확인한다. 기존 접속 Origin, 포트 및 라이브러리 경로는 그대로 유지한다. 리버스 프록시가 Docker DNS 이름 `txt_reader`를 사용했다면 `munloom`으로 변경하고 네트워크 연결을 별도로 검토한다. 호스트 IP:3000 연결이면 일반적으로 변경하지 않는다.
5. 이전 컨테이너는 정지 상태이고 restart=no로 보존한다. 실사용 검증 후 필요하면 `docker rm txt_reader`를 실행한다. 원본 데이터/백업은 수동으로 보관 또는 정리한다. 절대로 두 컨테이너를 동시에 실행하지 않는다. 새로운 서비스가 기록한 데이터가 생긴 이후에는 원본으로 자동 롤백하지 않는다.

## 실패 복구

`/opt/munloom/.migration-state.json`과 `.migration-pending`을 확인한다. 새 서비스 시작 전 실패 시 가능한 경우 기존 restart 정책을 복구하고 재시작한다. 새 서비스 시작 이후 실패 시 새 컨테이너를 정지하도록 시도하며, 기존 서비스는 자동 재시작하지 않는다. 새 데이터에 쓰기가 있었을 수 있기 때문이다. 강제 종료/전원 장애 시에도 상태를 확인하고 새 서비스가 완전히 정지했음을 확인한 뒤 관리자가 데이터 정합성과 재시작 여부를 결정한다. 재시도 전에 새 `.env`/data와 상태 파일을 별도 안전한 위치로 보존하고 원인을 해결한다. 스크립트는 기존 파일 또는 컨테이너를 자동 삭제하지 않는다.

## 보존되는 레거시 식별자

IndexedDB, localStorage, Cookie, PWA manifest identity, API 헤더/브라우저 메시지, 백업 포맷, 라이브러리 휴지통 및 표식 파일, 기존 빌드 ID `rebuild-v1222`, 역사적 테스트/문서, 기존 CLI alias `txt-reader`는 호환성 목적으로 유지한다. `.env` 키는 알려진 운영 변수만 변경한다. 충돌 및 레거시 키를 참조하는 보간식은 자동 수정하지 않고 실패 처리한다. 비밀번호·URL·외부 라이브러리 경로 자체는 변경하지 않는다.

검증된 npm 잠금 스냅샷 및 native-image-deps 패키지의 내부 이름은 증거와의 일치를 위해 유지합니다.

이 패키지는 운영 식별자 전환 후보본이다. 실제 Docker 전환은 복제 CT에서 먼저 검증한다. 이전 버전의 파일을 새 디렉터리에 덮어쓰지 않는다.

기존 검증 npm 스냅샷의 루트 패키지명은 이전 명칭입니다. 수동 의존성 갱신의 `--reuse-verified-locks`는 현재 Munloom 루트 manifest와 일치하지 않아 거부될 수 있습니다. 새 증거를 확보하기 전에는 검증 게이트를 우회하지 않습니다.
