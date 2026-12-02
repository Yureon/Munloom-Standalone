#!/usr/bin/env python3
"""Synthetic QA bridge policy checks; no npm, Docker or real qualification."""
import base64, hashlib, importlib.util, json, os, pathlib, tempfile
ROOT=pathlib.Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('qa',ROOT/'tools/qa-dependency-refresh.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def write(p,x):p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(x))
def fails(fn):
    try:fn()
    except (ValueError,AssertionError,FileNotFoundError):return
    raise AssertionError('Expected rejection')
with tempfile.TemporaryDirectory() as d:
    r=pathlib.Path(d);src=r/'source';c=r/'candidate';src.mkdir();c.mkdir()
    # Real lock validation using miniature synthetic manifests; only package closure is stubbed.
    for root,v in ((src,'1.0.0'),(c,'2.0.0')):
        for rel,name in (('package.json','express'),('native-image-deps/package.json','sharp')):
            p=root/rel; manifest={'dependencies':{name:v}};write(p,manifest)
            write(p.parent/'package-lock.json',{'lockfileVersion':3,'packages':{'':manifest,'node_modules/'+name:{'version':v,'resolved':f'https://registry.npmjs.org/{name}/-/{name}-{v}.tgz','integrity':'sha512-'+base64.b64encode(hashlib.sha512(b'fixture').digest()).decode()}}})
        write(root/'public/version.json',{'buildId':'rebuild-v1222'});write(root/'server/public-edition.json',{'edition':'public','builtinMetadataPresets':False,'customMetadataProviders':True,'browserExtension':False})
        write(root/'tools/checks/v1185-regression-suites.json',{'core':['demo.js'],'extended':[]})
    marker=c/'DEPENDENCY_REFRESH_PENDING';marker.write_text('UNQUALIFIED')
    plan={'source_manifest_sha256':m.digest(src/'package.json'),'dependencies':[{'manifest':rel,'group':'dependencies','name':name,'old_spec':'1.0.0','old_locked':'1.0.0','new_pin':'2.0.0'} for rel,name in [('package.json','express'),('native-image-deps/package.json','sharp')]]};write(c/'dependency-refresh-plan.json',plan)
    report={'complete':True,'sourceOnly':False,'coreOnly':False,'passed':1,'results':[{'file':'demo.js','status':'pass'}]};write(c/'dependency-regression-report.json',report)
    fails(lambda:m.inspect(src,c));marker.write_text('LOCAL REGRESSION + NATIVE IMAGE FIXTURES PASSED; synthetic only')
    original=m.module
    class Pack:
        @staticmethod
        def inventory(root):return {p.relative_to(root).as_posix():p for p in root.rglob('*') if p.is_file()}
        @staticmethod
        def deployment(paths):return {'package.json','package-lock.json','server/public-edition.json'}
    m.module=lambda name,path:Pack if name=='pack' else original(name,path)
    _,_,_,proof=m.inspect(src,c);assert proof['regression_passed']==1 and proof['baseline_lock_sha256']!=proof['candidate_lock_sha256']
    for field,bad in [('complete',False),('sourceOnly',True),('coreOnly',True),('passed',0),('results',[{'file':'demo.js','status':'fail'}])]:
        write(c/'dependency-regression-report.json',{**report,field:bad});fails(lambda:m.inspect(src,c))
    write(c/'dependency-regression-report.json',report)
    (c/'server/public-edition.json').unlink();fails(lambda:m.inspect(src,c));write(c/'server/public-edition.json',m.edition(src))
    write(c/'tools/fixtures/metadata/private.json',{});fails(lambda:m.inspect(src,c));(c/'tools/fixtures/metadata/private.json').unlink()
    write(c/'dependency-refresh-plan.json',{**plan,'source_manifest_sha256':'wrong'});fails(lambda:m.inspect(src,c));write(c/'dependency-refresh-plan.json',plan)
    (c/'.env').touch();fails(lambda:m.inspect(src,c));(c/'.env').unlink()
    fails(lambda:m.check_work(r/'munloom'))
    # A changed lock cannot be accepted as the previously qualified candidate.
    lock=c/'package-lock.json';obj=m.load(lock);obj['packages']['node_modules/express']['integrity']='sha512-'+base64.b64encode(hashlib.sha512(b'other').digest()).decode();write(lock,obj)
    _,_,_,changed=m.inspect(src,c);assert changed!=proof
print('QA_DEPENDENCY_REFRESH_POLICY_PASS (synthetic locks/reports; no real upgrade)')
