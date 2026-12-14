// Read-only smoke checks against the deployed QA functions. No credentials,
// ledger writes, Google requests or Telegram delivery are involved.
const root='https://nlomzcogrzaejbwnhmjx.supabase.co/functions/v1/';
const good=['https://spenddesk-staging-l4akdy9f3-jeyageethan.vercel.app','https://spenddesk-staging-git-qa-native-backend-veri-a87681-jeyageethan.vercel.app'];
const bad='https://untrusted.example.invalid';
let passed=0;
for (const slug of ['spenddesk-qa-integrations','spenddesk-qa-sheets-connect']) {
  for (const origin of [...good,bad]) {
    const res=await fetch(root+slug,{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,apikey,content-type,x-client-info'},signal:AbortSignal.timeout(15000)});
    const allowed=res.headers.get('access-control-allow-origin');
    if(origin===bad ? (res.ok||allowed===origin||allowed==='*') : (!res.ok||allowed!==origin)) throw Error(slug+' origin check failed: '+origin+' '+res.status);
    console.log('PASS '+slug+' '+(origin===bad?'rejects unknown origin':'allows exact preview origin'));passed++;
  }
  const res=await fetch(root+slug,{method:'POST',headers:{Origin:good[0],'Content-Type':'application/json'},body:JSON.stringify({action:'status'}),signal:AbortSignal.timeout(15000)});
  if(![401,403].includes(res.status))throw Error(slug+' unauthorized request not rejected: '+res.status);
  console.log('PASS '+slug+' rejects missing authentication');passed++;
}
console.log('All '+passed+' live QA endpoint security checks passed.');

export {};
