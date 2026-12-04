"""Local TLS harness checks; no Docker/backend availability assumed."""
import configparser, shutil, ssl, subprocess, tempfile, threading, unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from live import certs, requester, create_fixture_htpasswd, validate_compose_tmpfs, validate_edge_boundary
from start import validate

@unittest.skipUnless(shutil.which('openssl'),'openssl unavailable')
class TLSHarness(unittest.TestCase):
    def test_verified_https_and_no_redirect(self):
        class Handler(BaseHTTPRequestHandler):
            def log_message(self,*args):pass
            def do_GET(self):
                if self.path=='/redirect':
                    self.send_response(302);self.send_header('Location','/ok');self.end_headers();return
                self.send_response(200);self.end_headers();self.wfile.write(b'fixture')
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);certs(root)
            self.assertEqual({p.name for p in root.iterdir()},{'ca.pem','cert.pem','key.pem'})
            server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
            ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);ctx.load_cert_chain(root/'cert.pem',root/'key.pem');server.socket=ctx.wrap_socket(server.socket,server_side=True)
            t=threading.Thread(target=server.serve_forever,daemon=True);t.start()
            try:
                get=requester(root/'ca.pem');url=f'https://127.0.0.1:{server.server_port}'
                self.assertEqual(get('GET',url+'/ok',{})[::2],(200,b'fixture'))
                self.assertEqual(get('GET',url+'/redirect',{})[0],302)
            finally:server.shutdown();server.server_close();t.join()


@unittest.skipUnless(shutil.which('htpasswd'),'htpasswd unavailable')
class FixtureAuth(unittest.TestCase):
    def test_real_htpasswd_file_passes_strict_validation(self):
        env={'GATEWAY_UID':'1000','GATEWAY_GID':'1000','GATEWAY_REMOTE':'lib:share/novels','MUNLOOM_ORIGIN':'https://app.invalid'}
        cfg=configparser.ConfigParser(interpolation=None)
        cfg.read_dict({'lib':{'type':'smb','host':'nas.invalid','user':'reader','pass':'fixture'}})
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/'htpasswd'; password='test-fixture-only-password'
            create_fixture_htpasswd(path,password)
            content=path.read_text()
            self.assertEqual(len(content.splitlines()),1)
            self.assertEqual(path.stat().st_mode & 0o777,0o600)
            validate(env,cfg,content)
            with self.assertRaises(ValueError):validate(env,cfg,content.rstrip('\n')+'\n\n')
            for candidate,expected in [(password,True),('wrong-password',False)]:
                proc=subprocess.run(['htpasswd','-vi',str(path),'reader'],input=candidate+'\n',text=True,capture_output=True)
                self.assertEqual(proc.returncode==0,expected)


class ComposeTmpfs(unittest.TestCase):
    def test_single_mount_with_security_options(self):
        validate_compose_tmpfs({'tmpfs':['/tmp:rw,noexec,nosuid,nodev,size=32m']})
        validate_compose_tmpfs({'tmpfs':['/tmp:nodev,rw,nosuid,noexec,size=32m']})

    def test_reject_split_mounts_and_insecure_options(self):
        for mounts in (None, ['/tmp:rw','noexec','nosuid','nodev','size=32m'],
                       ['/tmp:rw,nosuid,nodev,size=32m'],
                       ['/tmp:rw,noexec,nosuid,nodev,size=64m'],
                       ['/tmp:rw,noexec,nosuid,nodev,size=32m','/other']):
            with self.subTest(mounts=mounts), self.assertRaises(ValueError):
                validate_compose_tmpfs({'tmpfs':mounts})


class EdgeBoundary(unittest.TestCase):
    def test_private_backend(self):
        validate_edge_boundary({'gateway':{'command':['--read-only']},'edge':{'ports':[{'host_ip':'127.0.0.1','target':8080}]}})

    def test_reject_bypass(self):
        for gateway,edge in [({'command':['--read-only'],'ports':[{}]},{'ports':[{'host_ip':'127.0.0.1','target':8080}]}),({'command':['--read-only','--allow-origin=*']},{'ports':[{'host_ip':'127.0.0.1','target':8080}]}),({'command':['--read-only']},{'ports':[{'host_ip':'0.0.0.0','target':8080}]}),({'command':[]},{'ports':[{'host_ip':'127.0.0.1','target':8080}]})]:
            with self.subTest(gateway=gateway,edge=edge),self.assertRaises(ValueError):
                validate_edge_boundary({'gateway':gateway,'edge':edge})

class SnapshotBoundary(unittest.TestCase):
    def test_snapshot_mount_is_private_to_edge(self):
        from live import validate_snapshot_boundary
        import copy
        root=Path('/private/snapshots')
        services={'gateway':{'volumes':[]},'edge':{'read_only':True,'environment':{'EDGE_SNAPSHOTS':'1'},'volumes':[{'type':'bind','source':str(root),'target':'/snapshots','bind':{'create_host_path':False}}]}}
        validate_snapshot_boundary(services,root)
        for defect in ('wrong-source','auto-create','shared','read-write-root','disabled'):
            s=copy.deepcopy(services)
            if defect=='wrong-source':s['edge']['volumes'][0]['source']='/tmp'
            if defect=='auto-create':s['edge']['volumes'][0]['bind']['create_host_path']=True
            if defect=='shared':s['gateway']['volumes']=s['edge']['volumes']
            if defect=='read-write-root':s['edge']['read_only']=False
            if defect=='disabled':s['edge']['environment']['EDGE_SNAPSHOTS']='0'
            with self.subTest(defect=defect),self.assertRaises(ValueError):validate_snapshot_boundary(s,root)
