/** QA-only debounce. Eligibility is supplied by the authenticated workspace
 * guard. No blind retry after an uncertain write; manual retry owns that path. */
export class StageAutoSync {
  private timer: ReturnType<typeof setTimeout>|undefined;
  private key: number|null=null;
  private disposed=false;
  constructor(private readonly run:()=>void,private readonly delay=7000){}
  observe(key:number|null,eligible:boolean):void {
    if(this.disposed)return;
    if(!eligible||key===null){this.cancel();return;}
    if(this.key===key)return;
    this.cancel();this.key=key;
    this.timer=setTimeout(()=>{this.timer=undefined;if(!this.disposed)this.run();},this.delay);
  }
  cancel():void{if(this.timer!==undefined)clearTimeout(this.timer);this.timer=undefined;this.key=null;}
  dispose():void{this.disposed=true;this.cancel();}
}
