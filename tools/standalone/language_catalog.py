"""Standalone-only locale overlay: inventory literal bilingual UI pairs, preserve native packs.
No network, no machine translation service, no mutation of public/ or site-language-packs/.
"""
import ast, json, re
from pathlib import Path
HERE=Path(__file__).resolve().parent
PAIR=re.compile(r'''(?=('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*")\s*,\s*('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"))''')
HANGUL=re.compile('[가-힣]')
UI_FILES=('source-ui','provisional-engine-ui','folder-browser','unified-search','standalone-library','remote-library-ui','remote-options','remote-backup','remote-split','cloud-ui','portable-backup','portable-sync','split-backup')
# Ternary-selected labels and generated settings that are not consecutive literals.
EXTRA={
 '같은 Dropbox 폴더에서 기기마다 다른 파일명을 사용하세요. 암호화 필수, 최대 2 MiB. 서재가 보이는 동안 1분마다 동기화하며 토큰과 암호는 저장하지 않습니다.':'Use a different filename for each device in the same Dropbox folder. Encryption required, up to 2 MiB. Sync every minute while the shelf is visible; tokens and passphrases are not saved.',
 # Retired UI captions retained for existing locale-pack compatibility.
 'Gateway HTTPS 주소':'Gateway HTTPS URL',
 'Gateway 사용자 이름':'Gateway username',
 'Gateway 비밀번호':'Gateway password',
 '관리자가 검증한 전용 HTTPS Gateway 주소와 Gateway 계정을 사용하세요. 스냅샷은 먼저 전체 파일을 서버에 저장하며, 만료 또는 오류 시 다시 연결하거나 전체 다운로드를 이용하세요.':'Use an administrator-qualified dedicated HTTPS Gateway and Gateway credentials. A snapshot first stores the full file on the server; if it expires or fails, reconnect or use full download.',
 '스냅샷 부분 읽기 (실험적)':'Snapshot range reading (experimental)',
 'Microsoft SPA 앱 ID (선택)':'Microsoft SPA application ID (optional)',
 '등록된 SPA 앱 ID와 읽기 권한이 필요합니다. 리디렉션 URI:':'Requires a registered SPA application ID and read permission. Redirect URI:',
 '인증 완료 · 연결 버튼을 누르세요.':'Authorized · press Connect.',
 'Google 웹 OAuth 클라이언트 ID (선택)':'Google Web OAuth client ID (optional)',
 '웹 OAuth 클라이언트와 Drive API 설정이 필요합니다. 승인된 JavaScript 원본:':'Requires a Web OAuth client and Drive API. Authorized JavaScript origin:',

 # Preserve historical translations for previously published field captions.
 'HTTPS 폴더 또는 버킷 주소 (/로 끝남)':'HTTPS folder or bucket URL (ending in /)',
 'S3 시작 접두어 (선택, /로 끝남)':'S3 starting prefix (optional, ending in /)',

 '실험적 연결입니다. 관리자가 검증한 읽기 전용 HTTPS Gateway 주소와 Gateway 계정을 사용하세요. 부분 읽기는 아직 지원하지 않습니다.':'Experimental connection. Use an administrator-qualified read-only HTTPS Gateway URL and Gateway credentials. Range reading is not yet supported.',
 '검색 목록 새로고침':'Refresh search list',
 '직접 입력':'Manual entry',
 '등록 목록과 최근 원격 기록에 없는 작품 정보만 정리합니다. 원본 파일은 삭제하지 않습니다.':'Clean up annotations absent from registered sources and recent remote history. Original files are not deleted.',
 '등록 작품의 정보와 표지를 암호화하여 동기화합니다.':'Synchronize registered book information and covers with encryption.',
 '연결 파일':'Linked files','일반 서재':'Local library','다시 연결하여 읽기':'Reconnect and read','이어 읽기':'Resume reading',
 '저장된 위치 있음':'Saved position available','최근 열기 기록':'Recently opened',
 '기기 저장본 있음':'Device copy available','기기 저장본 열기':'Open device copy',
 '보관본 삭제':'Delete stored copy','연결 기록 제거':'Forget connection',
 '읽기':'Read','탐색':'Browse','원본 내보내기':'Export original','일반 서재에 복사':'Copy to local library',
 '분할 본문 읽기':'Read in text blocks','부분 읽기 (압축 파일)':'Read archive by range',
 '임시 읽기 (전체 다운로드)':'Temporary read (full download)',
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

# Stage 36 authoring uses exact source keys, not positional translations. Keep
# literal protocol identifiers, numeric limits and placeholders intact.
TECHNICAL=re.compile(r'(?<![A-Za-z0-9])(?:OAuth|Google|OneDrive|Drive|Microsoft|ID|GiB|MiB|OPFS|TXT|EPUB|CBZ|ZIP|HTTPS|CORS|URL|URI|CSS|S3)(?![A-Za-z0-9])')
NUMBERS=re.compile(r'(?<![A-Za-z0-9])\d+(?![A-Za-z0-9])')
PLACEHOLDERS=re.compile(r'\$?\{[^{}]+\}|%[sd]')
def check_stage36_value(code,ko,en,value):
 if not isinstance(value,str) or not value.strip() or value in (ko,en):raise ValueError('invalid stage36 translation '+code+': '+ko)
 for pattern in (TECHNICAL,NUMBERS,PLACEHOLDERS):
  # Technical identifiers can be adjacent to translated script or suffixes.
  # Compare exact substrings for identifiers, multisets for numbers/placeholders.
  if pattern is TECHNICAL:
   if any(value.count(t)<en.count(t) for t in set(pattern.findall(en))):raise ValueError('stage36 technical identifier drift '+code+': '+ko)
  elif sorted(pattern.findall(en))!=sorted(pattern.findall(value)):raise ValueError('stage36 number/placeholder drift '+code+': '+ko)

def recovery_labels(legacy,english):
 # Validate authored keys against the actual classifier, not a stale key list.
 source={}
 for match in PAIR.finditer((HERE/'recovery-message.mjs').read_text()):
  ko,en=map(ast.literal_eval,match.groups());ko,en=ko.strip(),en.strip()
  if HANGUL.search(ko) and not HANGUL.search(en):
   if ko in source and source[ko]!=en:raise ValueError('ambiguous recovery label '+ko)
   source[ko]=en
 data=json.loads((HERE/'stage141-recovery-labels.json').read_text())
 if data['source']!=source or set(source)&set(english):raise ValueError('recovery source wording or inventory changed')
 if set(data['locales'])!=set(legacy):raise ValueError('recovery locale inventory mismatch')
 for code,rows in data['locales'].items():
  if set(rows)!=set(source):raise ValueError('incomplete recovery locale '+code)
  for ko,value in rows.items():
   check_stage36_value(code,ko,source[ko],value)
   for token in ('API','ETag'):
    if value.count(token)<source[ko].count(token):raise ValueError('recovery identifier drift '+code+': '+ko)
 return data

def locale_overlays(public,*,include_stage36=True,include_stage36b=True,include_stage36c=True,include_recovery=True):
 english=inventory();legacy=legacy_maps();authored=json.loads((HERE/'stage19-labels.json').read_text());keys=authored['keys'];rows=authored['rows'];native={};coverage={}
 recovery=recovery_labels(legacy,english) if include_recovery else {'source':{},'locales':{}}
 english.update(recovery['source'])
 if len(set(keys))!=len(keys) or set(rows)!=set(legacy):raise ValueError('locale coverage mismatch')
 if not set(keys)<=set(english):raise ValueError('missing English source key')
 # Keyed additions, not positional translations. A changed source requires
 # review before the overlay may be published with outdated safety wording.
 supplement=json.loads((HERE/'stage24-labels.json').read_text())
 source_words=supplement['source']; additions=supplement['locales']
 if set(additions)!=set(legacy):raise ValueError('supplement locale coverage mismatch')
 if any(english.get(k)!=v for k,v in source_words.items()):raise ValueError('stage24 source wording changed')
 if set(source_words)!=set().union(*(set(v) for v in additions.values())):raise ValueError('supplement source coverage mismatch')
 completion=json.loads((HERE/'stage36-labels.json').read_text()) if include_stage36 else {'source':{},'locales':{c:{} for c in legacy}}
 newer_source=completion['source'];newer=completion['locales']
 if set(newer)!=set(legacy):raise ValueError('stage36 locale coverage mismatch')
 if any(english.get(k)!=v for k,v in newer_source.items()):raise ValueError('stage36 source wording changed')
 if set(newer_source)!=set().union(*(set(v) for v in newer.values())):raise ValueError('stage36 source coverage mismatch')
 # Additional complete locale drafts, separate from the first stage36 overlay.
 continuation=json.loads((HERE/'stage36b-labels.json').read_text()) if include_stage36 and include_stage36b else {'source':{},'locales':{c:{} for c in legacy}}
 continued_source=continuation['source'];continued=continuation['locales']
 if set(continued)!=set(legacy):raise ValueError('stage36b locale coverage mismatch')
 if any(english.get(k)!=v for k,v in continued_source.items()):raise ValueError('stage36b source wording changed')
 if set(continued_source)!=set().union(*(set(v) for v in continued.values())):raise ValueError('stage36b source coverage mismatch')
 final_overlay=json.loads((HERE/'stage36c-labels.json').read_text()) if include_stage36 and include_stage36b and include_stage36c else {'source':{},'locales':{c:{} for c in legacy}}
 final_source=final_overlay['source'];final_rows=final_overlay['locales']
 if set(final_rows)!=set(legacy):raise ValueError('stage36c locale coverage mismatch')
 if any(english.get(k)!=v for k,v in final_source.items()):raise ValueError('stage36c source wording changed')
 if set(final_source)!=set().union(*(set(v) for v in final_rows.values())):raise ValueError('stage36c source coverage mismatch')
 consent=json.loads((HERE/'stage40-labels.json').read_text())
 if set(consent['locales'])!=set(legacy) or len(consent['source'])!=1 or any(set(rows)!=set(consent['source']) for rows in consent['locales'].values()):raise ValueError('stage40 consent coverage mismatch')
 early=json.loads((HERE/'stage45-labels.json').read_text())
 if set(early['locales'])!=set(legacy) or any(set(row)!=set(early['source']) for row in early['locales'].values()):raise ValueError('stage45 reader label coverage mismatch')
 if any(english.get(k)!=v for k,v in early['source'].items()):raise ValueError('stage45 reader wording changed')
 restart=json.loads((HERE/'stage50-labels.json').read_text())
 if set(restart['locales'])!=set(legacy) or len(restart['source'])!=1 or any(set(row)!=set(restart['source']) for row in restart['locales'].values()):raise ValueError('stage50 restart consent coverage mismatch')
 if any(english.get(k)!=v for k,v in restart['source'].items()):raise ValueError('stage50 restart consent wording changed')
 policy=json.loads((HERE/'stage55-labels.json').read_text())
 if set(policy['locales'])!=set(legacy) or len(policy['source'])!=1 or any(set(row)!=set(policy['source']) for row in policy['locales'].values()):raise ValueError('stage55 policy coverage mismatch')
 if any(english.get(k)!=v for k,v in policy['source'].items()):raise ValueError('stage55 policy wording changed')
 policy60=json.loads((HERE/'stage60-labels.json').read_text())
 if set(policy60['locales'])!=set(legacy) or any(set(row)!=set(policy60['source']) for row in policy60['locales'].values()):raise ValueError('stage60 policy coverage mismatch')
 if any(english.get(k)!=v for k,v in policy60['source'].items()):raise ValueError('stage60 policy wording changed')
 smart69=json.loads((HERE/'stage69-labels.json').read_text())
 if set(smart69['locales'])!=set(legacy) or any(set(row)!=set(smart69['source']) for row in smart69['locales'].values()):raise ValueError('stage69 smart shelf consent coverage mismatch')
 if any(english.get(k)!=v for k,v in smart69['source'].items()):raise ValueError('stage69 smart shelf consent wording changed')
 gateway75=json.loads((HERE/'stage75-labels.json').read_text())
 if set(gateway75['locales'])!=set(legacy) or len(gateway75['source'])!=1 or any(set(row)!=set(gateway75['source']) for row in gateway75['locales'].values()):raise ValueError('stage75 Gateway coverage mismatch')
 if any(english.get(k)!=v for k,v in gateway75['source'].items()):raise ValueError('stage75 Gateway wording changed')
 snapshot80=json.loads((HERE/'stage80-labels.json').read_text())
 if set(snapshot80['locales'])!=set(legacy) or any(set(row)!=set(snapshot80['source']) for row in snapshot80['locales'].values()) or any(english.get(k)!=v for k,v in snapshot80['source'].items()):raise ValueError('stage80 snapshot labels mismatch')
 fields84=json.loads((HERE/'stage84-labels.json').read_text())
 if set(fields84['locales'])!=set(legacy) or any(set(row)!=set(fields84['source']) for row in fields84['locales'].values()) or any(english.get(k)!=v for k,v in fields84['source'].items()):raise ValueError('stage84 provider labels mismatch')
 device85=json.loads((HERE/'stage85-labels.json').read_text())
 if set(device85['locales'])!=set(legacy) or any(set(row)!=set(device85['source']) for row in device85['locales'].values()) or any(english.get(k)!=v for k,v in device85['source'].items()):raise ValueError('stage85 device labels mismatch')
 recovery90=json.loads((HERE/'stage90-labels.json').read_text())
 if set(recovery90['locales'])!=set(legacy) or any(set(row)!=set(recovery90['source']) for row in recovery90['locales'].values()) or any(english.get(k)!=v for k,v in recovery90['source'].items()):raise ValueError('stage90 recovery labels mismatch')
 reference97=json.loads((HERE/'stage97-labels.json').read_text())
 if set(reference97['locales'])!=set(legacy) or any(set(row)!=set(reference97['source']) for row in reference97['locales'].values()) or any(english.get(k)!=v for k,v in reference97['source'].items()):raise ValueError('stage97 reference labels mismatch')
 reopen99=json.loads((HERE/'stage99-labels.json').read_text())
 if set(reopen99['locales'])!=set(legacy) or any(set(row)!=set(reopen99['source']) for row in reopen99['locales'].values()) or any(english.get(k)!=v for k,v in reopen99['source'].items()):raise ValueError('stage99 reopen labels mismatch')
 cache104=json.loads((HERE/'stage104-labels.json').read_text())
 if set(cache104['locales'])!=set(legacy) or any(set(row)!=set(cache104['source']) for row in cache104['locales'].values()) or any(english.get(k)!=v for k,v in cache104['source'].items()):raise ValueError('stage104 cache labels mismatch')
 copy106=json.loads((HERE/'stage106-labels.json').read_text())
 if set(copy106['locales'])!=set(legacy) or any(set(row)!=set(copy106['source']) for row in copy106['locales'].values()) or any(english.get(k)!=v for k,v in copy106['source'].items()):raise ValueError('stage106 copy labels mismatch')
 download123=json.loads((HERE/'stage123-labels.json').read_text())
 if set(download123['locales'])!=set(legacy) or any(set(row)!=set(download123['source']) for row in download123['locales'].values()) or any(english.get(k)!=v for k,v in download123['source'].items()):raise ValueError('stage123 download labels mismatch')
 cloud131=json.loads((HERE/'stage131-labels.json').read_text())
 if set(cloud131['locales'])!=set(legacy) or any(set(row)!=set(cloud131['source']) for row in cloud131['locales'].values()) or any(english.get(k)!=v for k,v in cloud131['source'].items()):raise ValueError('stage131 cloud labels mismatch')
 cloud132=json.loads((HERE/'stage132-labels.json').read_text())
 if set(cloud132['locales'])!=set(legacy) or any(set(row)!=set(cloud132['source']) for row in cloud132['locales'].values()) or any(english.get(k)!=v for k,v in cloud132['source'].items()):raise ValueError('stage132 Dropbox labels mismatch')
 box133=json.loads((HERE/'stage133-labels.json').read_text())
 if set(box133['locales'])!=set(legacy) or any(set(row)!=set(box133['source']) for row in box133['locales'].values()) or any(english.get(k)!=v for k,v in box133['source'].items()):raise ValueError('stage133 Box labels mismatch')
 box135=json.loads((HERE/'stage135-labels.json').read_text())
 if set(box135['locales'])!=set(legacy) or any(set(row)!=set(box135['source']) for row in box135['locales'].values()) or any(english.get(k)!=v for k,v in box135['source'].items()):raise ValueError('stage135 Box labels mismatch')
 for code,old in legacy.items():
  prefix='export default ';source=(public/'scripts/offline-language'/f'{code}.mjs').read_text().strip();assert source.startswith(prefix) and source.endswith(';')
  pack=json.loads(source[len(prefix):-1]);common=pack['map'];vals=rows[code].split('|')
  if len(vals)!=len(keys) or not all(x.strip() for x in vals):raise ValueError('invalid locale '+code)
  extra=dict(old);extra.update(zip(keys,vals))
  for ko,value in snapshot80['locales'][code].items():
   check_stage36_value(code,ko,english[ko],value)
   if ko.startswith('관리자가 검증한') and value.count('Gateway')<2:raise ValueError('stage80 Gateway identifier drift '+code)
   prior=extra.get(ko) or common.get(ko)
   if prior and prior!=english[ko]:raise ValueError('stage80 would replace existing translation '+code+': '+ko)
   extra[ko]=value
  for ko,value in gateway75['locales'][code].items():
   check_stage36_value(code,ko,english[ko],value)
   if value.count('Gateway')<2:raise ValueError('stage75 Gateway identifier drift '+code)
   prior=extra.get(ko) or common.get(ko)
   if prior and prior!=english[ko]:raise ValueError('stage75 would replace existing translation '+code+': '+ko)
   extra[ko]=value
  for ko,value in smart69['locales'][code].items():
   check_stage36_value(code,ko,english[ko],value)
   prior=extra.get(ko) or common.get(ko)
   if prior and prior!=english[ko]:raise ValueError('stage69 would replace existing translation '+code+': '+ko)
   extra[ko]=value
  for ko,value in policy60['locales'][code].items():
   check_stage36_value(code,ko,english[ko],value)
   prior=extra.get(ko) or common.get(ko)
   if prior and prior!=english[ko]:raise ValueError('stage60 would replace existing translation '+code+': '+ko)
   extra[ko]=value
  for ko,value in policy['locales'][code].items():
   check_stage36_value(code,ko,english[ko],value)
   prior=extra.get(ko) or common.get(ko)
   if prior and prior!=english[ko]:raise ValueError('stage55 would replace existing translation '+code+': '+ko)
   extra[ko]=value
  for ko,value in restart['locales'][code].items():
   check_stage36_value(code,ko,english[ko],value)
   prior=extra.get(ko) or common.get(ko)
   if prior and prior!=english[ko]:raise ValueError('stage50 would replace existing translation '+code+': '+ko)
   extra[ko]=value
  for ko,value in early['locales'][code].items():
   check_stage36_value(code,ko,english[ko],value)
   prior=extra.get(ko) or common.get(ko)
   if prior and prior!=english[ko]:raise ValueError('stage45 would replace existing translation '+code+': '+ko)
   extra[ko]=value
  for ko,value in consent['locales'][code].items():
   if english.get(ko)!=consent['source'][ko]:raise ValueError('stage40 consent wording changed')
   check_stage36_value(code,ko,english[ko],value)
   prior=extra.get(ko) or common.get(ko)
   if prior and prior!=english[ko]:raise ValueError('stage40 would replace existing translation '+code+': '+ko)
   extra[ko]=value
  for ko,alias in ALIASES.items():
   if ko not in extra and ko not in common and alias in common:extra[ko]=common[alias]
  for ko,value in additions[code].items():
   if ko not in source_words or not isinstance(value,str) or not value.strip() or value in (ko,english[ko]):raise ValueError('invalid supplement '+code+': '+ko)
   if ko in extra or (common.get(ko) and common[ko]!=english[ko]):raise ValueError('supplement would replace existing translation '+code+': '+ko)
   # Keep the legacy maps and existing common dictionary intact.
   extra[ko]=value
  for ko,value in newer[code].items():
   if ko not in newer_source:raise ValueError('unknown stage36 label '+ko)
   check_stage36_value(code,ko,english[ko],value)
   prior=extra.get(ko) or common.get(ko)
   if prior and prior!=english[ko]:raise ValueError('stage36 would replace existing translation '+code+': '+ko)
   extra[ko]=value
  for ko,value in continued[code].items():
   if ko not in continued_source:raise ValueError('unknown stage36b label '+ko)
   check_stage36_value(code,ko,english[ko],value)
   prior=extra.get(ko) or common.get(ko)
   if prior and prior!=english[ko]:raise ValueError('stage36b would replace existing translation '+code+': '+ko)
   for token in ('.munloom-reading','R2','SPA','JavaScript','ETag','API'):
    if token in english[ko] and token not in value:raise ValueError('stage36b technical identifier drift '+code+': '+ko)
   extra[ko]=value
  for ko,value in final_rows[code].items():
   if ko not in final_source:raise ValueError('unknown stage36c label '+ko)
   check_stage36_value(code,ko,english[ko],value)
   prior=extra.get(ko) or common.get(ko)
   if prior and prior!=english[ko]:raise ValueError('stage36c would replace existing translation '+code+': '+ko)
   for token in ('.munloom-reading','R2','SPA','JavaScript','ETag','API','If-None-Match'):
    if token in english[ko] and token not in value:raise ValueError('stage36c technical identifier drift '+code+': '+ko)
   extra[ko]=value
  for ko,value in fields84['locales'][code].items():
   if not isinstance(value,str) or not value.strip() or value==ko or any(token not in value for token in TECHNICAL.findall(english[ko])):raise ValueError('invalid provider field label '+code+': '+ko)
   prior=extra.get(ko) or common.get(ko)
   if prior and prior!=english[ko]:raise ValueError('stage84 would replace existing translation '+code+': '+ko)
   extra[ko]=value
  for ko,value in device85['locales'][code].items():
   if not isinstance(value,str) or not value.strip() or value in (ko,english[ko]) or any(token not in value for token in TECHNICAL.findall(english[ko])):raise ValueError('invalid device label '+code+': '+ko)
   prior=extra.get(ko) or common.get(ko)
   if prior and prior!=english[ko]:raise ValueError('stage85 would replace existing translation '+code+': '+ko)
   extra[ko]=value
  for ko,value in recovery90['locales'][code].items():
   if not isinstance(value,str) or not value.strip() or value in (ko,english[ko]):raise ValueError('invalid recovery label '+code+': '+ko)
   prior=extra.get(ko) or common.get(ko)
   if prior and prior!=english[ko]:raise ValueError('stage90 would replace existing translation '+code+': '+ko)
   extra[ko]=value
  for ko,value in reference97['locales'][code].items():
   check_stage36_value(code,ko,english[ko],value)
   prior=extra.get(ko) or common.get(ko)
   if prior and prior!=english[ko]:raise ValueError('stage97 would replace existing translation '+code+': '+ko)
   extra[ko]=value
  for ko,value in cache104['locales'][code].items():
   check_stage36_value(code,ko,english[ko],value)
   prior=extra.get(ko) or common.get(ko)
   if not prior or prior==english[ko]:extra[ko]=value
  for ko,value in reopen99['locales'][code].items():
   check_stage36_value(code,ko,english[ko],value)
   prior=extra.get(ko) or common.get(ko)
   if not prior or prior==english[ko]:extra[ko]=value
  for ko,value in copy106['locales'][code].items():
   check_stage36_value(code,ko,english[ko],value)
   prior=extra.get(ko) or common.get(ko)
   if not prior or prior==english[ko]:extra[ko]=value
  for ko,value in download123['locales'][code].items():
   check_stage36_value(code,ko,english[ko],value)
   prior=extra.get(ko) or common.get(ko)
   if not prior or prior==english[ko]:extra[ko]=value
  for ko,value in cloud131['locales'][code].items():
   check_stage36_value(code,ko,english[ko],value)
   prior=extra.get(ko) or common.get(ko)
   if not prior or prior==english[ko]:extra[ko]=value
  for ko,value in cloud132['locales'][code].items():
   check_stage36_value(code,ko,english[ko],value)
   prior=extra.get(ko) or common.get(ko)
   if not prior or prior==english[ko]:extra[ko]=value
  for ko,value in box133['locales'][code].items():
   check_stage36_value(code,ko,english[ko],value)
   prior=extra.get(ko) or common.get(ko)
   if not prior or prior==english[ko]:extra[ko]=value
  for ko,value in box135['locales'][code].items():
   check_stage36_value(code,ko,english[ko],value)
   prior=extra.get(ko) or common.get(ko)
   if not prior or prior==english[ko]:extra[ko]=value
  for ko,value in recovery['locales'].get(code,{}).items():
   prior=extra.get(ko) or common.get(ko)
   if prior and prior!=english[ko]:raise ValueError('recovery would replace existing translation '+code+': '+ko)
   extra[ko]=value
  # Existing exact source translation is authoritative unless it is an explicit Standalone overlay.
  translated={k for k in english if (extra.get(k) or common.get(k)) and (extra.get(k) or common.get(k))!=english[k]}
  coverage[code]={'native':len(translated),'englishFallback':len(english)-len(translated)}
  native[code]=extra
 return english,native,coverage
