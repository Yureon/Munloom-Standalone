"""Disposable isolated CI server; never use these fixture credentials in production."""
import sys
from pyftpdlib.authorizers import DummyAuthorizer
from pyftpdlib.handlers import FTPHandler, TLS_FTPHandler
from pyftpdlib.servers import FTPServer
mode=sys.argv[1]
auth=DummyAuthorizer()
auth.add_user('fixture','fixture-upstream-only','/fixtures',perm='elr')
handler=TLS_FTPHandler if mode=='ftps' else FTPHandler
handler.authorizer=auth
handler.passive_ports=range(30000,30020)
if mode=='ftps':
    handler.certfile='/tls/cert.pem'
    handler.keyfile='/tls/key.pem'
    handler.tls_control_required=True
    handler.tls_data_required=True
FTPServer(('0.0.0.0',2121),handler).serve_forever()
