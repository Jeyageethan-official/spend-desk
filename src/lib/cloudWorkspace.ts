import { RealtimeChannel } from '@supabase/supabase-js';
import { BudgetConfig, GoogleSheetMeta, LendItem, Transaction } from '../types/finance';
import { CategoryDef, TelegramAlertConfig, UserProfile } from './storage';
import { getSupabase } from './supabase';

export interface CloudWorkspace {
  version: 1;
  updatedAt: number;
  transactions: Transaction[];
  lendItems: LendItem[];
  categories: CategoryDef[];
  budgetConfig: BudgetConfig;
  alertPhone: string;
  telegramAlertConfig: TelegramAlertConfig;
  activeSheet: GoogleSheetMeta | null;
  profile: UserProfile;
  currency: string;
  dailyRefresh?: boolean;
  /** Tombstones travel with the workspace so a delete stays deleted on every
   *  device: without them another device's stale push resurrects the record. */
  deletedTxIds?: string[];
  deletedLendIds?: string[];
  /**
   * The account scope this snapshot was built from. The local BroadcastChannel
   * and the realtime channel are shared with whatever is signed in RIGHT NOW,
   * so a save from account A that lands after account B took over would
   * otherwise overwrite B's ledger and B's profile with A's - the exact
   * "previous Gmail's cash / name" leak. Receivers ignore any workspace whose
   * owner is not their own scope. Workspaces written by older builds have no
   * owner and are accepted unchanged (the Supabase row itself is already
   * per-user, so only broadcasts ever carried foreign data).
   */
  owner?: string;
}

// QA compare-and-save baseline: never advance it merely because a remote
// notification arrived. A conflict must be reconciled before another write.
const qaBaselines = new Map<string, CloudWorkspace | null>();
let qaSaveTail: Promise<void> = Promise.resolve();

// Three-way merge: only independent changes are automatically reconciled.
const canonical = (value: unknown): string => {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  const record = value as Record<string, unknown>;
  return '{' + Object.keys(record).sort().map(k => JSON.stringify(k) + ':' + canonical(record[k])).join(',') + '}';
};
const equal = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const reconcileValue = <T>(base: T, local: T, remote: T): T => {
  if (equal(local, remote)) return local;
  if (equal(local, base)) return remote;
  if (equal(remote, base)) return local;
  throw new Error('Overlapping workspace edits. Pending changes retained.');
};
const reconcileRows = <T extends { id: string; createdAt: number }>(
  base: T[], local: T[], remote: T[], deleted: string[]
): T[] => {
  const maps = [base, local, remote].map(rows => new Map(rows.map(row => [row.id, row])));
  const ids = new Set([...maps[0].keys(), ...maps[1].keys(), ...maps[2].keys()]);
  const tombstones = new Set(deleted);
  const result: T[] = [];
  for (const id of ids) {
    const row = reconcileValue(maps[0].get(id), maps[1].get(id), maps[2].get(id));
    if (row && !tombstones.has(id)) result.push(row);
  }
  return result.sort((a, b) => b.createdAt - a.createdAt);
};
export const reconcileCloudWorkspace = (base: CloudWorkspace, local: CloudWorkspace, remote: CloudWorkspace): CloudWorkspace => {
  const deletedTxIds = Array.from(new Set([...(base.deletedTxIds || []), ...(local.deletedTxIds || []), ...(remote.deletedTxIds || [])]));
  const deletedLendIds = Array.from(new Set([...(base.deletedLendIds || []), ...(local.deletedLendIds || []), ...(remote.deletedLendIds || [])]));
  return {
    ...remote,
    transactions: reconcileRows(base.transactions, local.transactions, remote.transactions, deletedTxIds),
    lendItems: reconcileRows(base.lendItems, local.lendItems, remote.lendItems, deletedLendIds),
    categories: reconcileValue(base.categories, local.categories, remote.categories),
    budgetConfig: reconcileValue(base.budgetConfig, local.budgetConfig, remote.budgetConfig),
    alertPhone: reconcileValue(base.alertPhone, local.alertPhone, remote.alertPhone),
    telegramAlertConfig: reconcileValue(base.telegramAlertConfig, local.telegramAlertConfig, remote.telegramAlertConfig),
    activeSheet: reconcileValue(base.activeSheet, local.activeSheet, remote.activeSheet),
    profile: reconcileValue(base.profile, local.profile, remote.profile),
    currency: reconcileValue(base.currency, local.currency, remote.currency),
    dailyRefresh: reconcileValue(base.dailyRefresh, local.dailyRefresh, remote.dailyRefresh),
    deletedTxIds, deletedLendIds, owner: local.owner,
    updatedAt: Math.max(Date.now(), local.updatedAt, remote.updatedAt + 1),
  };
};

let activeWorkspaceChannel: RealtimeChannel | null = null;
let localBroadcast: BroadcastChannel | null | undefined;

// One shared BroadcastChannel for the whole app. Creating a fresh channel per
// call (the old behaviour) leaked channels whose onmessage handlers still fired
// with stale closures - a second apply of old workspace data.
const getLocalBroadcast = (): BroadcastChannel | null => {
  if (localBroadcast !== undefined) return localBroadcast;
  localBroadcast = null;
  try {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      localBroadcast = new BroadcastChannel('spenddesk_workspace_sync');
    }
  } catch {
    // Safari Private Browsing or tracking protection blocks BroadcastChannel
  }
  return localBroadcast;
};

