"""CSP-compatible polling for browser fixtures (not shipped to the PWA).

Playwright's wait_for_function evaluates predicate source inside an in-page
poller. On a strict CSP, later animation frames can reject that eval. Keep the
poller in Python and evaluate each predicate as a fresh automation call. Do
not enable bypass_csp or change the app's script policy.
"""
from time import monotonic, sleep

_NO_ARG = object()


def wait_condition(target, expression, *, arg=_NO_ARG, timeout=45000):
    """Wait for a synchronous predicate on a Page or Frame, in milliseconds.

    A fresh evaluate call is made per poll; JS errors propagate immediately.
    Navigation readiness must be established by the caller. The deadline bounds
    the polling loop (the CI process timeout also bounds a stuck browser RPC).
    """
    if timeout <= 0:
        raise ValueError('A positive timeout is required')
    deadline = monotonic() + timeout / 1000
    predicate = f'() => Boolean({expression})' if arg is _NO_ARG else expression
    while True:
        result = target.evaluate(predicate) if arg is _NO_ARG else target.evaluate(predicate, arg)
        if result:
            return result
        remaining = deadline - monotonic()
        if remaining <= 0:
            raise TimeoutError(f'Browser condition not met after {timeout}ms: {expression}')
        sleep(min(0.1, remaining))
