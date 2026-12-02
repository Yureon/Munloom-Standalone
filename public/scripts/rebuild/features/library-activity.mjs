import { pollForegroundStatus } from '../core/foreground-poll.mjs';

// Reuse the existing caption to keep list height/scroll unchanged. After one
// initial GET, poll only known activity; hidden/offline pages suspend requests.
export function installLibraryActivity(app, on) {
  const caption = document.querySelector('.library-location-caption');
  if (!caption) return () => {};
  let controller = null, disposed = false;
  const show = status => {
    const phase = status?.pending ? status.phase : 'idle';
    const text = phase === 'checking' ? '서재 변경 확인 중'
      : phase === 'scanning' ? '서재 재탐색 중' : phase === 'preparing' ? '서재 카드 준비 중' : '내 라이브러리';
    if (caption.dataset.activityPhase !== phase) {
      caption.dataset.activityPhase = phase;
      caption.textContent = text;
      caption.title = phase === 'idle' ? '' : status?.usingCachedCatalog
        ? '기존 서재 목록을 이용하면서 변경 사항을 확인합니다.' : '서재를 준비하고 있습니다.';
    }
    app.state.libraryActivity = status;
  };
  const monitor = () => {
    if (disposed || controller) return;
    const current = controller = new AbortController();
    void pollForegroundStatus({
      readStatus:options => app.api.get('/api/library/activity', options), onStatus:show,
      intervalMs:5000, initialDelayMs:0, maxPolls:1800, signal:current.signal
    }).catch(() => { if (!disposed) show({ pending:false, phase:'idle' }); })
      .finally(() => { if (controller === current) controller = null; });
  };
  caption.setAttribute('role', 'status');
  on(document, 'txt-reader:library-activity', event => { if (event.detail?.phase !== 'idle') monitor(); });
  monitor();
  return () => { disposed = true; controller?.abort(); };
}
