import configparser, unittest
from start import validate, project_name
from probe import probe,FIXTURE_BYTES,FIXTURE_NAME,DAV
from urllib.parse import quote
from xml.sax.saxutils import escape

class GatewayConfig(unittest.TestCase):
    def setUp(self):
        self.env={'GATEWAY_UID':'1000','GATEWAY_GID':'1000','GATEWAY_REMOTE':'lib:share/novels','MUNLOOM_ORIGIN':'https://app.invalid'}
        self.cfg=configparser.ConfigParser(interpolation=None);self.cfg.read_dict({'lib':{'type':'smb','host':'nas.invalid','user':'reader','pass':'fixture'}})
        self.ht='reader:$2y$12$'+'a'*53
    def test_instance_names(self):
        self.assertEqual(project_name(self.env),'munloom-gateway')
        for name in ('novels','comics-2'):
            env={**self.env,'GATEWAY_INSTANCE':name,'GATEWAY_PORT':'18082'}
            validate(env,self.cfg,self.ht)
            self.assertEqual(project_name(env),'munloom-gateway-'+name)
        for name in ('','UPPER','../escape','a_b','-name','a'*33):
            with self.subTest(name=name),self.assertRaises(ValueError):project_name({'GATEWAY_INSTANCE':name,'GATEWAY_PORT':'18082'})
        with self.assertRaises(ValueError):project_name({'GATEWAY_INSTANCE':'novels'})
    def test_smb(self):validate(self.env,self.cfg,self.ht)
    def test_ftps(self):self.cfg['lib']['type']='ftp';self.cfg['lib']['explicit_tls']='true';validate(self.env,self.cfg,self.ht)
    def test_plain_ftp(self):
        self.cfg['lib']['type']='ftp'
        with self.assertRaises(ValueError):validate(self.env,self.cfg,self.ht)
        self.env['ALLOW_PLAIN_FTP']='1';validate(self.env,self.cfg,self.ht)
    def test_tls_bypass(self):
        self.cfg['lib'].update(type='ftp',tls='true',no_check_certificate='true')
        with self.assertRaises(ValueError):validate(self.env,self.cfg,self.ht)
    def test_bad_config(self):
        for key,value in [('GATEWAY_UID','0'),('MUNLOOM_ORIGIN','https://*'),('GATEWAY_REMOTE','lib:share/../x'),('GATEWAY_REMOTE',':ftp,host=x:path')]:
            with self.subTest(key=key,value=value),self.assertRaises(ValueError):validate({**self.env,key:value},self.cfg,self.ht)
        with self.assertRaises(ValueError):validate(self.env,self.cfg,'')

class Protocol(unittest.TestCase):
    def fake(self,defect=''):
        def request(method,url,h,body):
            base={'access-control-allow-origin':'https://app.invalid','cache-control':'private, no-store','access-control-expose-headers':'ETag, Content-Range, Content-Encoding','etag':'"fixture"','content-length':str(len(FIXTURE_BYTES))}
            if method=='OPTIONS' and 'Access-Control-Request-Method' in h:
                return 204,{**base,'access-control-allow-methods':'GET, HEAD, PROPFIND','access-control-allow-headers':'authorization, depth, content-type, if-match, range'},b''
            if h.get('Authorization')!='Basic dTpw':return (200 if defect=='auth' else 401),{},b''
            if defect=='cache':base.pop('cache-control')
            if method=='PROPFIND':
                data=f'<D:multistatus xmlns:D="DAV:"><D:response><D:href>/books/{quote(FIXTURE_NAME)}</D:href><D:propstat><D:prop><D:resourcetype/><D:getcontentlength>{len(FIXTURE_BYTES)}</D:getcontentlength><D:getetag>"fixture"</D:getetag></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response></D:multistatus>'.encode();return 207,base,data.replace(b'<D:resourcetype/>',b'') if defect=='type' else data
            if h.get('If-Match')!='"fixture"' and defect!='stale':return 412,base,b''
            if method=='HEAD':return 200,base,b''
            if h.get('Range')=='bytes=5-15':return (200 if defect=='range' else 206),{**base,'content-range':f'bytes 5-15/{len(FIXTURE_BYTES)}'},FIXTURE_BYTES[5:16]
            if h.get('Range'):return 416,base,b''
            return 200,base,FIXTURE_BYTES
        return request
    def test_pass(self):
        r=probe('https://gateway.invalid/books/','https://app.invalid','u','p',self.fake());self.assertEqual(len(r),21);self.assertTrue(all(r.values()),r)
    def test_fail_closed(self):
        for defect in ('auth','cache','stale','range','type'):
            with self.subTest(defect=defect):self.assertFalse(all(probe('https://gateway.invalid/books/','https://app.invalid','u','p',self.fake(defect)).values()))

