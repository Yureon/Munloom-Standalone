#!/usr/bin/env python3
"""Non-mutating protocol qualification against a disposable, known TXT fixture."""
import argparse, base64, getpass, re, sys
from pathlib import Path
from urllib.parse import urlsplit, quote, urljoin, unquote
from urllib.request import Request, build_opener, HTTPRedirectHandler, ProxyHandler
from urllib.error import HTTPError
from xml.etree import ElementTree as ET

FIXTURE_NAME='Munloom 한글 #%.txt'
FIXTURE_BYTES='Munloom Gateway fixture\n한글 읽기 검증\n0123456789\n'.encode()
DAV='{DAV:}'
BODY=b'<?xml version="1.0"?><propfind xmlns="DAV:"><prop><resourcetype/><getcontentlength/><getetag/></prop></propfind>'
TAG=re.compile(r'"[\x21\x23-\x7e]{1,256}"')
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
OPENER=build_opener(ProxyHandler({}),NoRedirect())

def validate(base,origin):
    b,o=urlsplit(base),urlsplit(origin)
    if b.scheme!='https' or not b.hostname or b.username or b.password or b.query or b.fragment or not b.path.endswith('/') or b.netloc==o.netloc: raise ValueError('Use a separate HTTPS Gateway collection ending in /')
    if o.scheme!='https' or not o.hostname or o.username or o.password or o.path or o.query or o.fragment or '*' in origin: raise ValueError('Use an exact HTTPS origin')
    _=b.port,o.port

def http_request(method,url,headers,body=None,limit=4*1024**2):
    request=Request(url,headers=headers,data=body,method=method)
    try: response=OPENER.open(request,timeout=20)
    except HTTPError as error: response=error
    with response:
        data=response.read(limit+1)
        if len(data)>limit: raise ValueError('Response exceeds probe bound')
        return response.code,{k.lower():v for k,v in response.headers.items()},data

