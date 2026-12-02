#!/usr/bin/env python3
"""Review reachable local Git history without printing matched values.
Run privately on a full clone. Does not edit history or approve publication.
"""
import argparse, json, subprocess, sys, re, importlib.util
from pathlib import Path

ROOT=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('publication_scan',ROOT/'scan-publication.py'); rules=importlib.util.module_from_spec(spec);spec.loader.exec_module(rules)


def scan(repo, limit=8*1024*1024):
    def git(*args):return subprocess.check_output(['git','-C',str(repo),*args])
    if git('rev-parse','--is-shallow-repository').strip()!=b'false':raise ValueError('Full Git history required; shallow clone refused')
    objects=git('rev-list','--objects','--all','--no-object-names').splitlines()
    # Object IDs only: historical paths and commit messages may themselves contain secrets.
    ids=sorted(set(objects)); assert all(re.fullmatch(rb'[0-9a-f]{40}|[0-9a-f]{64}',x) for x in ids)
    info=subprocess.run(['git','-C',str(repo),'cat-file','--batch-check=%(objectname) %(objecttype) %(objectsize)'],input=b'\n'.join(ids)+(b'\n' if ids else b''),stdout=subprocess.PIPE,check=True).stdout.splitlines()
    if len(info)!=len(ids):raise ValueError('Incomplete object inventory')
    findings=[];skipped=[];scanned=0;binary=0
    with subprocess.Popen(['git','-C',str(repo),'cat-file','--batch'],stdin=subprocess.PIPE,stdout=subprocess.PIPE) as proc:
        for line in info:
            parts=line.split();
            if len(parts)!=3:raise ValueError('Git object missing')
            oid,kind,size=parts; size=int(size)
            if kind not in (b'blob',b'commit',b'tag'):continue
            if size>limit:skipped.append({'oid':oid.decode(),'type':kind.decode(),'bytes':size});continue
            proc.stdin.write(oid+b'\n');proc.stdin.flush();header=proc.stdout.readline().split()
            if header!=parts:raise ValueError('Git object identity mismatch')
            body=proc.stdout.read(size)
            if len(body)!=size or proc.stdout.read(1)!=b'\n':raise ValueError('Truncated Git object')
            scanned+=1
            matches=[name for name,rx in rules.RULES.items() if rx.search(body)]
            if matches:findings.append({'oid':oid.decode(),'type':kind.decode(),'rules':matches})
            try:body.decode('utf-8')
            except UnicodeDecodeError:binary+=1
        proc.stdin.close()
        if proc.wait()!=0:raise ValueError('Git read failed')
    return {'reachableObjects':len(ids),'scannedObjects':scanned,'flaggedObjects':len(findings),'findings':findings,'oversizedNotScanned':skipped,'nonUtf8NotSemanticallyReviewed':binary,'scope':'all local refs, no reflogs/unreachable objects/remote-only refs, no nested asset or legal clearance; manually review findings privately'}

if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('repo',type=Path);args=ap.parse_args();print(json.dumps(scan(args.repo.resolve()),indent=2))
