# 사이트 언어팩 묶음 / Site Language Pack Bundle

기본 언어팩은 `public/scripts/offline-language/*.mjs`에 들어 있습니다. 서버와 브라우저가 같은 사전 파일을 사용합니다. 서버 목록용 요약은 `server/resources/site-language-pack-index.json`에 있습니다.

서버에서 수정한 언어팩은 `data/site-languages/`의 JSON 파일로 저장됩니다. 기본 언어팩을 수정할 때는 사전 파일을 변경하고 다음 명령으로 목록 요약을 재생성합니다.

```sh
node server/resources/bundled-site-language-packs.js --write
```

## 설치

기본 언어팩은 서버에서 바로 사용할 수 있습니다. 편집용 JSON이 필요하면 프로젝트 루트에서 다음을 실행합니다.

```bash
sh tools/install_site_language_packs.sh
```

기존 JSON이나 백업이 있는 팩은 건너뜁니다. `SITE_LANGUAGE_PACK_SOURCE_DIR`로 가져오는 팩에도 같은 규칙이 적용됩니다. 기존 팩을 교체할 때는 `--overwrite`를 지정합니다.

기본 복사 위치:

```text
./data/site-languages
```

컨테이너 내부 기준:

```text
/app/data/site-languages
```

## 포함 언어

- Arabic (`ar`)
- Czech (`cs`)
- German (`de`)
- Greek (`el`)
- Spanish (`es`)
- French (`fr`)
- Hindi (`hi`)
- Indonesian (`id`)
- Italian (`it`)
- Japanese (`ja`)
- Malay (`ms`)
- Dutch (`nl`)
- Polish (`pl`)
- Portuguese Brazil (`pt-br`)
- Romanian (`ro`)
- Russian (`ru`)
- Swedish (`sv`)
- Thai (`th`)
- Turkish (`tr`)
- Ukrainian (`uk`)
- Vietnamese (`vi`)
- Chinese Simplified (`zh-cn`)
- Chinese Traditional (`zh-tw`)

## 품질 기준

- 기본 제공 23개 언어팩에 현재 소스 UI와 영어 사전의 전체 키를 포함합니다.
- v755에서 기본 제공 23개 언어팩 모두에 환경설정·리더·계정·수동 메타데이터·중복 판본·휴지통 등 고빈도 UI 문구 23개를 추가했습니다.
- 일본어는 v975에서 현재 소스 UI 및 영어 사전 전체로 확장했습니다(4,924개).
- 중국어 간체·번체는 v976에서 현재 소스 UI 및 영어 사전 전체로 확장했습니다(각 4,923개). 로그인·오프라인 안내도 포함합니다.
- 최근 하드웨어 안내 30개에 사용했던 20개 언어의 영어 대체 문구를 보완하고, 화면 조작 문구 7개를 23개 언어에 추가했습니다. 남아 있던 실제 영어 안내 문장도 보완했습니다.
- 제품명·공급자명·글꼴 이름·기술 식별자·코드 예제 및 각 언어에서도 같은 표기를 쓰는 차용어는 유지합니다. 새로 추가되는 문구가 번역되기 전에는 영어 대체 문구가 표시될 수 있습니다.
- 언어 선택 목록은 각 언어의 고유 이름을 유지하고 공통·개인 등 안내만 현재 UI 언어로 표시합니다.
- 작품명·본문·파일 이름·원본 진단값은 보존합니다. 한국어 외 언어의 개발자 디버그 리포트 설명은 영어 정책을 따릅니다.
- 자동 검사로 키 누락, 변수, HTML 구분자 및 실제 화면 표시를 확인합니다. 별도의 원어민 감수는 수행하지 않았습니다.

## 편집

관리자 페이지의 `언어팩` 탭에서 각 언어팩을 편집할 수 있습니다.

### v1217 coverage update
- 20개 언어에서 이미지 리더 및 읽기 위치·페이지 이동 문구 72개씩 추가하고 기존 동적 별칭 62개를 보정했습니다. 영어 사전 기준 명시적인 누락은 2,400개에서 960개로 감소했습니다. 일본어·중국어 간체·번체의 누락 키는 0개입니다. 남은 누락은 영어 fallback을 이용합니다. 원어민 감수는 하지 않았습니다.