def probe(base,origin,user,password,request=http_request):
    validate(base,origin)
    if not user.strip() or ':' in user or not password: raise ValueError('Basic credentials required')
    auth='Basic '+base64.b64encode(f'{user}:{password}'.encode()).decode()
    bad='Basic '+base64.b64encode(f'{user}:{password}-invalid'.encode()).decode()
    file_url=base+quote(FIXTURE_NAME,safe='')
    results={}
    def call(method,url,extra=None,credential=auth,from_origin=origin,body=None):
        headers={'Origin':from_origin,'Accept-Encoding':'identity'}
        if credential: headers['Authorization']=credential
        headers.update(extra or {});return request(method,url,headers,body)
    def tokens(h,key): return {v.strip().lower() for v in h.get(key,'').split(',') if v.strip()}
    def policy(h): return h.get('access-control-allow-origin')==origin and {'private','no-store'}<=tokens(h,'cache-control')
    for method in ('GET','HEAD','PROPFIND','OPTIONS'):
        for label,credential in [('anonymous',None),('invalid',bad)]:
            status,_,_=call(method,file_url,{'Depth':'0'} if method=='PROPFIND' else None,credential=credential)
            results[f'{label} {method} rejected']=status in (401,403)
    for label,method,headers in [('PROPFIND','PROPFIND',{'authorization','depth','content-type'}),('GET','GET',{'authorization','if-match'}),('Range GET','GET',{'authorization','if-match','range'})]:
        pre={'Access-Control-Request-Method':method,'Access-Control-Request-Headers':', '.join(sorted(headers))}
        status,h,_=call('OPTIONS',base,pre,credential=None)
        results[f'{label} preflight']=200<=status<300 and h.get('access-control-allow-origin')==origin and method.lower() in tokens(h,'access-control-allow-methods') and headers<=tokens(h,'access-control-allow-headers')
        _,h,_=call('OPTIONS',base,pre,credential=None,from_origin='https://wrong-origin.invalid')
        results[f'{label} wrong origin excluded']=h.get('access-control-allow-origin') not in ('*','https://wrong-origin.invalid')
    status,h,data=call('PROPFIND',base,{'Depth':'1','Content-Type':'application/xml; charset=utf-8'},body=BODY)
    tag='';size=None;is_file=False
    try:
        if b'<!DOCTYPE' in data.upper() or b'<!ENTITY' in data.upper(): raise ValueError('Unexpected XML declaration')
        root=ET.fromstring(data)
        if root.tag!=DAV+'multistatus':raise ValueError('Unexpected DAV root')
        for row in root.findall(DAV+'response'):
            href=row.findtext(DAV+'href','');u=urlsplit(urljoin(base,href));expected=urlsplit(file_url)
            if u.scheme!=expected.scheme or u.netloc!=expected.netloc or u.query or u.fragment or unquote(u.path)!=unquote(expected.path):continue
            for stat in row.findall(DAV+'propstat'):
                if not re.match(r'HTTP/\S+ 200(?:\s|$)',stat.findtext(DAV+'status','')):continue
                prop=stat.find(DAV+'prop')
                if prop is None:continue
                tag=prop.findtext(DAV+'getetag',tag);size=prop.findtext(DAV+'getcontentlength',size)
                resource=prop.find(DAV+'resourcetype')
                if resource is not None:is_file=resource.find(DAV+'collection') is None
    except (ET.ParseError,ValueError):pass
    results['Stage 74 PROPFIND fixture + ETag']=status==207 and policy(h) and is_file and size==str(len(FIXTURE_BYTES)) and bool(TAG.fullmatch(tag))
    if not results['Stage 74 PROPFIND fixture + ETag']:return results
    status,h,data=call('HEAD',file_url,{'If-Match':tag});results['HEAD revision and length']=status==200 and policy(h) and h.get('etag')==tag and h.get('content-length')==str(len(FIXTURE_BYTES))
    status,h,data=call('GET',file_url,{'If-Match':tag});results['Full GET exact revision and bytes']=status==200 and policy(h) and h.get('etag')==tag and data==FIXTURE_BYTES and 'etag' in tokens(h,'access-control-expose-headers')
    status,_,_=call('GET',file_url,{'If-Match':'"munloom-stale-fixture"'});results['Stale full GET rejected']=status==412
    status,h,data=call('GET',file_url,{'If-Match':tag,'Range':'bytes=5-15'});results['Range exact 206 revision and bytes']=status==206 and policy(h) and h.get('etag')==tag and h.get('content-range')==f'bytes 5-15/{len(FIXTURE_BYTES)}' and data==FIXTURE_BYTES[5:16] and h.get('content-encoding','identity').lower()=='identity' and {'etag','content-range','content-encoding'}<=tokens(h,'access-control-expose-headers')
    status,_,_=call('GET',file_url,{'If-Match':'"munloom-stale-fixture"','Range':'bytes=5-15'});results['Stale range rejected']=status==412
    status,_,_=call('GET',file_url,{'If-Match':tag,'Range':f'bytes={len(FIXTURE_BYTES)}-'});results['Out-of-bounds range rejected']=status==416
    return results

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('url',nargs='?');p.add_argument('--origin');p.add_argument('--user');p.add_argument('--write-fixture',type=Path);a=p.parse_args()
    if a.write_fixture:
        with (a.write_fixture/FIXTURE_NAME).open('xb') as f:f.write(FIXTURE_BYTES)
        return 0
    try:
        if not a.url or not a.origin or not a.user:raise ValueError('Missing arguments')
        results=probe(a.url,a.origin,a.user,getpass.getpass('Gateway password: '))
    except (ValueError,OSError):print('Qualification aborted: check HTTPS, connection and fixture.',file=sys.stderr);return 2
    for name,ok in results.items():print(f'[{"PASS" if ok else "FAIL"}] {name}')
    print(f'{sum(results.values())}/{len(results)} checks passed; fixture protocol only, not backend revision immutability or browser qualification.')
    return 0 if all(results.values()) else 1
if __name__=='__main__':sys.exit(main())
