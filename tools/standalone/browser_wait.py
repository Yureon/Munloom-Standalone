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