class ComposePreflight(unittest.TestCase):
    def test_config_gate_and_check_only(self):
        from unittest.mock import patch
        from types import SimpleNamespace
        from start import compose_start
        values={'GATEWAY_INSTANCE':'test','GATEWAY_PORT':'18082'}
        with patch('start.subprocess.run',return_value=SimpleNamespace(returncode=17)) as run:
            self.assertEqual(compose_start(values),17)
            self.assertEqual(run.call_count,1)
            self.assertEqual(run.call_args.args[0][-2:],['config','--quiet'])
        with patch('start.subprocess.run',return_value=SimpleNamespace(returncode=0)) as run:
            self.assertEqual(compose_start(values,check_only=True),0)
            self.assertEqual(run.call_count,1)
            self.assertIn('munloom-gateway-test',run.call_args.args[0])
        with patch('start.subprocess.run',side_effect=[SimpleNamespace(returncode=0),SimpleNamespace(returncode=4)]) as run:
            self.assertEqual(compose_start(values),4)
            self.assertEqual(run.call_count,2)
            self.assertEqual(run.call_args.args[0][-3:],['up','-d','--build'])
        with patch('start.subprocess.run',return_value=SimpleNamespace(returncode=0)) as run:
            self.assertEqual(compose_start(values,status_only=True),0)
            self.assertEqual(run.call_args.args[0][-2:],['ps','-a'])
        with patch('start.subprocess.run',side_effect=FileNotFoundError):
            self.assertEqual(compose_start(values),2)


class SnapshotConfig(unittest.TestCase):
    def test_snapshot_settings(self):
        from start import snapshot_settings
        self.assertFalse(snapshot_settings({}))
        self.assertTrue(snapshot_settings({'GATEWAY_SNAPSHOTS':'1'}))
        for env in ({'GATEWAY_SNAPSHOTS':'yes'},{'GATEWAY_SNAPSHOT_COUNT':'33'},{'GATEWAY_SNAPSHOT_FILE_MIB':'2048'},{'GATEWAY_SNAPSHOT_TTL_SECONDS':'59'},{'GATEWAY_SNAPSHOT_TOTAL_MIB':'0'}):
            with self.subTest(env=env),self.assertRaises(ValueError):snapshot_settings(env)
    def test_private_mount(self):
        import tempfile,os
        from pathlib import Path
        from start import ensure_snapshot_dir
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);path=root/'snapshots'
            ensure_snapshot_dir(path,os.getuid(),create=True)
            ensure_snapshot_dir(path,os.getuid(),create=False)
            with self.assertRaises(ValueError):ensure_snapshot_dir(path,os.getuid()+1,create=False)
            path.chmod(0o755)
            with self.assertRaises(ValueError):ensure_snapshot_dir(path,os.getuid(),create=False)
            path.chmod(0o700);link=root/'link';link.symlink_to(path,target_is_directory=True)
            with self.assertRaises(ValueError):ensure_snapshot_dir(link,os.getuid(),create=False)

if __name__=='__main__':unittest.main()
