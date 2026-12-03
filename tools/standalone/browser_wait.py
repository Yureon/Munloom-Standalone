"""CSP-compatible polling for browser fixtures (not shipped to the PWA).

Playwright's wait_for_function evaluates predicate source inside an in-page
poller. On a strict CSP, later animation frames can reject that eval. Keep the
poller in Python and evaluate each predicate as a fresh automation call. Do
not enable bypass_csp or change the app's script policy.
"""
from time import monotonic, sleep

_NO_ARG = object()
# Match only the Playwright evaluate error observed when a document is
# replaced during navigation. No Playwright import: these unit tests run
# before the browser QA dependencies are installed in CI.
_NAVIGATION_ERRORS = frozenset(
    f'{target}.evaluate: Execution context was destroyed, most likely because of a navigation'
    for target in ('Page', 'Frame')
)


def wait_condition(target, expression, *, arg=_NO_ARG, timeout=45000):
    """Wait for a synchronous predicate on a Page or Frame, in milliseconds.

    A fresh evaluate call is made per poll. Predicates must be read-only and
    may be re-evaluated across navigation. Only the known context-destroyed
    automation error is transient; JS errors, detached frames and closed
    targets propagate immediately. The original deadline is never extended
    (the CI process timeout also bounds a stuck browser RPC).
    """
    if timeout <= 0:
        raise ValueError('A positive timeout is required')
    deadline = monotonic() + timeout / 1000
    predicate = f'() => Boolean({expression})' if arg is _NO_ARG else expression
    navigation_retries = 0
    last_navigation_error = None
    while True:
        try:
            result = target.evaluate(predicate) if arg is _NO_ARG else target.evaluate(predicate, arg)
        except Exception as exc:
            if str(exc) not in _NAVIGATION_ERRORS:
                raise
            navigation_retries += 1
            last_navigation_error = exc
        else:
            if result:
                return result
        remaining = deadline - monotonic()
        if remaining <= 0:
            message = f'Browser condition not met after {timeout}ms: {expression}'
            if navigation_retries:
                message += f' (navigation context retries: {navigation_retries})'
            raise TimeoutError(message) from last_navigation_error
        sleep(min(0.1, remaining))


def enter_text(locator, value):
    """Use trusted user input, including fields protected against autofill.

    fill() waits for editability before dispatching input, which deadlocks
    on controls unlocked only by pointer or keyboard interaction. Clicking
    and typing also preserves the app's trusted user-edit detection. Never
    remove readonly attributes or invoke the application's guard directly.
    """
    locator.click()
    locator.press('ControlOrMeta+a')
    locator.press('Backspace')
    if value:
        locator.press_sequentially(value)
    if locator.input_value() != value:
        # Do not include credentials or typed content in the failure log.
        raise AssertionError('Text entry did not retain the requested value')


def click_reader_back(page, selector='.standalone-temporary > iframe'):
    """Click the real child button from the still-live parent document.

    The provisional reader removes its iframe synchronously in the click
    handler. Awaiting an evaluate response from that child is a race in
    WebKit. A missing/ambiguous/inert frame still fails; callers separately
    assert the intended dialog/frame removal or preview return.
    """
    result = page.evaluate("""selector=>{
      const frames=document.querySelectorAll(selector);
      if(frames.length!==1)throw Error('Expected one reader frame');
      const frame=frames[0],button=frame.contentDocument?.getElementById('menu-btn');
      if(frame.inert||!button?.isConnected||button.disabled)throw Error('Reader back action unavailable');
      button.click();return true;
    }""", selector)
    if result is not True:
        raise AssertionError('Reader back action was not dispatched')


def wait_stable_reader_position(target, expected, *, timeout=30000, quiet_ms=800, evidence=None):
    """Require the actual viewport to remain at the target through settling.

    No repeated navigation or adjustment of the intended block is permitted.
    Keep the existing two-block tolerance; wait for stable geometry and no
    pending focus/viewport correction. On failure keep the final observations.
    """
    if timeout <= 0 or quiet_ms <= 0:
        raise ValueError('Positive timing required')
    deadline=monotonic()+timeout/1000
    stable_since=None;previous=None;observations=[]
    while True:
        sample=target.evaluate("""()=>{
          const app=window.TxtReaderRebuild,v=app?.state?.readerVirtual,r=app?.els?.reader;
          const block=app?.reader?.getViewportAddress()?.globalBlockIndex;
          return {block,top:Math.round(r?.scrollTop??-1),height:r?.clientHeight??0,
            scrollHeight:r?.scrollHeight??0,pending:!!(v?.pendingScrollTarget||v?.pendingFocusRaf||v?.pendingViewportTransitionAnchor||v?.pendingSliderMeasureTarget||v?.measureRaf||v?.renderRaf),
            transition:v?.lastViewportTransitionAnchor?.phase??null,
            transitionReason:v?.lastViewportTransitionAnchor?.reason??null,
            measured:v?.lastSliderMeasuredCharAnchor?.applied??null};
        }""")
        observations.append(sample);observations=observations[-16:]
        if evidence is not None:evidence[:]=observations
        now=monotonic();block=sample.get('block')
        geometry=(block,sample.get('top'),sample.get('height'),sample.get('scrollHeight'))
        valid=isinstance(block,(int,float)) and not isinstance(block,bool) and abs(block-expected)<=2 and sample.get('height',0)>0 and not sample.get('pending')
        if not valid:
            stable_since=None;previous=None
        elif previous!=geometry or stable_since is None:
            stable_since=now;previous=geometry
        elif now-stable_since>=quiet_ms/1000:
            return sample
        remaining=deadline-now
        if remaining<=0:
            raise TimeoutError(f'Reader did not stabilize at block {expected} within {timeout}ms: {observations}')
        sleep(min(.1,remaining))
