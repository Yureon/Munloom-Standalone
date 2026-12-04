import configparser, unittest
from start import validate
from probe import probe,FIXTURE_BYTES,FIXTURE_NAME,DAV
from urllib.parse import quote
from xml.sax.saxutils import escape

class GatewayConfig(unittest.TestCase):
    def setUp(self):
        self.env={'GATEWAY_UID':'1000','GATEWAY_GID':'1000','GATEWAY_REMOTE':'lib:share/novels','MUNLOOM_ORIGIN':'https://app.invalid'}
        self.cfg=configparser.ConfigParser(interpolation=None);self.cfg.read_dict({'lib':{'type':'smb','host':'nas.invalid','user':'reader','pass':'fixture'}})
        self.ht='reader:$2y$12$'+'a'*53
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
if __name__=='__main__':unittest.main()
