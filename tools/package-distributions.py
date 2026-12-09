#!/usr/bin/env python3
"""Create full and deployment source ZIPs from a clean source tree."""
import argparse,json,os,re,zipfile,tempfile,subprocess,sys,shutil
from pathlib import Path
from collections import defaultdict
ROOT=Path(__file__).resolve().parents[1]
ROOT_FILES=set('.dockerignore .env.example .env.example.en .gitignore .npmrc AGENTS.md CHANGELOG.md LICENSE.md NOTICE.md THIRD-PARTY-NOTICES.md CONTRIBUTING.md SECURITY.md README.en.md Dockerfile Makefile README.md docker-compose.yml docker-compose.example.yml docker-compose.cloudflare-tunnel.example.yml docker-compose.lxc.override.example.yml docker-entrypoint.sh frontend-build-receipt.json install.sh update.sh migrate.sh package.json package-lock.json server.js'.split())
APP_DIRS={'server','public','native-image-deps','extensions','site-language-packs','third-party'}
DOCS={'docs/README.md','docs/MIGRATE-MUNLOOM.md','docs/INSTALL.md','docs/UPDATE.md','docs/USER-GUIDE.md','docs/PUBLICATION.md','docs/DEPENDENCY-REFRESH.md','docs/environment.md','docs/ENVIRONMENT-AUDIT.md','docs/QUALITY-VALIDATION.md','docs/ARCHITECTURE.md','docs/STANDALONE.md','docs/STANDALONE-HISTORY.md','docs/STANDALONE-CLOUDFLARE.md','docs/validation/STANDALONE-PERFORMANCE.md'}
TOOLS={'tools/'+n for n in '''migrate-munloom.py checks/v1222-munloom-migration-fixture.py audit-third-party.py checks/third-party-evidence-smoke.py collect-image-license-evidence.sh collect-rust-license-evidence.sh checks/v1222-vendor-provenance.sh update.sh update-console.js update-deployment-proof.js check-update-host.sh prebuilt-source-proof.js run-image-fixture.sh migrate_env.js prepare-native-image-deps.sh build-rust-wasm.sh build-frontend-bundles.js frontend-build-proof.js sync-bundled-release-assets.js prune-unused-assets.js generate-pwa-content-hashes.js build-local-offline-packs.mjs qualify-image-docker.sh install_site_language_packs.sh fix_docker_data_permissions.sh checks/v1185-regression-runner.js checks/v1185-regression-suites.json checks/regression-process.js checks/v1192-comic-native-smoke.js checks/v1222-shared-local-metadata-browser.js checks/v1222-independent-measurement-browser.py checks/v1222-local-measurement-idb-browser.py checks/v1222-perf-observation.mjs checks/v1222-mobile-modal-bounds-browser.py checks/v1222-language-completion-browser.py checks/v1222-server-default-language-browser.py checks/v1222-service-observation.py'''.split()}
def inventory(root=ROOT):
    paths={}
    for d,dirs,files in os.walk(root):
        dirs[:]=sorted(n for n in dirs if n not in {'.git','node_modules','data','target','coverage','.cache','__pycache__'} and not n.startswith(('.bundle-stage-','.bundles-backup-','.bundle-move-','.lock-stage.')))
        for f in sorted(files):
            p=Path(d)/f;rel=p.relative_to(root).as_posix()
            if rel in {'docker-compose.override.yml','docker-compose.override.yaml','compose.override.yml','compose.override.yaml'}:continue
            if f=='.env' or (f.startswith('.env.') and f not in {'.env.example','.env.example.en'}) or f in {'.install-pending','.migration-pending','.migration-state.json','.compose-build.json','.DS_Store'} or f.endswith(('.log','.zip','.pyc')) or f.startswith('frontend-build-receipt.json.tmp-'):continue
            if p.is_symlink() or not p.is_file():raise RuntimeError(f'Non-regular file: {rel}')
            paths[rel]=p
    return paths

def deployment(paths):
    suites=json.loads(paths['tools/checks/v1185-regression-suites.json'].read_text())
    seeds=TOOLS|{'tools/checks/'+name for group in ('core','extended','imageDocker','requiresPreviousRelease') for name in suites[group]}
    keep=ROOT_FILES|DOCS|seeds|({'.gitattributes','LICENSE','LICENSE.md','NOTICE','NOTICE.md','PRIVATE_DEPLOYMENT_ONLY','PRIVATE-DEPLOYMENT.md'}&paths.keys())|{n for n in paths if n.split('/')[0] in APP_DIRS or n.startswith(('tools/fixtures/','tools/test-fixtures/','tools/checks/fixtures/','tools/checks/helpers/','docs/validation/v1218-','docs/validation/v1222-language-completion-'))}
    if keep-paths.keys():raise RuntimeError(f'Missing deployment inputs: {sorted(keep-paths.keys())}')
    # Conservative literal dependency closure for current gates; not historical registry names.
    candidates=defaultdict(set)
    for n in paths:
        if n.startswith(('tools/','docs/validation/')) and n not in keep and not n.startswith('tools/verified-npm-locks/'):
            p=Path(n);candidates[p.name].add(n)
            if p.suffix in ('.js','.mjs','.cjs','.sh','.py'):candidates[p.stem].add(n)
    queue=list(seeds|{'install.sh','update.sh','migrate.sh','Dockerfile','Makefile'});seen=set()
    while queue:
        n=queue.pop()
        if n in seen:continue
        seen.add(n)
        if n=='tools/checks/v1185-regression-suites.json':continue
        try:s=paths[n].read_text(encoding='utf-8')
        except UnicodeError:continue
        for key,values in candidates.items():
            if key in s and re.search(r'(?<![\w-])'+re.escape(key)+r'(?![\w-])',s):
                for v in values-keep:keep.add(v);queue.append(v)
    return keep

