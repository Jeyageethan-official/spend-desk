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

// Calculate compatible npm lockfile-only fixes in a temporary directory.
// Never install or execute dependency lifecycle scripts here.
import { mkdtempSync, copyFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'spenddesk-audit-'));
try{
  for(const f of ['package.json','package-lock.json'])copyFileSync(f,join(dir,f));
  const before=JSON.parse(readFileSync(join(dir,'package-lock.json'),'utf8'));
  const fix=spawnSync('npm',['audit','fix','--package-lock-only','--ignore-scripts','--json','--no-fund'],{cwd:dir,encoding:'utf8',timeout:60000,maxBuffer:8*1024*1024});
  const after=JSON.parse(readFileSync(join(dir,'package-lock.json'),'utf8'));
  const changes=Object.fromEntries(Object.entries(after.packages).filter(([k,v])=>JSON.stringify(v)!==JSON.stringify(before.packages[k])));
  const removed=Object.keys(before.packages).filter(k=>!(k in after.packages));
  console.log('QA_LOCK_FIX_RESULT '+JSON.stringify({exit:fix.status,changed:Object.keys(changes).length,removed}));
  for(const [path,value] of Object.entries(changes))console.log('QA_LOCK_ENTRY '+JSON.stringify({path,value}));
}catch{console.log('QA_LOCK_FIX_UNAVAILABLE');}
finally{rmSync(dir,{recursive:true,force:true});}
