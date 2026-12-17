import { validateSalaryChange, type SalarySource } from '../lib/salaryLedger';
import { getLocalDateString } from '../lib/calculations';
import { loadPendingSync, markLendDelete, markLendUpsert, markTransactionDelete, markTransactionUpsert } from '../lib/pendingSync';
import { markLendIdsDeleted, markTxIdDeleted, unmarkLendIdDeleted, unmarkTxIdDeleted } from '../lib/storage';
import { markSheetSyncDirty } from '../lib/sheetOutbox';
import type { LendItem, Transaction } from '../types/finance';
import type { HtmlRuntimeStore } from './store';
import type { WorkspaceController } from './workspace-controller';

export type LendDraft = Omit<LendItem, 'id' | 'createdAt' | 'settledAt' | 'settlementTxId'>;
const id = () => `lend-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export class LendingController {
  constructor(private readonly store: HtmlRuntimeStore, private readonly workspace: WorkspaceController) {}

  create(draft: LendDraft): LendItem {
    this.validate(draft);
    const item: LendItem = { ...draft, id: id(), createdAt: Date.now(), amount: Math.abs(draft.amount) };
    if (draft.salarySource) {
      const principal: Transaction = { id: `tx-principal-${item.id}`, date:item.date,time:new Date().toTimeString().slice(0,5),createdAt:item.createdAt,type:item.type==='lent'?'cash_expense':'cash_added',paymentMethod:'Cash',category:'Other',notes:`${item.type==='lent'?'Money lent to':'Money borrowed from'} ${item.personName}`,amount:item.amount,salarySource:item.type==='borrowed'?'General':draft.salarySource,salaryMovement:item.type==='lent'?'lend':'borrow' };
      item.principalTxId=principal.id; item.salarySource=principal.salarySource;
      const before=this.transactions(); const next=[principal,...before]; validateSalaryChange(before,next);
      if(this.workspace.isStageDraft()){this.workspace.persistStageRows(next,[item,...this.items()]);this.workspace.markDraftChanged();return item;}
      this.workspace.persistTransactions(next);
      try {this.saveLends([item,...this.items()],item);} catch(e){this.workspace.persistTransactions(before);throw e;}
      if(this.workspace.isStageDraft()){this.workspace.markDraftChanged();return item;}
      markTransactionUpsert(principal,this.workspace.getScope());markSheetSyncDirty(this.workspace.getScope());this.refreshQueue();
    } else this.saveLends([item, ...this.items()], item);
    return item;
  }

  update(itemId: string, draft: LendDraft): LendItem {
    this.validate(draft);
    const current = this.items().find((item) => item.id === itemId);
    if (!current) throw new Error('Lending record was not found.');
    if(current.principalTxId&&(draft.amount!==current.amount||draft.date!==current.date||draft.type!==current.type||draft.salarySource!==current.salarySource))throw Error('Linked principal cannot be changed directly. Review the lending record.');
    const next: LendItem = { ...current, ...draft, amount: Math.abs(draft.amount) };
    this.saveLends(this.items().map((item) => item.id === itemId ? next : item), next);
    return next;
  }

  toggleSettlement(itemId: string, now = new Date(), source?:SalarySource): LendItem {
    const current = this.items().find((item) => item.id === itemId);
    if (!current) throw new Error('Lending record was not found.');
    if (current.status === 'pending') return this.settle(itemId, this.outstandingFor(current), now, source);
    return this.reopen(itemId);
  }

  /** Records a real cash repayment without creating duplicate linked ledger
   * rows. The supplied L7 screen exposes full settlement; this controller
   * also supports a future approved partial-repayment control safely. */
  settle(itemId: string, repaymentAmount: number, now = new Date(), source?:SalarySource): LendItem {
    const current = this.items().find((item) => item.id === itemId);
    if (!current) throw new Error('Lending record was not found.');
    const outstanding = this.outstandingFor(current), amount = Math.round(repaymentAmount * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0 || amount > outstanding) throw new Error('Enter a repayment up to the outstanding balance.');
    const scope = this.workspace.getScope();
    const before = this.transactions();
    let transactions = before;
    let added:Transaction|undefined;
    const settledAmount = Math.round(((current.settledAmount || 0) + amount) * 100) / 100;
    const settlementTxId = `tx-lendset-${current.id}-${String(settledAmount).replace('.', '_')}`;
    if (!transactions.some((transaction) => transaction.id === settlementTxId)) {
      const tx: Transaction = {
        id: settlementTxId, date: getLocalDateString(now), time: now.toTimeString().slice(0, 5),
        type: current.type === 'lent' ? 'cash_added' : 'cash_expense', category: 'Other', amount,
        paymentMethod: 'Cash',
        notes: current.type === 'lent' ? `Settlement received from ${current.personName} — ${current.thingsOrReason}` : `Settlement paid to ${current.personName} — ${current.thingsOrReason}`,
        createdAt: now.getTime(),
        ...(current.principalTxId?{salaryPrincipalId:current.principalTxId}:{}),
        ...(current.salarySource||source?{salarySource:current.type==='lent'?current.salarySource||'General':source||'General',salaryMovement:current.type==='lent'?'receive' as const:'repay' as const}:{}),
      };
      validateSalaryChange(transactions, [tx,...transactions]);
      added=tx;
      transactions = [tx, ...transactions];
      if(!this.workspace.isStageDraft())this.workspace.persistTransactions(transactions);
    }
    const status = settledAmount >= current.amount ? 'settled' : 'pending';
    const settlementTxIds = [...new Set([...(current.settlementTxIds || (current.settlementTxId ? [current.settlementTxId] : [])), settlementTxId])];
    const next: LendItem = { ...current, status, settledAmount, settlementTxIds, settlementTxId, settledAt: status === 'settled' ? now.toISOString() : undefined };
    if(this.workspace.isStageDraft()){this.workspace.persistStageRows(transactions,this.items().map(item=>item.id===itemId?next:item));this.workspace.markDraftChanged();return next;}
    try{this.saveLends(this.items().map((item) => item.id === itemId ? next : item), next);}catch(e){if(added)this.workspace.persistTransactions(before);throw e;}
    if(this.workspace.isStageDraft()){this.workspace.markDraftChanged();return next;}
    if(added){unmarkTxIdDeleted(added.id,scope);markTransactionUpsert(added,scope);this.refreshQueue();}
    return next;
  }

  private reopen(itemId: string): LendItem {
    const current = this.items().find((item) => item.id === itemId);
    if (!current) throw new Error('Lending record was not found.');
    const scope = this.workspace.getScope();
    const linked = current.settlementTxIds || (current.settlementTxId ? [current.settlementTxId] : []);
    if (linked.length) {
      validateSalaryChange(this.transactions(),this.transactions().filter(t=>!linked.includes(t.id)));
      if(!this.workspace.isStageDraft())linked.forEach(id => { markTxIdDeleted(id, scope); markTransactionDelete(id, scope); });
      if(!this.workspace.isStageDraft())this.workspace.persistTransactions(this.transactions().filter(transaction => !linked.includes(transaction.id)));
    }
    const next: LendItem = { ...current, status: 'pending', settledAt: undefined, settledAmount: 0, settlementTxId: undefined, settlementTxIds: [] };
    if(this.workspace.isStageDraft()){this.workspace.persistStageRows(this.transactions().filter(t=>!linked.includes(t.id)),this.items().map(item=>item.id===itemId?next:item));this.workspace.markDraftChanged();return next;}
    this.saveLends(this.items().map((item) => item.id === itemId ? next : item), next);
    return next;
  }

  delete(itemId:string):void {this.deleteMany([itemId]);}
  deleteMany(ids:string[]):void {
    const selected=this.items().filter(item=>ids.includes(item.id));if(!selected.length)return;
    const scope=this.workspace.getScope();const linked=new Set(selected.flatMap(item=>[...(item.settlementTxIds||(item.settlementTxId?[item.settlementTxId]:[])),...(item.principalTxId?[item.principalTxId]:[])]));
    const before=this.transactions(),next=before.filter(t=>!linked.has(t.id));validateSalaryChange(before,next);
    if(this.workspace.isStageDraft()){this.workspace.persistStageRows(next,this.items().filter(item=>!ids.includes(item.id)));this.workspace.markDraftChanged();return;}
    if(linked.size)this.workspace.persistTransactions(next);
    try{this.workspace.persistLendItems(this.items().filter(item=>!ids.includes(item.id)));}catch(e){if(linked.size)this.workspace.persistTransactions(before);throw e;}
    if(this.workspace.isStageDraft()){this.workspace.markDraftChanged();return;}
    for(const id of linked){markTxIdDeleted(id,scope);markTransactionDelete(id,scope);}
    markLendIdsDeleted(selected.map(x=>x.id),scope);for(const item of selected)markLendDelete(item.id,scope);markSheetSyncDirty(scope);this.refreshQueue();
  }

  restoreDeleted(items: LendItem[], linked: Transaction[], scope: string): void {
    if (scope !== this.workspace.getScope()) throw new Error('Account changed; undo unavailable.');
    if (items.some(t=>this.items().some(x=>x.id===t.id)) || linked.some(t=>this.transactions().some(x=>x.id===t.id))) throw new Error('Record already exists; undo unavailable.');
    // Keep the original linked transaction identifiers and repayment metadata.
    validateSalaryChange(this.transactions(),[...linked,...this.transactions()]);
    if(this.workspace.isStageDraft()){this.workspace.persistStageRows([...linked,...this.transactions()],[...items,...this.items()]);this.workspace.markDraftChanged();return;}
    if(linked.length) this.workspace.persistTransactions([...linked,...this.transactions()]);
    this.workspace.persistLendItems([...items,...this.items()]);
    if(this.workspace.isStageDraft()){this.workspace.markDraftChanged();return;}
    for(const t of linked){unmarkTxIdDeleted(t.id,scope);markTransactionUpsert(t,scope);}
    for(const item of items){unmarkLendIdDeleted(item.id,scope);markLendUpsert(item,scope);}
    markSheetSyncDirty(scope);this.refreshQueue();
  }

  outstanding(type?: LendItem['type']): number {
    return this.items().filter((item) => item.status === 'pending' && (!type || item.type === type)).reduce((total, item) => total + this.outstandingFor(item), 0);
  }

  private saveLends(next: LendItem[], changed: LendItem): void {
    const scope = this.workspace.getScope();
    this.workspace.persistLendItems(next);
    if(this.workspace.isStageDraft()){this.workspace.markDraftChanged();return;}
    unmarkLendIdDeleted(changed.id, scope);
    markLendUpsert(changed, scope);
    markSheetSyncDirty(scope);
    this.refreshQueue();
  }

  private refreshQueue(): void {
    const pending = loadPendingSync(this.workspace.getScope());
    this.store.update((state) => ({ ...state, sync: { ...state.sync, phase: 'queued', pendingTransactionWrites: pending.transactionDeletes.length + Object.keys(pending.transactionUpserts).length, pendingLendWrites: pending.lendDeletes.length + Object.keys(pending.lendUpserts).length, settingsDirty: pending.settingsDirty } }));
  }
  private items(): LendItem[] { return this.store.getState().workspace?.lendItems || []; }
  private transactions(): Transaction[] { return this.store.getState().workspace?.transactions || []; }
  private outstandingFor(item: LendItem): number { return Math.max(0, Math.round((item.amount - (item.settledAmount || 0)) * 100) / 100); }
  private validate(draft: LendDraft): void {
    if (!draft.personName?.trim()) throw new Error('A person name is required.');
    if (!Number.isFinite(draft.amount) || draft.amount <= 0) throw new Error('Enter a valid amount.');
    if (!draft.date) throw new Error('A record date is required.');
  }
}
