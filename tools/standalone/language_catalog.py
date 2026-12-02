"""Standalone-only locale overlay: inventory literal bilingual UI pairs, preserve native packs.
No network, no machine translation service, no mutation of public/ or site-language-packs/.
"""
import ast, json, re
from pathlib import Path
HERE=Path(__file__).resolve().parent
PAIR=re.compile(r'''(?=('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*")\s*,\s*('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"))''')
HANGUL=re.compile('[가-힣]')
UI_FILES=('source-ui','folder-browser','unified-search','standalone-library','remote-library-ui','remote-options','remote-backup','remote-split','cloud-ui','portable-backup','portable-sync','split-backup')
# Ternary-selected labels and generated settings that are not consecutive literals.
EXTRA={
 '연결 파일':'Linked files','일반 서재':'Local library','다시 연결하여 읽기':'Reconnect and read','이어 읽기':'Resume reading',
 '저장된 위치 있음':'Saved position available','최근 열기 기록':'Recently opened',
 '보관본 삭제':'Delete stored copy','연결 기록 제거':'Forget connection',
 '분할 본문 읽기':'Read in text blocks','부분 읽기 (압축 파일)':'Read archive by range',
 '연결이 해제되었습니다.':'Disconnected',
 '앱 모양, 읽기 화면, 조작, 표시, 데이터 설정을 탭별로 조정합니다.':'Adjust appearance, reading, controls, display and data settings.',
 '앱 모양, 읽기 화면, 조작과 표시, 데이터 설정을 조정합니다.':'Adjust appearance, reading, controls, display and data settings.',
 '독서 데이터 · 백업':'Reading data · backups',
 '읽기 위치·북마크·최근 열람은 이 브라우저에 저장됩니다. 기기 간 전송은 서재의 백업 및 동기화 메뉴에서 실행합니다.':'Reading positions, bookmarks and recent books are stored in this browser. Use Backups & device sync in the library to transfer data.',
 '데이터 관리':'Data management','독서 기록과 설정을 관리합니다.':'Manage reading history and settings.',
 '독서 기록과 사용자 CSS를 관리합니다.':'Manage reading history and custom CSS.',
 '독서 데이터와 사용자 CSS를 관리하고 필요한 경우에만 개발자 진단 도구를 엽니다.':'Manage reading data and custom CSS; open diagnostics when needed.',
 '이 브라우저의 화면 스타일을 편집합니다.':'Edit display styles in this browser.',
 '독서 데이터와 설정을 관리합니다.':'Manage reading data and settings.',
 '성인 표시를 끄면 이 태그에 해당하는 작품을 숨깁니다.':'Hide books matching these tags when adult content is disabled.',
 'TXT 추가 후 바로 읽기':'Import TXT and read','데이터':'Data','이 브라우저':'This browser',
}
# Reuse only semantically equivalent common dictionary entries. No fuzzy matching.
ALIASES={'일반 서재':'로컬 서재','처리 중…':'처리 중','검색 목록 새로고침':'목록 새로고침','최근 목록 새로고침':'목록 새로고침',
 '오프라인 앱 준비 완료':'오프라인 준비 완료'}

def legacy_maps():
 text=(HERE/'labels.mjs').read_text();keys=ast.literal_eval(re.search(r'const keys=(\[.*?\]);',text).group(1));out={}
 for line in text.splitlines():
  match=re.fullmatch(r"\s*([a-z]+|'[a-z-]+'):(.*?),?",line)
  if not match:continue
  code=match[1].strip("'");value=match[2].rstrip(',');parts=ast.literal_eval(value).split('|')
  if len(parts)!=len(keys):raise ValueError('invalid legacy row '+code)
  out[code]=dict(zip(keys,parts))
 if len(out)!=23:raise ValueError('legacy locale count')
 return out

def inventory():
 result=dict(EXTRA)
 for name in UI_FILES:
  for m in PAIR.finditer((HERE/(name+'.mjs')).read_text()):
   ko,en=map(ast.literal_eval,m.groups());ko,en=ko.strip(),en.strip()
   if not HANGUL.search(ko) or HANGUL.search(en):continue
   if not en:raise ValueError('empty English '+ko)
   if ko in result and result[ko]!=en and ko!='연결 파일':raise ValueError('ambiguous label '+ko+': '+result[ko]+' / '+en)
   result.setdefault(ko,en)
 return dict(sorted(result.items()))

def locale_overlays(public):
 english=inventory();legacy=legacy_maps();authored=json.loads((HERE/'stage19-labels.json').read_text());keys=authored['keys'];rows=authored['rows'];native={};coverage={}
 if len(set(keys))!=len(keys) or set(rows)!=set(legacy):raise ValueError('locale coverage mismatch')
 if not set(keys)<=set(english):raise ValueError('missing English source key')
 # Keyed additions, not positional translations. A changed source requires
 # review before the overlay may be published with outdated safety wording.
 supplement=json.loads((HERE/'stage24-labels.json').read_text())
 source_words=supplement['source']; additions=supplement['locales']
 if set(additions)!=set(legacy):raise ValueError('supplement locale coverage mismatch')
 if any(english.get(k)!=v for k,v in source_words.items()):raise ValueError('stage24 source wording changed')
 if set(source_words)!=set().union(*(set(v) for v in additions.values())):raise ValueError('supplement source coverage mismatch')
 for code,old in legacy.items():
  prefix='export default ';source=(public/'scripts/offline-language'/f'{code}.mjs').read_text().strip();assert source.startswith(prefix) and source.endswith(';')
  pack=json.loads(source[len(prefix):-1]);common=pack['map'];vals=rows[code].split('|')
  if len(vals)!=len(keys) or not all(x.strip() for x in vals):raise ValueError('invalid locale '+code)
  extra=dict(old);extra.update(zip(keys,vals))
  for ko,alias in ALIASES.items():
   if ko not in extra and ko not in common and alias in common:extra[ko]=common[alias]
  for ko,value in additions[code].items():
   if ko not in source_words or not isinstance(value,str) or not value.strip() or value in (ko,english[ko]):raise ValueError('invalid supplement '+code+': '+ko)
   if ko in extra or (common.get(ko) and common[ko]!=english[ko]):raise ValueError('supplement would replace existing translation '+code+': '+ko)
   # Keep the legacy maps and existing common dictionary intact.
   extra[ko]=value
  # Existing exact source translation is authoritative unless it is an explicit Standalone overlay.
  translated={k for k in english if (extra.get(k) or common.get(k)) and (extra.get(k) or common.get(k))!=english[k]}
  coverage[code]={'native':len(translated),'englishFallback':len(english)-len(translated)}
  native[code]=extra
 return english,native,coverage
