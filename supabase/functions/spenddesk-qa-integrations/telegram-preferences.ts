export type TelegramLanguage='English'|'தமிழ்';
export type TelegramPreferences={amounts:boolean;language:TelegramLanguage};
export function validTelegramPreference(raw:unknown):raw is Partial<TelegramPreferences>{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return false;
 const p=raw as Record<string,unknown>;const keys=Object.keys(p);
 return keys.length===1&&(keys[0]==='amounts'?typeof p.amounts==='boolean':keys[0]==='language'&&(p.language==='English'||p.language==='தமிழ்'));
}
export function telegramSummary(prefs:TelegramPreferences, counts:{transactions:number;loans:number}, amounts:{currency:string;cash:unknown;salary:unknown}):string{
 const ta=prefs.language==='தமிழ்';
 const lines=[ta?'[SpendDesk QA] பதிவுகள் சேமிக்கப்பட்டன':'[SpendDesk QA] Cloud records saved'];
 if(prefs.amounts===true){
 const currency=/^[A-Z]{3}$/.test(amounts.currency)?amounts.currency:'LKR';
 for(const [label,v] of [[ta?'கையிருப்பு':'Cash wallet',amounts.cash],[ta?'மீதமுள்ள சம்பளம்':'Remaining salary',amounts.salary]] as const)if(typeof v==='number'&&Number.isFinite(v))lines.push(label+': '+currency+' '+v);
 }
 lines.push((ta?'பரிவர்த்தனைகள்':'Transactions')+': '+counts.transactions,(ta?'கடன் பதிவுகள்':'Loan records')+': '+counts.loans);
 return lines.join('\n');
}
