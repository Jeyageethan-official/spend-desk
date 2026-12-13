import { animate, motion } from './motion';

/**
 * The approved M15 document normally replaces its complete tree for every
 * filter/search operation.  This preserves its source markup while retaining
 * stable record nodes, matching the Dashboard Records card transition.
 */
export function patchM15Rows(list: HTMLElement, html: string) {
  const template = document.createElement('template');
  template.innerHTML = html;
  const desired = [...template.content.children] as HTMLElement[];
  const old = new Map(
    [...list.querySelectorAll<HTMLElement>(':scope > .record[data-record]')]
      .map(row => [row.dataset.record, row]),
  );
  const positions = new Map([...old.values()].map(row => [row, row.getBoundingClientRect().top]));

  // Date headings are source-owned and inexpensive. The keyed transaction
  // rows below are deliberately retained so their fade/settle is identical
  // to Dashboard's patchRecords behaviour.
  for (const child of [...list.children]) {
    if (!child.classList.contains('record')) child.remove();
  }
  for (const next of desired) {
    if (!next.classList.contains('record') || !next.dataset.record) {
      list.append(next);
      continue;
    }
    const existing = old.get(next.dataset.record);
    if (!existing) {
      list.append(next);
      void animate(next, [{ opacity: 0 }, { opacity: 1 }], 160, motion.open);
      continue;
    }
    old.delete(next.dataset.record);
    const changed = existing.innerHTML !== next.innerHTML || existing.className !== next.className;
    if (changed) {
      existing.className = next.className;
      existing.innerHTML = next.innerHTML;
      void animate(existing, [{ opacity: .7 }, { opacity: 1 }], 160, motion.open);
    }
    list.append(existing);
    const delta = (positions.get(existing) || 0) - existing.getBoundingClientRect().top;
    if (delta) void animate(existing, [{ opacity: .82 }, { opacity: 1 }], 140, motion.open);
  }
  for (const row of old.values()) {
    row.inert = true;
    delete row.dataset.record;
    void animate(row, [
      { opacity: 1, height: `${row.offsetHeight}px`, overflow: 'hidden' },
      { opacity: 0, height: '0px', paddingTop: '0px', paddingBottom: '0px', overflow: 'hidden' },
    ], 180, motion.close).then(() => row.remove());
  }
}

export function commitRecordsM15(root: HTMLElement, html: string) {
  // The Vite source boundary supplies the final shared shell before each
  // source render is committed. Keep this normalization here as well because
  // the M15 keyed renderer owns later filter/theme/device commits.
  const sourceShell = (window as Window & { __sdShellHtml?: (markup: string, page: string) => string }).__sdShellHtml;
  if (sourceShell) html = sourceShell(html, 'records');
  const template = document.createElement('template');
  template.innerHTML = html;
  const current = root.querySelector<HTMLElement>('.app');
  const next = template.content.querySelector<HTMLElement>('.app');
  const currentRecords = current?.querySelector<HTMLElement>('.records');
  const nextRecords = next?.querySelector<HTMLElement>('.records');
  const currentInner = current?.querySelector<HTMLElement>('.workspace-inner');
  const nextInner = next?.querySelector<HTMLElement>('.workspace-inner');
  if (!current || !next || !currentRecords || !nextRecords || !currentInner || !nextInner || current.className !== next.className) {
    root.innerHTML = html;
    return;
  }

  // Source-controlled header/toolbar/tab values must stay current; replacing
  // only these pieces leaves the record elements stable for the transition.
  const replace = (selector: string) => {
    const oldNode = current!.querySelector<HTMLElement>(selector);
    const newNode = next!.querySelector<HTMLElement>(selector);
    if (oldNode && newNode) oldNode.replaceWith(newNode.cloneNode(true));
    else if (oldNode) oldNode.remove();
  };
  replace(':scope > .main > .header');
  replace('.workspace-inner > .row.between');
  replace('.workspace-inner > .summary');
  replace('.surface > .toolbar');
  replace('.surface > .periodtabs');
  const currentTags = current.querySelector<HTMLElement>('.surface > .tags');
  const nextTags = next.querySelector<HTMLElement>('.surface > .tags');
  if (currentTags && nextTags) currentTags.replaceWith(nextTags.cloneNode(true));
  else if (currentTags) currentTags.remove();
  else if (nextTags) currentRecords.before(nextTags.cloneNode(true));

  patchM15Rows(currentRecords, nextRecords.innerHTML);

  // Selection mode swaps the bottom navigation for the approved management
  // panel, so it is intentionally source-replaced rather than animated.
  const currentTail = current.querySelector<HTMLElement>(':scope > .main > .tabs, :scope > .main > .management');
  const nextTail = next.querySelector<HTMLElement>(':scope > .main > .tabs, :scope > .main > .management');
  if (currentTail && nextTail && currentTail.outerHTML !== nextTail.outerHTML) currentTail.replaceWith(nextTail.cloneNode(true));
  else if (!currentTail && nextTail) current.querySelector('.main')?.append(nextTail.cloneNode(true));
  else if (currentTail && !nextTail) currentTail.remove();

  const oldVeil = current.querySelector(':scope > .veil'), newVeil = next.querySelector(':scope > .veil');
  if (oldVeil && newVeil && !current.classList.contains('open')) oldVeil.replaceWith(newVeil.cloneNode(true));
  const oldSheet = current.querySelector(':scope > .sheet'), newSheet = next.querySelector(':scope > .sheet');
  if (oldSheet && newSheet && !current.classList.contains('open')) oldSheet.replaceWith(newSheet.cloneNode(true));
}