const getCurrentUserId = async (): Promise<string | null> => {
  const { data: { session } } = await getSupabase().auth.getSession();
  if (session?.user?.id) return session.user.id;
  const { data: { user } } = await getSupabase().auth.getUser();
  return user?.id || null;
};

export const fetchCloudWorkspace = async (): Promise<CloudWorkspace | null> => {
  const userId = await getCurrentUserId();
  if (!userId) return null;
  const { data, error } = await getSupabase()
    .from('user_workspaces')
    .select('workspace')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  const workspace = (data?.workspace ?? null) as CloudWorkspace | null;
  if (!qaBaselines.has(userId)) qaBaselines.set(userId, workspace);
  return workspace;
};

export const saveCloudWorkspace = async (workspace: CloudWorkspace): Promise<void> => {
  const { data: { user }, error: authError } = await getSupabase().auth.getUser();
  if (authError || !user) throw new Error('Sign in is required for cloud sync.');
  const owner = user.email?.trim().toLowerCase();
  if (owner !== 'spenddesk.qa@example.com' || workspace.owner?.trim().toLowerCase() !== owner) {
    throw new Error('This QA build only supports the authorized QA workspace.');
  }
  const userId = user.id;
  const next = JSON.parse(JSON.stringify(workspace)) as CloudWorkspace;
  const capturedBase = qaBaselines.get(userId);
  // Serialize writes in this tab. The database compare-and-save also protects
  // against another tab/device changing the same baseline.
  const task = qaSaveTail.then(async () => {
    if (await getCurrentUserId() !== userId) throw new Error('Account changed before cloud save.');
    if (!qaBaselines.has(userId)) {
      throw new Error('Load the cloud workspace before saving.');
    }
    let expected = qaBaselines.get(userId) ?? null;
    let candidate = next;
    if (!equal(capturedBase, expected)) {
      if (!capturedBase || !expected) throw new Error('Workspace baseline changed. Reload before retrying.');
      candidate = reconcileCloudWorkspace(capturedBase, next, expected);
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      if (await getCurrentUserId() !== userId) throw new Error('Account changed before cloud save.');
      const { data, error } = await getSupabase().rpc('spenddesk_compare_save_qa_v2092', {
        p_user_id: userId, p_expected: expected, p_next: candidate,
      });
      if (error) throw error;
      if (data === 'saved' || data === 'already_saved') {
        qaBaselines.set(userId, candidate);
        break;
      }
      if (data !== 'conflict' || attempt === 2 || !expected) {
        throw new Error('Cloud workspace conflict. Pending changes retained.');
      }
      const { data: row, error: readError } = await getSupabase()
        .from('user_workspaces').select('workspace').eq('user_id', userId).maybeSingle();
      if (readError) throw readError;
      const remote = row?.workspace as CloudWorkspace | undefined;
      if (!remote || remote.version !== 1 || remote.owner !== owner) {
        throw new Error('Unable to reconcile remote workspace safely.');
      }
      candidate = reconcileCloudWorkspace(expected, candidate, remote);
      expected = remote;
    }
    try {
      getLocalBroadcast()?.postMessage({ userId });
    } catch (e) {
      console.warn('Local broadcast error:', e);
    }
  });
  qaSaveTail = task.catch(() => {});
  await task;
};

export const subscribeToCloudWorkspace = async (
  onWorkspace: (workspace: CloudWorkspace) => void
): Promise<RealtimeChannel | null> => {
  const userId = await getCurrentUserId();
  if (!userId) return null;

  const handleWorkspace = (ws: CloudWorkspace | undefined) => {
    if (ws) onWorkspace(ws);
  };

  // Treat cross-tab notifications as hints. Fetch through the authenticated
  // database instead of trusting data supplied by another browser tab.
  const localBc = getLocalBroadcast();
  if (localBc) {
    localBc.onmessage = (event) => {
      if (event.data?.userId !== userId) return;
      void getCurrentUserId().then(async (current) => {
        if (current !== userId) return;
        const ws = await fetchCloudWorkspace();
        if (ws && activeWorkspaceChannel === channel &&
            await getCurrentUserId() === userId) handleWorkspace(ws);
      }).catch(console.warn);
    };
  }

  // PostgreSQL changes enforce the table SELECT policy. Do not transmit
  // financial snapshots through a public client Broadcast channel.
  const channel = getSupabase()
    .channel(`spenddesk-workspace-db-${userId}`)
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'user_workspaces',
      filter: `user_id=eq.${userId}`,
    }, (payload) => {
      if (activeWorkspaceChannel !== channel) return;
      handleWorkspace((payload.new as { workspace?: CloudWorkspace })?.workspace);
    })
    .subscribe();
  activeWorkspaceChannel = channel;

  return channel;
};

export const unsubscribeFromCloudWorkspace = (channel: RealtimeChannel | null) => {
  if (activeWorkspaceChannel === channel) {
    activeWorkspaceChannel = null;
  }
  const localBc = getLocalBroadcast();
  if (localBc) {
    try { localBc.onmessage = null; } catch {}
  }
  if (channel) void getSupabase().removeChannel(channel);
};
