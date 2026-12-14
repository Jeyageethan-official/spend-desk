// Session-only daily schedule. Nothing here persists a key or passphrase.
export function nextDailyBackupAt(now:number,time:string):number{
  if(!Number.isFinite(now)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw Error('Invalid backup schedule');
  const [hour,minute]=time.split(':').map(Number);
  const next=new Date(now);next.setHours(hour,minute,0,0);
  if(next.getTime()<=now)next.setDate(next.getDate()+1);
  return next.getTime();
}
export type BackupTick='wait'|'run';
export function backupTick(now:number,due:number,eligible:boolean,busy:boolean):BackupTick{
  return Number.isFinite(now)&&Number.isFinite(due)&&now>=due&&eligible&&!busy?'run':'wait';
}