def write_zip(output,paths,names,deploy_only=False):
    with zipfile.ZipFile(output,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
        for name in sorted(names):
            if deploy_only and name=='docs/README.md' and '## 개발 자료 (전체본)' in paths[name].read_text():
                body=paths[name].read_text().split('## 개발 자료 (전체본)',1)[0]
                body+='## 개발 자료\n\n과거 보고서, 상세 개발 계약, 개발/벤치마크 도구는 전체본(`munloom_'+json.loads(paths['public/version.json'].read_text())['releaseLabel']+'_full.zip`)을 사용하세요. 배포본에는 현재 빌드와 업데이트 검증에 필요한 검사 및 fixture만 포함합니다.\n'
                z.writestr('munloom/'+name,body)
            else:z.write(paths[name],'munloom/'+name)
    with zipfile.ZipFile(output) as z:
        if z.testzip() is not None:raise RuntimeError(f'Bad ZIP: {output}')
    print(f'{output}: {len(names)} files, {output.stat().st_size:,} bytes')
def main():
    ap=argparse.ArgumentParser();ap.add_argument('--output',type=Path,required=True);ap.add_argument('--list-deploy',action='store_true');ap.add_argument('--github-candidate',action='store_true',help='Also export a curated, NOT publication-approved repository candidate');args=ap.parse_args()
    if (ROOT/'DEPENDENCY_REFRESH_PENDING').exists():raise SystemExit('Dependency refresh candidate is unqualified; review before packaging.')
    if (ROOT/'data').exists() or (ROOT/'.env').exists():raise SystemExit('Use a clean source tree, not live data.')
    paths=inventory();deploy=deployment(paths)
    if args.list_deploy:print('\n'.join(sorted(deploy)));return
    out=args.output.resolve()
    if out==ROOT or ROOT in out.parents:raise SystemExit('Output must be outside source tree.')
    out.mkdir(parents=True,exist_ok=True)
    label=json.loads(paths['public/version.json'].read_text())['releaseLabel']
    write_zip(out/f'munloom_{label}_deploy.zip',paths,deploy,deploy_only=True)
    write_zip(out/f'munloom_{label}_full.zip',paths,set(paths))
    if args.github_candidate:
        extra={'tools/package-distributions.py','tools/scan-publication.py','tools/scan-git-history.py','tools/checks/v1222-quality-tools-smoke.py','tools/checks/ci-install-update.sh','tools/checks/v1222-install-flow-fixture.py','tools/checks/prebuilt-source-proof-smoke.js','tools/checks/public-custom-providers-http-smoke.js','tools/checks/public-custom-providers-smoke.js','tools/checks/public-custom-providers-durable-smoke.js','tools/checks/public-custom-providers-collection-smoke.js','tools/stage-dependency-refresh.py','tools/stage-dependency-refresh.sh','tools/qa-dependency-refresh.py','tools/checks/qa-dependency-refresh-smoke.py','tools/checks/dependency-runtime-identity.js','tools/checks/dependency-runtime-identity-smoke.js','tools/checks/async-route-v610-smoke.js','tools/checks/dependency-refresh-policy-smoke.py','docs/DEPENDENCY-REFRESH.md'}|{n for n in paths if n.startswith(('.github/','tools/verified-npm-locks/','tools/standalone/')) or n=='docs/STANDALONE.md'}
        if extra-paths.keys():raise RuntimeError(f'Missing GitHub candidate inputs: {sorted(extra-paths.keys())}')
        target=out/f'munloom_{label}_github_candidate.zip'
        if 'server/public-edition.json' in paths:
            if {'PRIVATE_DEPLOYMENT_ONLY','PRIVATE-DEPLOYMENT.md'} & paths.keys():raise RuntimeError('Private deployment files in public edition')
            for fixture in ('public-custom-providers-smoke.js','public-custom-providers-durable-smoke.js','public-custom-providers-collection-smoke.js'):
                subprocess.run(['node',str(ROOT/'tools/checks'/fixture)],check=True)
            write_zip(target,paths,deploy|extra,deploy_only=True)
        else:
            # Never write an unfiltered private archive under the public candidate name.
            with tempfile.TemporaryDirectory(prefix='munloom-public-') as temporary:
                work=Path(temporary);raw=work/'private-curated.zip'
                write_zip(raw,paths,deploy|extra,deploy_only=True)
                with zipfile.ZipFile(raw) as z:z.extractall(work)
                edition=work/'munloom'
                subprocess.run([sys.executable,str(ROOT/'tools/export-public-edition.py'),str(edition)],check=True)
                subprocess.run(['npm','ci','--include=dev','--no-audit','--no-fund'],cwd=edition,env={**os.environ,'PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD':'1'},check=True)
                subprocess.run(['npm','run','build:frontend'],cwd=edition,check=True)
                subprocess.run(['node','tools/frontend-build-proof.js'],cwd=edition,check=True)
                subprocess.run([sys.executable,'tools/audit-third-party.py','--output','third-party'],cwd=edition,check=True)
                subprocess.run(['node',str(edition/'tools/checks/public-custom-providers-smoke.js')],check=True)
                subprocess.run([sys.executable,str(edition/'tools/package-distributions.py'),'--output',str(work/'release'),'--github-candidate'],check=True)
                # Copy across filesystems, then atomically rename within the destination.
                with tempfile.NamedTemporaryFile(dir=out,prefix='.public-candidate-',delete=False) as handle:
                    pending=Path(handle.name)
                try:
                    shutil.copyfile(work/'release'/target.name,pending)
                    os.chmod(pending,0o644)
                    os.replace(pending,target)
                finally:pending.unlink(missing_ok=True)
if __name__=='__main__':main()
