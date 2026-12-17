/** V2.04 local staging journal. Never sends writes to the live database. */
import type { CloudWorkspace } from '../lib/cloudWorkspace';
import type { RuntimeWorkspace } from './contracts';
import type { User } from '@supabase/supabase-js';
import { projectStageWorkspace, stageClient } from './auth-stage';
import { buildStageCandidate } from './stage-persistence';

type Owner = Pick<User,'id'|'email'|'user_metadata'>;
type Rows = Pick<RuntimeWorkspace,'transactions'|'lendItems'>;
type Journal = { version:1; ownerId:string; baseHash:string; savedAt:number } & Rows;
type StorageLike = Pick<Storage,'getItem'|'setItem'|'removeItem'>;
const canonical=(v:unknown):string=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':v!==null&&typeof v==='object'?'{'+Object.entries(v).filter(([,x])=>x!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,x])=>JSON.stringify(k)+':'+canonical(x)).join(',')+'}':JSON.stringify(v)??'null';
export async function snapshotHash(remote:CloudWorkspace|null):Promise<string>{
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(remote)));
  return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
}
export const draftKey=(id:string)=>'spenddesk:v204:draft:'+id;
export class StageOfflineJournal {
  private raw:string|null;
  private record:Journal|null=null;
  private revision=0;
  readonly conflict:boolean;
  constructor(private user:Owner,private base:CloudWorkspace|null,private baseHash:string,private storage:StorageLike){
    this.raw=storage.getItem(draftKey(user.id));
    if(this.raw!==null){
      const r=JSON.parse(this.raw) as Journal;
      if(!r||r.version!==1||r.ownerId!==user.id||! /^[0-9a-f]{64}$/.test(r.baseHash)||!Number.isFinite(r.savedAt)||!Array.isArray(r.transactions)||!Array.isArray(r.lendItems))throw Error('Local draft needs review; it has not been removed.');
      this.record=r;
      // Validate without applying remote tombstones to locally retained draft rows.
      const defaults=buildStageCandidate(user,base,projectStageWorkspace(user,base),0);
      projectStageWorkspace(user,{...defaults,transactions:r.transactions,lendItems:r.lendItems,deletedTxIds:[],deletedLendIds:[]});
      if(new Set(r.transactions.map(t=>t.id)).size!==r.transactions.length||new Set(r.lendItems.map(l=>l.id)).size!==r.lendItems.length)throw Error('Duplicate IDs in local draft.');
    }
    // A cloud save may have succeeded just before a reload. Only clear a
    // stale journal when BOTH projected ledgers exactly match verified cloud.
    // A genuinely different draft is never discarded or overwritten here.
    if(this.record&&this.record.baseHash!==baseHash){
      const confirmed=projectStageWorkspace(user,base);
      if(canonical(this.record.transactions)===canonical(confirmed.transactions)&&canonical(this.record.lendItems)===canonical(confirmed.lendItems)){
        this.check();this.storage.removeItem(draftKey(user.id));this.raw=null;this.record=null;
      }
    }
    this.conflict=!!this.record&&this.record.baseHash!==baseHash;
    if(this.record&&!this.conflict)buildStageCandidate(user,base,this.restore(projectStageWorkspace(user,base)),this.record.savedAt);
  }
  get hasDraft(){return this.record!==null;}
  get draftRevision(){return this.revision;}
  restore(workspace:RuntimeWorkspace):RuntimeWorkspace{return this.record?{...workspace,transactions:this.record.transactions,lendItems:this.record.lendItems}:workspace;}
  private check(){if(this.storage.getItem(draftKey(this.user.id))!==this.raw)throw Error('Draft changed in another tab. Reload before editing.');}
  save(workspace:RuntimeWorkspace){
    if(this.conflict)throw Error('Cloud changed. Export or discard the retained draft before editing.');
    this.check();
    const candidate=buildStageCandidate(this.user,this.base,workspace,Date.now());
    const original=projectStageWorkspace(this.user,this.base);
    if(canonical(workspace.transactions)===canonical(original.transactions)&&canonical(workspace.lendItems)===canonical(original.lendItems)){this.discard();return;}
    // Keep only ledger rows, not the full cloud snapshot or integration credentials.
    const record:Journal={version:1,ownerId:this.user.id,baseHash:this.baseHash,savedAt:Date.now(),transactions:workspace.transactions,lendItems:workspace.lendItems};
    // candidate validation above is intentional; do not store unrelated fields.
    void candidate;
    const raw=JSON.stringify(record);this.storage.setItem(draftKey(this.user.id),raw);this.raw=raw;this.record=JSON.parse(raw);this.revision++;
  }
  discard(){this.check();this.storage.removeItem(draftKey(this.user.id));this.raw=null;this.record=null;this.revision++;}
  exportJson(){if(!this.record)throw Error('No local draft.');return JSON.stringify(this.record,null,2);}
}
/** Same-origin, same-account exclusive editor. No unsafe fallback if Web Locks is missing. */
export async function acquireDraftLock(ownerId:string):Promise<()=>void>{
  if(!navigator.locks)throw Error('This browser cannot safely lock a local draft. Use read-only staging.');
  return new Promise((resolve,reject)=>{
    void navigator.locks.request(draftKey(ownerId),{ifAvailable:true},async lock=>{
      if(!lock){reject(Error('This account already has a draft open in another tab.'));return;}
      await new Promise<void>(release=>resolve(release));
    }).catch(reject);
  });
}
/** If an exclusive editor cannot be acquired, allow only a verified cloud preview.
 * Never steal a lock or read/modify another tab's local journal. */
