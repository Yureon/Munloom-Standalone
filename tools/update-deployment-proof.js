'use strict';
// Private host-side qualification records. They never replace image qualification.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const json=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const digest=v=>sha(JSON.stringify(canonical(v)));
function source(root){
 const records=[];
 const dirs=['server','public','tools','native-image-deps','docs','extensions','site-language-packs','third-party'];
 const files=['update.sh','migrate.sh','README.md','AGENTS.md','LICENSE.md','NOTICE.md','THIRD-PARTY-NOTICES.md','package.json','package-lock.json','.npmrc','.env.example','.env.example.en','Dockerfile','docker-compose.yml','docker-compose.example.yml','docker-compose.cloudflare-tunnel.example.yml','docker-entrypoint.sh','server.js','.dockerignore','frontend-build-receipt.json'];
 function visit(rel){
  const p=path.join(root,rel),s=fs.lstatSync(p);
  if(s.isSymbolicLink())throw Error('Symlink in deployment input: '+rel);
  if(s.isDirectory()){
   for(const n of fs.readdirSync(p).sort()){
    if(['node_modules','target','__pycache__','.cache'].includes(n)||n.startsWith('.lock-stage.'))continue;
    if(rel==='server/services'&&n==='metadata-site-adapter-providers')continue;
    if(rel==='server/resources/language-packs'&&n.endsWith('.json'))continue;
    visit(rel+'/'+n);
   }
  }else if(s.isFile())records.push([rel,sha(fs.readFileSync(p)),s.mode&0o111]);else throw Error('Nonregular deployment input: '+rel);
 }
 for(const p of [...dirs,...files].sort())visit(p);
 return digest(records);
}
function config(p){const c=json(p),v=c.services?.munloom;if(!v||Object.keys(c.services).length!==1)throw Error('Expected single Munloom service');return c;}
function standardResume(c,root){
 const v=c.services.munloom;
 if((v.env_file||[]).some(e=>path.resolve(root,typeof e==='string'?e:e.path)!==path.join(root,'.env'))||v.label_file||v.configs?.length||v.secrets?.length||v.credential_spec)throw Error('External configuration inputs require a full update');
}
function security(c){const opts=c.services.munloom.security_opt||[];if(!Array.isArray(opts)||opts.some(x=>typeof x!=='string'||!x||/[\r\n\0]/.test(x)))throw Error('Invalid security options');return opts;}
function configDigest(c){const v=c.services.munloom;v.security_opt=security(c).filter(x=>!/^apparmor[:=]/.test(x));return digest(c);}
function write(p,o){fs.writeFileSync(p+'.tmp',JSON.stringify(o,null,2)+'\n',{mode:0o600,flag:'wx'});fs.renameSync(p+'.tmp',p);}
function checkFile(p){const s=fs.lstatSync(p);if(!s.isFile()||s.isSymbolicLink()||(s.mode&0o077)||s.uid!==process.getuid())throw Error('Unsafe private qualification file');}
const [cmd,...a]=process.argv.slice(2);
try{
 if(cmd==='source')console.log(source(a[0]));
 else if(cmd==='config')console.log(configDigest(config(a[0])));
 else if(cmd==='exact-config')console.log(digest(config(a[0])));
 else if(cmd==='security')for(const x of security(config(a[0])))console.log(x);
 else if(cmd==='record'){
  const [dir,root,image,tag,oldImage,conf]=a;
  write(path.join(dir,'qualified.json'),{schema:1,root,image,tag,oldImage,source:source(root),config:configDigest(config(conf)),originalEnv:sha(fs.readFileSync(path.join(dir,'.env'))),candidateEnv:sha(fs.readFileSync(path.join(dir,'.env.candidate')))});
 }else if(cmd==='resume'){
  const [dir,root,oldImage,conf]=a;
  const ds=fs.lstatSync(dir);if(!ds.isDirectory()||ds.isSymbolicLink()||(ds.mode&0o077)||ds.uid!==process.getuid())throw Error('Unsafe private qualification directory');
  for(const n of ['qualified.json','.env','.env.candidate','status.tsv'])checkFile(path.join(dir,n));
  standardResume(config(conf),root);
  const r=json(path.join(dir,'qualified.json')),status=fs.readFileSync(path.join(dir,'status.tsv'),'utf8').trim().split('\t');
  if(r.schema!==1||r.root!==root||!/^sha256:[a-f0-9]{64}$/.test(r.image)||!/^munloom-qualified:[0-9]{8}-[0-9]{6}-[0-9]+$/.test(r.tag)||r.oldImage!==oldImage||!oldImage)throw Error('Qualification identity mismatch; perform full update');
  if(status[2]!=='success'&&!/^failed:\d+$/.test(status[2]))throw Error('Prior update not finalized');
  if(['replacing','health-check'].includes(status[1])){const marker=path.join(dir,'recovered-before-start');if(status[1]==='health-check'||!fs.existsSync(marker))throw Error('Previous replacement may have started; manual recovery required');checkFile(marker);}
  if(r.source!==source(root)||r.config!==configDigest(config(conf)))throw Error('Qualified source or Compose configuration changed; perform full update');
  const original=sha(fs.readFileSync(path.join(dir,'.env'))),candidate=sha(fs.readFileSync(path.join(dir,'.env.candidate'))),live=sha(fs.readFileSync(path.join(root,'.env')));
  if(original!==r.originalEnv||candidate!==r.candidateEnv||![original,candidate].includes(live))throw Error('Qualified environment changed; perform full update');
  console.log(r.image+'\t'+r.tag);
 }else if(cmd==='never-started'){
  const s=JSON.parse(a[0]);if(s.Status!=='created'||s.Running!==false||s.StartedAt!=='0001-01-01T00:00:00Z'||s.Restarting!==false)throw Error('Container may have started');
 }else throw Error('Unknown deployment proof command');
}catch(e){console.error('Deployment proof: '+e.message);process.exitCode=1;}
