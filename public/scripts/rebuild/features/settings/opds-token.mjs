import {captureSyncContext} from '../sync/sync-context.mjs';
import {showConfirmDialog} from '../ui/dialog-prompts.mjs';
import {setSiteLanguageText} from './site-language-runtime.mjs';

const ENDPOINT = '/api/account/opds-token';

export function bindOpdsTokenSettings(app,on) {
  const card = document.getElementById('opds-token-card');
  if (!card || app.isLocalLibrary) return () => {};
  card.hidden = false;
  const details = card.querySelector('details');
  const status = card.querySelector('#opds-token-status');
  const issue = card.querySelector('#opds-token-issue');
  const revoke = card.querySelector('#opds-token-revoke');
  const result = card.querySelector('#opds-token-result');
  const url = card.querySelector('#opds-token-url');
  const copy = card.querySelector('#opds-token-copy');
  let active = null, issuedAt = null, generation = 0, busy = false, disposed = false;
  const say = text => setSiteLanguageText(status,text);
  const render = () => {
    issue.disabled = busy || active === null;
    revoke.disabled = busy || active !== true;
    setSiteLanguageText(issue,active ? 'OPDS URL 다시 발급' : 'OPDS URL 발급');
  };
  const clearUrl = () => {url.value='';result.hidden=true;};
  const close = () => {
    generation++;
    details.open=false;
    clearUrl();
  };

  async function run(action) {
    if (busy || disposed) return;
    const context = captureSyncContext(app), started = generation;
    const visible = () => !disposed && context.isCurrent() && generation === started && details.open;
    busy=true;
    if (action === 'status') active=null;
    render();
    try {
      if ((action === 'revoke' || action === 'issue' && active) && !await showConfirmDialog({
        title:action === 'revoke' ? 'OPDS URL 폐기' : 'OPDS URL 다시 발급',
        message:'기존 OPDS URL은 즉시 사용할 수 없게 됩니다.',
        confirmLabel:action === 'revoke' ? '폐기' : '다시 발급',
        danger:true
      })) return;
      if (!visible()) return;
      say('불러오는 중…');
      const data = action === 'status' ? await app.api.request(ENDPOINT)
        : action === 'issue' ? await app.api.post(ENDPOINT,{expectedIssuedAt:issuedAt}) : await app.api.delete(ENDPOINT,{expectedIssuedAt:issuedAt});
      if (!context.isCurrent() || disposed) return;
      active = data.active === true;
      issuedAt = data.issuedAt || null;
      if (!visible()) return;
      clearUrl();
      if (action === 'issue' && /^\/api\/opds\/[A-Za-z0-9_-]{43}$/.test(data.path || '')) {
        url.value = new URL(data.path,location.origin).href;
        result.hidden=false;
        say('새 OPDS URL을 발급했습니다. 지금 복사해 주세요.');
      } else {
        say(active ? '발급된 URL이 있습니다. 새 URL이 필요하면 다시 발급하세요.' : '발급된 OPDS URL이 없습니다.');
      }
    } catch (error) {
      if (visible()) say(error?.data?.message || 'OPDS 연결 정보를 처리하지 못했습니다.');
      if (error?.status === 409 && visible()) { clearUrl(); generation++; }
    } finally {
      busy=false;
      if (!disposed) {
        render();
        if (generation !== started && details.open) void run('status');
      }
    }
  }

  on(details,'toggle',()=>{
    if (details.open) void run('status');
    else {generation++;clearUrl();}
  });
  on(issue,'click',()=>void run('issue'));
  on(revoke,'click',()=>void run('revoke'));
  on(copy,'click',async()=>{
    const value=url.value;
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      if (url.value === value) say('OPDS URL을 복사했습니다.');
    } catch {
      if (url.value !== value) return;
      url.focus();
      url.select();
      say('선택된 OPDS URL을 복사해 주세요.');
    }
  });
  on(app.els.settingsPanel,'txt-reader:settings-closed',close);
  on(window,'pagehide',close);
  return () => {disposed=true;close();};
}