export async function tryAcquireDraftLock(ownerId:string):Promise<(()=>void)|null>{
  try{return await acquireDraftLock(ownerId);}catch{return null;}
}
let watchSequence=0;
export type RemoteNotice='checking'|'current'|'changed'|'offline'|'unavailable';
/** Events are invalidation hints only, never authoritative workspace payloads. */
export function watchStageRemote(user:Owner,baseHash:string,notice:(state:RemoteNotice, snapshot?:{remote:CloudWorkspace|null;workspace:RuntimeWorkspace;hash:string})=>void){
  const c=stageClient();let disposed=false,running=false,again=false,subscribed=false,checked=false,lastChecked=0;let timer:ReturnType<typeof setInterval>|undefined;
  const report=(s:RemoteNotice,snapshot?:{remote:CloudWorkspace|null;workspace:RuntimeWorkspace;hash:string})=>{if(!disposed)notice(s,snapshot);};
  const check=async()=>{
    if(disposed)return;if(running){again=true;return;}if(!navigator.onLine){report('offline');return;}
    running=true;if(!checked)report('checking');
    try{
      const first=await c.auth.getUser();if(first.error||first.data.user?.id!==user.id)throw Error('Account changed or unverified');
      const {data,error}=await c.from('user_workspaces').select('workspace').eq('user_id',user.id).maybeSingle();if(error)throw error;
      const last=await c.auth.getUser();if(last.error||last.data.user?.id!==user.id)throw Error('Account changed or unverified');
      const remote=(data?.workspace??null) as CloudWorkspace|null;const workspace=projectStageWorkspace(user,remote);
      const hash=await snapshotHash(remote);
      report(navigator.onLine?(hash===baseHash?'current':'changed'):'offline',navigator.onLine?{remote,workspace,hash}:undefined);
    }catch{report(navigator.onLine?'unavailable':'offline');}finally{checked=true;lastChecked=Date.now();running=false;if(again&&!disposed){again=false;void check();}}
  };
  const channel=c.channel('stage-v204:'+user.id+':'+(++watchSequence))
    .on('postgres_changes',{event:'*',schema:'public',table:'user_workspaces',filter:'user_id=eq.'+user.id},()=>void check())
    .subscribe(status=>{
      subscribed=status==='SUBSCRIBED';if(subscribed)void check();
      // If the event stream drops, verify through the authenticated workspace read.
      if(!running&&(status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED'))void check();
    });
  const offline=()=>report('offline');const visible=()=>{if(document.visibilityState==='visible')void check();};
  window.addEventListener('online',check);window.addEventListener('offline',offline);document.addEventListener('visibilitychange',visible);
  // Reconcile missed events (including DELETE filter limitations) while visible.
  timer=setInterval(()=>{if(Date.now()-lastChecked>=(subscribed?60000:10000))visible();},5000);void check();
  return ()=>{disposed=true;clearInterval(timer);window.removeEventListener('online',check);window.removeEventListener('offline',offline);document.removeEventListener('visibilitychange',visible);void c.removeChannel(channel);};
}
