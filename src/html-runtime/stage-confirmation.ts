import './stage-confirmation.css';
export type StageConfirmation={title:string;message:string;confirmLabel:string;destructive?:boolean};
/** Native top-layer dialog. A second request cannot implicitly approve the first.
 * Fail closed when the browser cannot open the dialog. */
let active=false;
export function confirmStageAction(options:StageConfirmation):Promise<boolean>{
  if(active)return Promise.resolve(false);
  return new Promise(resolve=>{
    const previous=document.activeElement as HTMLElement|null;
    const dialog=document.createElement('dialog');dialog.className='sd-p2-confirm';dialog.setAttribute('aria-labelledby','sd-p2-confirm-title');dialog.setAttribute('aria-describedby','sd-p2-confirm-message');
    const title=document.createElement('h3');title.id='sd-p2-confirm-title';title.textContent=options.title;
    const message=document.createElement('p');message.id='sd-p2-confirm-message';message.textContent=options.message;
    const actions=document.createElement('div');actions.className='sd-p2-confirm-actions';
    const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Cancel';
    const ok=document.createElement('button');ok.type='button';ok.textContent=options.confirmLabel;ok.className=options.destructive?'is-danger':'is-primary';
    actions.append(cancel,ok);dialog.append(title,message,actions);document.body.append(dialog);
    active=true;let settled=false;
    const finish=(approved:boolean)=>{if(settled)return;settled=true;active=false;window.removeEventListener('pagehide',onHide);if(dialog.open)dialog.close();dialog.remove();if(previous?.isConnected&&!previous.closest('[inert]'))previous.focus({preventScroll:true});resolve(approved);};
    const onHide=()=>finish(false);
    cancel.addEventListener('click',()=>finish(false));ok.addEventListener('click',()=>finish(true));
    dialog.addEventListener('cancel',event=>{event.preventDefault();finish(false);});dialog.addEventListener('close',()=>finish(false));
    window.addEventListener('pagehide',onHide,{once:true});
    try{dialog.showModal();cancel.focus({preventScroll:true});}catch{finish(false);}
  });
}
