import Dexie, { type EntityTable } from 'dexie';
import type {
  Account,
  AppSettings,
  Budget,
  Category,
  EmiInstallment,
  EmiPlan,
  Goal,
  InvestmentValuation,
  MerchantRule,
  OutboxEntry,
  ReceiptBlob,
  RecurringRule,
  ScheduledItem,
  SipAmountHistory,
  SipPlan,
  SmsDraft,
  SyncMeta,
  Tag,
  Transaction,
  TransactionTag,
} from '../domain/types';

export class ExpenseTrackerDB extends Dexie {
  accounts!: EntityTable<Account, 'id'>;
  categories!: EntityTable<Category, 'id'>;
  tags!: EntityTable<Tag, 'id'>;
  transaction_tags!: EntityTable<TransactionTag, 'id'>;
  transactions!: EntityTable<Transaction, 'id'>;
  merchant_rules!: EntityTable<MerchantRule, 'id'>;
  recurring_rules!: EntityTable<RecurringRule, 'id'>;
  scheduled_items!: EntityTable<ScheduledItem, 'id'>;
  budgets!: EntityTable<Budget, 'id'>;
  goals!: EntityTable<Goal, 'id'>;
  emi_plans!: EntityTable<EmiPlan, 'id'>;
  emi_installments!: EntityTable<EmiInstallment, 'id'>;
  sip_plans!: EntityTable<SipPlan, 'id'>;
  sip_amount_history!: EntityTable<SipAmountHistory, 'id'>;
  investment_valuations!: EntityTable<InvestmentValuation, 'id'>;
  settings!: EntityTable<AppSettings, 'id'>;
  sms_drafts!: EntityTable<SmsDraft, 'id'>;
  outbox!: EntityTable<OutboxEntry, 'seq'>;
  sync_meta!: EntityTable<SyncMeta, 'table'>;
  receipt_blobs!: EntityTable<ReceiptBlob, 'transaction_id'>;

  constructor() {
    super('ExpenseTrackerIndiaDB');
    this.version(1).stores({
      accounts: 'id, type, updated_at, client_updated_at, deleted_at, sort_order',
      categories: 'id, kind, parent_id, updated_at, deleted_at, sort_order',
      tags: 'id, name, updated_at, deleted_at',
      transaction_tags: 'id, transaction_id, tag_id, deleted_at',
      transactions: 'id, occurred_on, account_id, to_account_id, category_id, type, status, external_ref, updated_at, deleted_at',
      merchant_rules: 'id, pattern, updated_at, deleted_at',
      recurring_rules: 'id, active, updated_at, deleted_at',
      scheduled_items: 'id, kind, ref_id, due_on, status, deleted_at',
      budgets: 'id, category_id, month, deleted_at',
      goals: 'id, linked_account_id, deleted_at',
      emi_plans: 'id, kind, provider_account_id, status, deleted_at',
      emi_installments: 'id, plan_id, due_on, status, deleted_at',
      sip_plans: 'id, investment_account_id, status, deleted_at',
      sip_amount_history: 'id, sip_plan_id, effective_from, deleted_at',
      investment_valuations: 'id, account_id, as_of, deleted_at',
      settings: 'id, updated_at, deleted_at',
      sms_drafts: 'id, status, ref_no, sms_received_at, deleted_at',
      outbox: '++seq, table, row_id, client_updated_at',
      sync_meta: 'table',
      receipt_blobs: 'transaction_id, uploaded',
    });
  }
}

export const db = new ExpenseTrackerDB();
