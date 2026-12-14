// Read-only report. No credentials, financial records, or environment values printed.
import { spawnSync } from 'node:child_process';
const audit=spawnSync('npm',['audit','--json'],{encoding:'utf8',timeout:45000,maxBuffer:4*1024*1024});
try{
  const report=JSON.parse(audit.stdout);
  if(!report.metadata?.vulnerabilities||!report.vulnerabilities)throw Error('Audit unavailable');
  console.log('QA_AUDIT_COUNTS '+JSON.stringify(report.metadata.vulnerabilities));
  for(const [name,v] of Object.entries(report.vulnerabilities) as [string,any][]){
    console.log('QA_AUDIT_PACKAGE '+JSON.stringify({name,severity:v.severity,range:v.range,isDirect:v.isDirect,fixAvailable:v.fixAvailable,via:v.via?.map((x:any)=>typeof x==='string'?x:{title:x.title,url:x.url,range:x.range})}));
  }
}catch{console.log('QA_AUDIT_UNAVAILABLE');}
const types=spawnSync('npm',['run','lint','--','--pretty','false'],{encoding:'utf8',timeout:45000,maxBuffer:8*1024*1024});
const errors=(types.stdout||'').split(/\r?\n/).filter(s=>/error TS\d+:/.test(s));
console.log('QA_TYPECHECK '+JSON.stringify({exit:types.status,errors:errors.length,unavailable:types.error?.code||null}));
for(const line of errors.slice(0,70))console.log('QA_TYPE_ERROR '+line.slice(0,500));


// Generate a candidate in an isolated directory, without executing install scripts.
import {mkdtempSync,copyFileSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'spenddesk-vite-upgrade-'));
try{
  for(const f of ['package.json','package-lock.json'])copyFileSync(f,join(dir,f));
  const before=JSON.parse(readFileSync(join(dir,'package-lock.json'),'utf8'));
  const p=JSON.parse(readFileSync(join(dir,'package.json'),'utf8'));
  p.dependencies.vite='^7.0.0';p.devDependencies.esbuild='0.28.2';
  writeFileSync(join(dir,'package.json'),JSON.stringify(p,null,2)+'\n');
  const result=spawnSync('npm',['install','--package-lock-only','--ignore-scripts','--no-fund','--no-audit'],{cwd:dir,encoding:'utf8',timeout:90000,maxBuffer:8*1024*1024});
  if(result.status!==0)throw Error('candidate install failed: '+String(result.stderr).slice(0,1000));
  const after=JSON.parse(readFileSync(join(dir,'package-lock.json'),'utf8'));
  const check=spawnSync('npm',['audit','--json'],{cwd:dir,encoding:'utf8',timeout:45000,maxBuffer:4*1024*1024});
  const audit=JSON.parse(check.stdout);
  console.log('QA_UPGRADE_AUDIT '+JSON.stringify(audit.metadata?.vulnerabilities));
  const changed=Object.entries(after.packages).filter(([k,v])=>JSON.stringify(v)!==JSON.stringify(before.packages[k]));
  const removed=Object.keys(before.packages).filter(k=>!(k in after.packages));
  console.log('QA_UPGRADE_RESULT '+JSON.stringify({changed:changed.length,removed,vite:after.packages['node_modules/vite']?.version,esbuild:after.packages['node_modules/esbuild']?.version,node:process.version}));
  for(const [path,value] of changed)console.log('QA_UPGRADE_ENTRY '+JSON.stringify({path,value}));
}catch(e){console.log('QA_UPGRADE_FAILED '+String(e).slice(0,1000));}
finally{rmSync(dir,{recursive:true,force:true});}
