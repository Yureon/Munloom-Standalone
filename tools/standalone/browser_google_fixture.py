"""Offline Google SDK response for the browser qualification harness only."""
GOOGLE_FIXTURE_URL = 'https://accounts.google.com/gsi/client'
GOOGLE_FIXTURE_SCRIPT = """(() => {
  if(!location.pathname.endsWith('/google-oauth.html'))throw Error('Unexpected fixture document');
  window.google={accounts:{oauth2:{initTokenClient(c){
    if(c.client_id!=='123456-fixture.apps.googleusercontent.com'||c.scope!=='https://www.googleapis.com/auth/drive.readonly'||c.include_granted_scopes!==false)throw Error('Unexpected fixture OAuth configuration');
    return {requestAccessToken(){c.callback({access_token:'fixture-google-token',token_type:'Bearer',scope:c.scope,expires_in:'3600'});}};
  }}}};window.__munloomGoogleFixtureInstalled=true;
})();"""


def serve_google_fixture(route, served):
    """Fulfill exactly one SDK GET; abort all other external requests.

    The real authorization page loads its script normally. No init-script
    ordering, popup navigation injection, or live Google network is needed.
    Record only successful fulfillments, so the request audit can distinguish
    the local fixture response from any unexpected external traffic.
    """
    request = route.request
    if (not served and request.url == GOOGLE_FIXTURE_URL
            and request.method == 'GET' and request.resource_type == 'script'):
        route.fulfill(status=200, content_type='application/javascript',
                      headers={'Cache-Control': 'no-store'}, body=GOOGLE_FIXTURE_SCRIPT)
        served.append((request.method, request.url))
    else:
        route.abort()
