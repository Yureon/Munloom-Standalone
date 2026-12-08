# Munloom

**Read. Keep. Connect.** — 이야기를 엮어 만드는 나만의 서재.

Munloom(문룸)은 보유한 소설과 만화를 브라우저에서 관리하고 읽는 웹 리더입니다. 서버 없이 이용하는 Standalone PWA와 직접 서버를 운영하는 셀프호스팅 방식 중 선택할 수 있습니다.

[English](README.en.md) · [설치](docs/INSTALL.md) · [업데이트](docs/UPDATE.md) · [환경 설정](docs/environment.md) · [사용자 가이드](docs/USER-GUIDE.md)

![Node.js 24](https://img.shields.io/badge/Node.js-24-339933) ![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED) ![PWA](https://img.shields.io/badge/Web-PWA-5A0FC8) ![License 0BSD](https://img.shields.io/badge/License-0BSD-blue)

## 이용 방식

| Standalone PWA | 셀프호스팅 |
| --- | --- |
| [Standalone 사용 가이드](docs/STANDALONE.md) · HTTPS 정적 사이트에서 실행 | [설치 가이드](docs/INSTALL.md) · Linux/Docker 서버에서 실행 |
| 기기 로컬 서재, 연결 파일, 지원 원격 저장소 | 서버 폴더 서재, 사용자 계정, 서버 관리 기능 |
| 서버 설치 불필요 · 브라우저 데이터 별도 백업 | 서버 설정·데이터·원본 별도 백업 |

Standalone은 파일 가져오기, 임시 열람, 원본 연결, 기기 저장소(OPFS), WebDAV·S3 호환 저장소·Google Drive·OneDrive·Dropbox·Box(Beta)를 지원합니다. 공급자와 브라우저에 따라 기능과 용량 제한이 다릅니다. 서재에서 파일을 가져오고, 오프라인 준비 완료 후 이용하세요. 원격 원본은 로컬 복사본이 아닙니다.

정적 사이트를 직접 배포하려면 [빌드 및 호스팅 안내](docs/STANDALONE.md#hosting-your-own-static-copy)를 참고하세요. 아래 설치 및 업데이트 명령은 셀프호스팅에만 해당합니다.

## 주요 기능

두 이용 방식의 주요 기능을 정리했습니다. 계정, 서버 관리 및 사용자 정의 서버 공급자 기능은 셀프호스팅 전용입니다.

| 영역 | 기능 |
| --- | --- |
| 서재 | 카드·폴더 트리·탐색기, 검색·필터·태그, 즐겨찾기 및 최근 읽기 |
| 텍스트 | TXT·EPUB, 단면·양면·스크롤, 목차·검색·북마크, 글꼴 및 간격 조절 |
| 이미지 | CBZ·이미지 ZIP, 좌우 읽기 방향, 밝기·대비·감마·반전·크롭 |
| 일러스트 | TXT와 삽화 ZIP, 본문 위치 연결 및 사용자 정의 가져오기 프리셋 |
| 오프라인 | PWA, 기기 로컬 서재, 가져오기·내보내기·백업 |
| 계정 | 다중 사용자, 폴더 접근 권한, 읽기 위치 및 설정 동기화 |
| 개인화 | 라이트·다크 테마, 터치·키보드·게임패드, 언어 설정 |
| 관리 | 표지·줄거리·태그 편집, 사용자 정의 메타데이터 공급자, 로그인 공지 및 배경 이미지 관리 |

## 셀프호스팅 빠른 시작

Linux 서버에 Docker Engine, Compose v2와 Buildx를 준비합니다. Ubuntu/Debian에서는 설치기가 필요한 도구를 준비할 수 있습니다. 소설 폴더와 데이터·빌드용 디스크 공간이 필요합니다. 소스 빌드에는 인터넷 연결이 필요합니다.

배포 소스 ZIP을 내려받아 `munloom/` 폴더를 원하는 위치에 풉니다. 아래는 `/opt/munloom`에 푼 경우의 예시입니다.

```bash
cd /opt/munloom
sudo bash install.sh
```

설치기에서 원본 폴더, 관리자 계정, 접속 주소 및 이미지 처리 엔진을 선택합니다. 기본 접속 주소는 `http://localhost:3000`입니다. 다른 기기에서 이용하려면 실제 접속 주소와 수신 범위를 설정하세요. 인터넷에 공개하는 경우 HTTPS 프록시와 방화벽을 사용합니다.

자세한 절차: [신규 설치 가이드](docs/INSTALL.md) · [환경 설정](docs/environment.md).

## 셀프호스팅 업데이트

기존 `.env`, `data/`와 원본 폴더를 보존하고 새 소스를 설치 경로에 반영한 뒤 실행합니다.

```bash
cd /opt/munloom
sudo bash update.sh
```

설치기를 다시 실행하지 않습니다. 사용자 지정 Compose 설정은 별도 보존하세요. 이전 TXT Reader 설치에서 전환하는 경우 [마이그레이션 가이드](docs/MIGRATE-MUNLOOM.md)를 사용합니다.

서버 백업에는 브라우저 로컬 서재와 원본 소설이 포함되지 않습니다. 각각 별도로 백업하세요.

## 문서

- [Standalone 사용자 가이드](docs/STANDALONE.md)
- [설치 및 문제 해결](docs/INSTALL.md) · [업데이트 및 복구](docs/UPDATE.md)
- [환경 변수와 접속 설정](docs/environment.md) · [사용자 가이드](docs/USER-GUIDE.md)
- [아키텍처](docs/ARCHITECTURE.md) · [기여 안내](CONTRIBUTING.md) · [보안 취약점 신고](SECURITY.md)

## 라이선스

Munloom의 자체 작성 코드는 [0BSD](LICENSE.md)로 제공되며 상업적·비상업적 사용, 수정 및 재배포를 허용합니다. 보증은 제공하지 않습니다. 제3자 구성요소는 각자의 라이선스를 따릅니다. [NOTICE](NOTICE.md) · [제3자 라이선스](THIRD-PARTY-NOTICES.md).
