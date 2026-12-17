import { animate, motion } from './motion';

/** Retain the approved Records card and keyed rows across source render calls. */
export function patchRecords(list: HTMLElement, html: string) {
  const template = document.createElement('template'); template.innerHTML = html;
  const desired = [...template.content.children] as HTMLElement[];
  // Demo rows predate the native engine identity bridge. Remove them once so
  // only keyed engine rows participate in later in-place updates.
  list.querySelectorAll<HTMLElement>(':scope > .transaction:not([data-engine-id]),:scope > .transaction[data-engine-id=""]').forEach(node => node.remove());
  const old = new Map([...list.querySelectorAll<HTMLElement>(':scope > .transaction')].map(n => [n.dataset.engineId, n]));
  const positions = new Map([...old.values()].map(n => [n, n.getBoundingClientRect().top]));
  const panel = list.closest<HTMLElement>('.records-enhanced');
  panel?.classList.add('sd5-list-transitioning');
  for (const node of [...list.children]) if (!node.classList.contains('transaction')) node.remove();
  for (const next of desired) {
    const existing = old.get(next.dataset.engineId);
    if (existing && next.dataset.engineId) {
      old.delete(next.dataset.engineId);
      const changed = existing.querySelector('.grow')?.innerHTML !== next.querySelector('.grow')?.innerHTML || existing.querySelector(':scope > b')?.textContent !== next.querySelector(':scope > b')?.textContent;
      if (changed) {
        existing.innerHTML = next.innerHTML;
        // Filtering should feel like a calm content refresh.  Do not shift a
        // row vertically here: a quick filter change made that movement read
        // as the list "falling" before its final order settled.
        void animate(existing, [{ opacity: .7 }, { opacity: 1 }], 160, motion.open);
      }
      existing.dataset.engineTime = next.dataset.engineTime;existing.dataset.engineDate=next.dataset.engineDate;existing.dataset.dateGrouped=next.dataset.dateGrouped;
      list.append(existing);
      const delta = (positions.get(existing) || 0) - existing.getBoundingClientRect().top;
      if (delta) void animate(existing, [{ opacity: .82 }, { opacity: 1 }], 140, motion.open);
    } else {
      list.append(next);
      if (next.classList.contains('transaction')) void animate(next, [{ opacity: 0 }, { opacity: 1 }], 160, motion.open);
    }
  }
  for (const node of old.values()) {
    node.inert = true;
    node.classList.remove('sd5-selected');
    delete node.dataset.engineId;
    void animate(node, [{ opacity: 1, height: `${node.offsetHeight}px`, overflow: 'hidden' }, { opacity: 0, height: '0px', paddingTop: '0px', paddingBottom: '0px', overflow: 'hidden' }], 180, motion.close).then(() => node.remove());
  }
  let date='';for(const node of [...list.querySelectorAll<HTMLElement>(':scope > .transaction[data-engine-id]')]){const d=node.dataset.engineDate;if(node.dataset.dateGrouped==='true'&&d&&d!==date){const head=document.createElement('div');head.className='sd-record-date';head.textContent=new Date(d+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});node.before(head);date=d;}}
  if(panel?.classList.contains('sd5-selecting')) queueMicrotask(()=> (window as unknown as {__spendDeskDashboardV5?:{refreshRecordSelection?():void}}).__spendDeskDashboardV5?.refreshRecordSelection?.());
  window.setTimeout(() => panel?.classList.remove('sd5-list-transitioning'), 240);
}

export function commitDashboard(root: HTMLElement, html: string) {
  const template = document.createElement('template'); template.innerHTML = html;
  const current = root.querySelector<HTMLElement>('.app'), next = template.content.querySelector<HTMLElement>('.app');
  if (!current || !next || !root.querySelector('.records-enhanced') || !template.content.querySelector('#sd5list')) { root.innerHTML = html; return; }
  current.className = next.className;
  const content = current.querySelector<HTMLElement>('.content')!, future = next.querySelector<HTMLElement>('.content')!;
  // Source content above Records can change between Home and its native record list.
  // Keep wallet/metric elements stable for amount interpolation. The budget panel
  // is source-owned though: its approved "budget not set" and runway layouts are
  // distinct, so replace only that panel when the source changes state.
  for (const selector of ['.wallet', '.metrics']) {
    const old = content.querySelector<HTMLElement>(selector), fresh = future.querySelector<HTMLElement>(selector);
    if (!fresh) old?.remove();
    else if (!old) content.insertBefore(fresh.cloneNode(true), content.querySelector('.records-enhanced'));
  }
  const oldBudget = content.querySelector<HTMLElement>('.panel:not(:has(#sd5list))');
  const freshBudget = future.querySelector<HTMLElement>('.panel:not(:has(#sd5list))');
  if (!freshBudget) oldBudget?.remove();
  else if (oldBudget) oldBudget.replaceWith(freshBudget.cloneNode(true));
  else content.insertBefore(freshBudget.cloneNode(true), content.querySelector('.records-enhanced'));
  const panel = content.querySelector<HTMLElement>('.records-enhanced')!;
  const freshPanel = future.querySelector('#sd5list')!.closest('.panel')!;
  panel.querySelectorAll<HTMLElement>('[data-period]').forEach(button => {
    button.classList.toggle('on', Boolean(freshPanel.querySelector(`[data-period="${button.dataset.period}"].on`)));
  });
  patchRecords(panel.querySelector('#sd5list')!, freshPanel.querySelector('#sd5list')!.innerHTML);
  const oldOverlay = current.querySelector(':scope > .overlay'), newOverlay = next.querySelector(':scope > .overlay');
  const signature = (node: Element | null) => node?.querySelector('h2,b')?.textContent + ':' + node?.querySelector('.c1x-seg .selected')?.textContent.trim();
  if (!newOverlay) oldOverlay?.remove();
  else if (!oldOverlay || signature(oldOverlay) !== signature(newOverlay)) { oldOverlay?.remove(); current.append(newOverlay.cloneNode(true)); }
  current.querySelectorAll('[data-page]').forEach(button => {
    const match = next.querySelector(`[data-page="${(button as HTMLElement).dataset.page}"].active`);
    button.classList.toggle('active', Boolean(match));
  });
}
