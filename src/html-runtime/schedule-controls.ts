import { nextScheduledBackupAt, type SessionSchedule } from './stage-backup-schedule';

const chevron='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>';
const check='<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>';
let openPicker:HTMLDialogElement|null=null;
/** Custom accessible picker writes only to the source schedule draft. The native
 * select remains the canonical value and its original change handlers run. */
export function enhanceScheduleControls(root:HTMLElement,read:()=>(Omit<Partial<SessionSchedule>,'mode'>&{mode?:string})|undefined){
  const section=root.querySelector<HTMLElement>('.i7-schedule');if(!section)return;
  for(const select of section.querySelectorAll<HTMLSelectElement>('select[data-field]')){
    if(select.disabled||select.dataset.sdPickerReady==='true')continue;
    select.dataset.sdPickerReady='true';
    const trigger=document.createElement('button');trigger.type='button';trigger.className='i7-picker-trigger';trigger.dataset.sdSchedulePicker='true';trigger.setAttribute('aria-haspopup','dialog');trigger.setAttribute('aria-expanded','false');
    const value=document.createElement('span');value.className='i7-picker-value';trigger.append(value);const arrow=document.createElement('span');arrow.innerHTML=chevron;trigger.append(arrow);
    const label=select.getAttribute('aria-label')||'Choose an option';
    const update=()=>{value.textContent=select.selectedOptions[0]?.textContent||'Choose';trigger.setAttribute('aria-label',label+': '+value.textContent);};
    update();select.hidden=true;select.insertAdjacentElement('afterend',trigger);
    select.addEventListener('change',update);
    trigger.addEventListener('click',event=>{
      event.preventDefault();event.stopPropagation();
      if(openPicker||!select.isConnected||select.disabled)return;
      const dialog=document.createElement('dialog');dialog.className='i7-picker-dialog';dialog.setAttribute('aria-label',label);
      const title=document.createElement('h3');title.textContent=label;const list=document.createElement('div');list.className='i7-picker-options';const actions=document.createElement('div');actions.className='i7-picker-footer';const done=document.createElement('button');done.type='button';done.textContent='Cancel';actions.append(done);dialog.append(title);
      let search:HTMLInputElement|undefined;
      if(select.options.length>20){search=document.createElement('input');search.type='search';search.placeholder='Search '+(select.dataset.field==='zone'?'time zones':'days');search.setAttribute('aria-label',search.placeholder);dialog.append(search);}
      dialog.append(list,actions);
      let settled=false;const close=()=>{if(settled)return;settled=true;if(dialog.open)dialog.close();dialog.remove();if(openPicker===dialog)openPicker=null;trigger.setAttribute('aria-expanded','false');if(trigger.isConnected)trigger.focus({preventScroll:true});};
      const render=()=>{list.replaceChildren();const q=(search?.value||'').trim().toLowerCase();for(const opt of Array.from(select.options)){if(opt.disabled||!opt.textContent?.toLowerCase().includes(q))continue;const b=document.createElement('button');b.type='button';b.className='i7-picker-option';b.setAttribute('aria-pressed',String(opt.value===select.value));const name=document.createElement('span');name.textContent=opt.textContent;b.append(name);if(opt.value===select.value){const mark=document.createElement('span');mark.innerHTML=check;b.append(mark);}b.addEventListener('click',()=>{if(select.isConnected&&!select.disabled&&root.contains(select)){select.value=opt.value;select.dispatchEvent(new Event('change',{bubbles:true}));update();}close();});list.append(b);}if(!list.childElementCount){const empty=document.createElement('p');empty.textContent='No matching options';list.append(empty);}};
      search?.addEventListener('input',render);done.addEventListener('click',close);dialog.addEventListener('cancel',e=>{e.preventDefault();close();});dialog.addEventListener('close',close,{once:true});dialog.addEventListener('click',e=>{if(e.target===dialog){const rect=dialog.getBoundingClientRect();if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)close();}});
      document.body.append(dialog);openPicker=dialog;trigger.setAttribute('aria-expanded','true');render();try{dialog.showModal();(search||list.querySelector<HTMLButtonElement>('[aria-pressed="true"]')||done).focus();}catch{close();}
    });
  }
  const preview=section.querySelector<HTMLElement>('[data-sd-schedule-next]');
  if(preview){let text='Choose a valid schedule';try{const d=read();if(d&&d.mode!=='Manual'){const next=nextScheduledBackupAt(Date.now(),d as SessionSchedule);text=new Intl.DateTimeFormat(undefined,{timeZone:d.zone,dateStyle:'medium',timeStyle:'short'}).format(next)+' · if app stays open';}}catch{}if(preview.textContent!==text)preview.textContent=text;}
}
