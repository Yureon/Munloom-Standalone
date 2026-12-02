# 사이트 언어팩 / Site language packs

23개 언어의 전체 사전 JSON 가져오기용 복사본입니다. 서버와 오프라인 리더는 `public/scripts/offline-language/*.mjs`를 기준으로 사용합니다. 이번 v1222 검토에서 영어 기준 6,298개 키 중 언어별 누락 145개를 채웠습니다. 고유명사, 표준 및 일부 공용 용어는 영어와 동일할 수 있습니다. 자동 검증은 번역 키·변수·형식·서버/오프라인 정합성을 확인하며 원어민의 모든 문구 검수를 의미하지 않습니다.

기본 설치 명령: `sh tools/install_site_language_packs.sh` (내장 사전에서 내보내며 기존 설치된 언어팩을 덮어쓰지 않습니다). JSON은 명시적인 가져오기에 사용할 수 있습니다. 관리자 편집 번역과 사용 여부는 유지됩니다.

23 full JSON import dictionaries mirrored from the canonical bundled browser modules. All 6,298 English catalog keys are covered. Existing owner overrides are preserved; native-speaker review remains recommended.
