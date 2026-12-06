import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type { EntityTable } from 'dexie';
import { db } from '../data/db';
import type { BaseEntity } from '../domain/types';
import { firestoreDb, handleFirestoreError, OperationType, OWNER_EMAIL } from './firebase';

const ALLOWED_TABLES = new Set([
  'accounts',
  'categories',
  'tags',
  'transaction_tags',
  'transactions',
  'merchant_rules',
  'recurring_rules',
  'scheduled_items',
  'budgets',
  'goals',
  'emi_plans',
  'emi_installments',
  'sip_plans',
  'sip_amount_history',
  'investment_valuations',
  'settings',
  'sms_drafts',
]);

const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const knownCloudDocIds = new Set<string>();

export type CloudSyncState = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface CloudSyncStatus {
  state: CloudSyncState;
  lastSyncedAt: string | null;
  errorMessage?: string;
}

function getDexieTable(tableName: string): EntityTable<BaseEntity, 'id'> | null {
  const map: Record<string, EntityTable<BaseEntity, 'id'>> = {
    accounts: db.accounts as unknown as EntityTable<BaseEntity, 'id'>,
    categories: db.categories as unknown as EntityTable<BaseEntity, 'id'>,
    tags: db.tags as unknown as EntityTable<BaseEntity, 'id'>,
    transaction_tags: db.transaction_tags as unknown as EntityTable<BaseEntity, 'id'>,
    transactions: db.transactions as unknown as EntityTable<BaseEntity, 'id'>,
    merchant_rules: db.merchant_rules as unknown as EntityTable<BaseEntity, 'id'>,
    recurring_rules: db.recurring_rules as unknown as EntityTable<BaseEntity, 'id'>,
    scheduled_items: db.scheduled_items as unknown as EntityTable<BaseEntity, 'id'>,
    budgets: db.budgets as unknown as EntityTable<BaseEntity, 'id'>,
    goals: db.goals as unknown as EntityTable<BaseEntity, 'id'>,
    emi_plans: db.emi_plans as unknown as EntityTable<BaseEntity, 'id'>,
    emi_installments: db.emi_installments as unknown as EntityTable<BaseEntity, 'id'>,
    sip_plans: db.sip_plans as unknown as EntityTable<BaseEntity, 'id'>,
    sip_amount_history: db.sip_amount_history as unknown as EntityTable<BaseEntity, 'id'>,
    investment_valuations: db.investment_valuations as unknown as EntityTable<BaseEntity, 'id'>,
    settings: db.settings as unknown as EntityTable<BaseEntity, 'id'>,
    sms_drafts: db.sms_drafts as unknown as EntityTable<BaseEntity, 'id'>,
  };
  return map[tableName] ?? null;
}

function stripUndefinedDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item));
  }
  if (value !== null && typeof value === 'object') {
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        cleaned[k] = stripUndefinedDeep(v);
      }
    }
    return cleaned;
  }
  return value;
}

