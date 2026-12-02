#!/usr/bin/env python3
"""Heuristic review inventory, not a security or licensing certification.
Outputs paths and rule labels, NEVER the matched value. Use with clean source ZIPs.
"""
import argparse, re, zipfile, json, pathlib
RULES={
 'private-key-header': re.compile(rb'-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----'),
 'github-token': re.compile(rb'\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b'),
 'private-ipv4': re.compile(rb'(?<![\d.])(?:10\.(?:\d{1,3}\.){2}\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(?![\d.])'),
 'personal-home-path': re.compile(rb'(?:/home/|[A-Za-z]:\\Users\\)[A-Za-z0-9_.-]+'),
 'credential-assignment-review': re.compile(rb'(?im)^\s*(?:LOGINPW|SESSION_STORE_SECRET|AWS_SECRET_ACCESS_KEY|API_KEY|PASSWORD|TOKEN)\s*=\s*[^\s#\r\n]+'),
}
def main():
 ap=argparse.ArgumentParser();ap.add_argument('zip',type=pathlib.Path);args=ap.parse_args();result=[];binary=[];total=0
 with zipfile.ZipFile(args.zip) as z:
  for info in z.infolist():
   if info.is_dir():continue
   total+=1;name=info.filename;data=z.read(info);hits=[rule for rule,rx in RULES.items() if rx.search(data)]
   if pathlib.PurePosixPath(name).name in {'.env','.install-pending','credential','credentials'} or name.endswith(('.pem','.key','.p12','.pfx')):hits.append('sensitive-file-name')
   if hits:result.append({'path':name,'rules':hits})
   try:data.decode('utf-8')
   except UnicodeDecodeError:binary.append(name)
 print(json.dumps({'archive':args.zip.name,'files':total,'flagged_files':len(result),'findings':result,'non_utf8_files_not_semantically_reviewed':len(binary),'limitations':'Pattern matches can be fixtures; nested compressed resources, images, personal names, legal rights and git history require manual review. No publication approval.'},ensure_ascii=False,indent=2))
if __name__=='__main__':main()
