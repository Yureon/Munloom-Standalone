#!/usr/bin/env python3
"""Internal disposable-runner bridge. Never emits a normal deployment ZIP.
The pending marker is retained on the candidate, overlay, and review archive.
"""
import argparse, hashlib, importlib.util, json, os, pathlib, shutil, sys, zipfile
ROOT=pathlib.Path(__file__).resolve().parents[1]

def module(name, path):
    spec=importlib.util.spec_from_file_location(name,path); m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m

def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def load(p):return json.loads(p.read_text())
def edition(root):
    p=root/'server/public-edition.json'
    return load(p) if p.is_file() else {'edition':'private'}

def inspect(source,candidate):
    if source==candidate or source in candidate.parents or candidate in source.parents:raise ValueError('Separate clean source and candidate required')
    for r in (source,candidate):
        if any((r/n).exists() or (r/n).is_symlink() for n in ('.env','data','.install-pending')):raise ValueError('Live source rejected')
    marker=candidate/'DEPENDENCY_REFRESH_PENDING'
    if not marker.is_file() or marker.is_symlink() or not marker.read_text().startswith('LOCAL REGRESSION + NATIVE IMAGE FIXTURES PASSED;'):raise ValueError('Candidate must finish Docker qualification first; retain pending marker')
    if edition(source)!=edition(candidate):raise ValueError('Edition mismatch')
    if load(source/'public/version.json')!=load(candidate/'public/version.json'):raise ValueError('Application version changed')
    plan=load(candidate/'dependency-refresh-plan.json')
    if plan['source_manifest_sha256']!=digest(source/'package.json'):raise ValueError('Wrong baseline manifest')
    # Bind the direct version plan to both actual lockfiles, not just the manifest.
    validator=module('refresh_policy',ROOT/'tools/stage-dependency-refresh.py')
    expected=set()
    for rel in ('package.json','native-image-deps/package.json'):
        old=load(source/rel);new=load(candidate/rel);old_lock=(source/rel).parent/'package-lock.json';old_packages=load(old_lock)['packages'] if old_lock.is_file() else {}
        validator.lockcheck((candidate/rel).parent)
        for group in ('dependencies','devDependencies'):
            if old.get(group,{}).keys()!=new.get(group,{}).keys():raise ValueError('Dependency name set changed')
            for name,spec in old.get(group,{}).items():
                expected.add((rel,group,name)); rows=[x for x in plan['dependencies'] if (x['manifest'],x['group'],x['name'])==(rel,group,name)]
                if len(rows)!=1:raise ValueError('Missing/duplicate plan row')
                row=rows[0];old_locked=old_packages.get('node_modules/'+name,{}).get('version',spec)
                if row['old_spec']!=spec or row['old_locked']!=old_locked or row['new_pin']!=new[group][name]:raise ValueError('Plan/lock mismatch: '+name)
                validator.choose(old_locked,row['new_pin'])
    if len(plan['dependencies'])!=len(expected):raise ValueError('Unexpected plan rows')
    report=load(candidate/'dependency-regression-report.json')
    suite=load(candidate/'tools/checks/v1185-regression-suites.json')
    if suite!=load(source/'tools/checks/v1185-regression-suites.json'):raise ValueError('Regression registry changed during dependency refresh')
    expected_tests=suite['core']+suite['extended'];results=report['results']
    if not report['complete'] or report['sourceOnly'] or report['coreOnly'] or [x['file'] for x in results]!=expected_tests or report['passed']!=len(expected_tests) or any(x['status']!='pass' for x in results):raise ValueError('Full real regression report required')
    pack=module('pack',ROOT/'tools/package-distributions.py');paths=pack.inventory(candidate);names=pack.deployment(paths)
    if edition(source).get('edition')=='public':
        forbidden=('server/services/metadata-site-providers/','server/services/metadata-site-provider-parsers/','tools/fixtures/metadata/','extensions/metadata-login-helper/')
        if any(n.startswith(forbidden) for n in paths):raise ValueError('Private provider assets in public candidate')
    return pack,paths,names,{'edition':edition(candidate),'baseline_lock_sha256':digest(source/'package-lock.json'),'candidate_lock_sha256':digest(candidate/'package-lock.json'),'candidate_native_lock_sha256':digest(candidate/'native-image-deps/package-lock.json'),'regression_passed':len(expected_tests),'candidate_deploy_sha256':hashlib.sha256(json.dumps([(n,digest(paths[n])) for n in sorted(names)],separators=(',',':')).encode()).hexdigest()}

def check_work(dest):
    if os.environ.get('MUNLOOM_DISPOSABLE_CI')!='1' or os.geteuid()!=0:raise ValueError('Explicit disposable root CI required')
    if dest.name!='munloom' or dest.parent.parent!=pathlib.Path('/var/tmp') or not dest.parent.name.startswith('munloom-ci.') or not (dest.parent/'identity.json').is_file() or not (dest/'data/.ci-sentinel').is_file():raise ValueError('Only the synthetic integration fixture may be overlaid')

def overlay(source,candidate,dest):
    check_work(dest);pack,paths,names,proof=inspect(source,candidate)
    if edition(dest)!=edition(candidate):raise ValueError('Installed fixture edition mismatch')
    # No live configuration, data or arbitrary deletion. Use the same allowlist as the normal deploy ZIP.
    for n in sorted(names|{'DEPENDENCY_REFRESH_PENDING'}):
        target=dest/n
        if target.is_symlink() or any(p.is_symlink() for p in target.parents if p!=dest.parent):raise ValueError('Symlink destination: '+n)
        target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(paths[n],target)
    return proof

def main():
    ap=argparse.ArgumentParser();ap.add_argument('candidate',type=pathlib.Path);ap.add_argument('--overlay',type=pathlib.Path);ap.add_argument('--review-archive',type=pathlib.Path);ap.add_argument('--integration-proof',type=pathlib.Path);a=ap.parse_args();candidate=a.candidate.resolve()
    if bool(a.overlay)==bool(a.review_archive):raise SystemExit('Select exactly one QA action')
    if a.overlay:
        print(json.dumps(overlay(ROOT,candidate,a.overlay.resolve()),sort_keys=True));return
    pack,paths,names,proof=inspect(ROOT,candidate)
    if not a.integration_proof:raise SystemExit('Integration proof required')
    result=load(a.integration_proof)
    if result.get('status')!='REAL_BASELINE_TO_CANDIDATE_PASS' or result.get('candidate')!=proof:raise SystemExit('Missing or mismatched integration proof')
    out=a.review_archive.resolve()
    if out.exists() or ROOT in out.parents or candidate in out.parents or not out.name.endswith('_UNQUALIFIED_review.zip'):raise SystemExit('New explicitly unqualified review ZIP outside source required')
    paths['dependency-integration.json']=a.integration_proof.resolve()
    pack.write_zip(out,paths,set(paths));print('REVIEW ONLY: pending marker retained; no publication approval')
if __name__=='__main__':main()