export async function ensureOwnerProfile(user: User): Promise<void> {
  const userPath = `users/${user.uid}`;
  const ref = doc(firestoreDb, 'users', user.uid);
  const safeDisplayName = (user.displayName?.trim() || 'Ledger Owner').slice(0, 120);
  const safeEmail = (user.email?.trim().toLowerCase() || OWNER_EMAIL).slice(0, 254);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: user.uid,
        email: safeEmail,
        displayName: safeDisplayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (snap.data()?.displayName !== safeDisplayName) {
      await updateDoc(ref, {
        displayName: safeDisplayName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function pushOutboxToCloud(uid: string): Promise<number> {
  if (!navigator.onLine) return 0;
  const entries = await db.outbox.orderBy('seq').toArray();
  if (entries.length === 0) return 0;

  // Deduplicate by table + row_id, keeping the latest mutation and tracking all seqs to clear
  const latestByKey = new Map<
    string,
    {
      table: string;
      rowId: string;
      payload: Record<string, unknown>;
      clientUpdatedAt: string;
      deleted: boolean;
      seqs: number[];
    }
  >();

  for (const entry of entries) {
    if (!ALLOWED_TABLES.has(entry.table) || !ID_PATTERN.test(entry.row_id)) {
      if (entry.seq !== undefined) await db.outbox.delete(entry.seq);
      continue;
    }
    const key = `${entry.table}__${entry.row_id}`;
    if (key.length > 128 || entry.row_id.length > 100) {
      if (entry.seq !== undefined) await db.outbox.delete(entry.seq);
      continue;
    }
    const cleaned = stripUndefinedDeep(entry.payload) as Record<string, unknown>;
    const existing = latestByKey.get(key);
    const seqs = existing ? [...existing.seqs] : [];
    if (entry.seq !== undefined) seqs.push(entry.seq);

    latestByKey.set(key, {
      table: entry.table,
      rowId: entry.row_id,
      payload: cleaned,
      clientUpdatedAt: String(entry.client_updated_at || new Date().toISOString()).slice(0, 40),
      deleted: entry.op === 'delete' || Boolean(cleaned.deleted_at),
      seqs,
    });
  }

  let pushed = 0;

  for (const [docId, item] of latestByKey.entries()) {
    const docPath = `users/${uid}/ledger_records/${docId}`;
    const ref = doc(firestoreDb, 'users', uid, 'ledger_records', docId);

    // Enforce blueprint payload key cap (<= 30)
    const payloadEntries = Object.entries(item.payload).slice(0, 30);
    const boundedPayload = Object.fromEntries(payloadEntries);

    try {
      if (knownCloudDocIds.has(docId)) {
        try {
          await updateDoc(ref, {
            clientUpdatedAt: item.clientUpdatedAt,
            deleted: item.deleted,
            payload: boundedPayload,
            updatedAt: serverTimestamp(),
          });
        } catch (updateErr) {
          const msg = updateErr instanceof Error ? updateErr.message : '';
          if (msg.includes('No document to update') || msg.includes('not-found')) {
            await setDoc(ref, {
              ownerId: uid,
              table: item.table,
              rowId: item.rowId,
              clientUpdatedAt: item.clientUpdatedAt,
              deleted: item.deleted,
              payload: boundedPayload,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else {
            throw updateErr;
          }
        }
      } else {
        const existingSnap = await getDoc(ref);
        if (existingSnap.exists()) {
          await updateDoc(ref, {
            clientUpdatedAt: item.clientUpdatedAt,
            deleted: item.deleted,
            payload: boundedPayload,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            ownerId: uid,
            table: item.table,
            rowId: item.rowId,
            clientUpdatedAt: item.clientUpdatedAt,
            deleted: item.deleted,
            payload: boundedPayload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        knownCloudDocIds.add(docId);
      }

      if (item.seqs.length > 0) {
        await db.outbox.bulkDelete(item.seqs);
      }
      pushed += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, docPath);
    }
  }

  return pushed;
}

export async function startCloudSync(
  user: User,
  onStatus: (status: CloudSyncStatus) => void
): Promise<Unsubscribe> {
  if (!navigator.onLine) {
    onStatus({ state: 'offline', lastSyncedAt: null });
    return () => {};
  }

  onStatus({ state: 'syncing', lastSyncedAt: null });
  await ensureOwnerProfile(user);

  const collectionPath = `users/${user.uid}/ledger_records`;
  const q = query(
    collection(firestoreDb, 'users', user.uid, 'ledger_records'),
    where('ownerId', '==', user.uid),
    limit(500)
  );

  let initialPushDone = false;

  const unsubscribe = onSnapshot(
    q,
    async (snapshot) => {
      try {
        for (const docSnap of snapshot.docs) {
          knownCloudDocIds.add(docSnap.id);
          const remote = docSnap.data() as {
            table?: string;
            rowId?: string;
            clientUpdatedAt?: string;
            payload?: BaseEntity;
          };
          if (!remote.table || !remote.rowId || !remote.payload || !ALLOWED_TABLES.has(remote.table)) {
            continue;
          }
          const table = getDexieTable(remote.table);
          if (!table) continue;

          const local = await table.get(remote.rowId);
          const remoteTs = remote.clientUpdatedAt ?? remote.payload.client_updated_at ?? '';
          const localTs = local?.client_updated_at ?? '';

          // Last-write-wins merge: only overwrite local if remote is strictly newer
          if (!local || remoteTs > localTs) {
            await table.put(remote.payload as Parameters<typeof table.put>[0]);
          }
        }

        if (!initialPushDone) {
          initialPushDone = true;
          await pushOutboxToCloud(user.uid);
        }

        onStatus({ state: 'synced', lastSyncedAt: new Date().toISOString() });
      } catch (err) {
        onStatus({
          state: 'error',
          lastSyncedAt: null,
          errorMessage: err instanceof Error ? err.message : 'Sync failed',
        });
      }
    },
    (error) => {
      onStatus({
        state: 'error',
        lastSyncedAt: null,
        errorMessage: error.message,
      });
      handleFirestoreError(error, OperationType.LIST, collectionPath);
    }
  );

  return unsubscribe;
}
