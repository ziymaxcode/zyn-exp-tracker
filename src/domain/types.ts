export type AccountType =
  | 'cash'
  | 'bank'
  | 'wallet'
  | 'savings'
  | 'credit_card'
  | 'pay_later'
  | 'investment';

export type TransactionType = 'expense' | 'income' | 'transfer' | 'refund';
export type TransactionStatus = 'posted' | 'draft';
export type TransactionSource = 'manual' | 'sms' | 'import' | 'recurring' | 'emi' | 'sip' | 'quickadd';
export type PaymentMethod = 'upi' | 'card' | 'cash' | 'netbanking' | 'other';
export type Frequency = 'daily' | 'weekly' | 'monthly' | 'yearly';
export type SafeToSpendHorizon = 'month_end' | 'next_income' | '7_days';
export type CardDueBasis = 'full' | 'billed';

export interface BaseEntity {
  id: string;
  created_at: string;
  updated_at: string;
  client_updated_at: string;
  deleted_at: string | null;
}

export interface Account extends BaseEntity {
  name: string;
  type: AccountType;
  opening_balance_paise: number;
  include_in_spendable: boolean;
  hidden_balance: boolean;
  archived: boolean;
  color?: string;
  icon?: string;
  sort_order: number;
  // credit_card only
  credit_limit_paise?: number;
  statement_day?: number;
  due_day?: number;
  last4?: string;
  network?: string;
  min_due_pct?: number;
  annual_fee_paise?: number;
  fee_waiver_spend_paise?: number;
  // pay_later only
  provider?: string;
}

export interface Category extends BaseEntity {
  name: string;
  kind: 'expense' | 'income';
  parent_id: string | null;
  icon?: string;
  color?: string;
  sort_order: number;
  is_system: boolean;
}

export interface Tag extends BaseEntity {
  name: string;
}

export interface TransactionTag extends BaseEntity {
  transaction_id: string;
  tag_id: string;
}

export interface Transaction extends BaseEntity {
  type: TransactionType;
  amount_paise: number;
  account_id: string;
  to_account_id: string | null;
  category_id: string | null;
  merchant: string | null;
  note: string | null;
  payment_method: PaymentMethod | null;
  occurred_on: string; // YYYY-MM-DD (local IST day)
  status: TransactionStatus;
  source: TransactionSource;
  refund_of: string | null;
  scheduled_item_id: string | null;
  emi_installment_id: string | null;
  sip_plan_id: string | null;
  external_ref: string | null;
  receipt_path: string | null;
}

export interface MerchantRule extends BaseEntity {
  pattern: string;
  category_id: string | null;
  account_id: string | null;
  hits: number;
}

export interface RecurringRule extends BaseEntity {
  title: string;
  type: 'expense' | 'income' | 'transfer';
  amount_paise: number;
  account_id: string;
  to_account_id: string | null;
  category_id: string | null;
  frequency: Frequency;
  interval: number;
  day_of_month: number | null;
  weekday: number | null;
  start_on: string;
  end_on: string | null;
  auto_post: boolean;
  active: boolean;
}

export interface ScheduledItem extends BaseEntity {
  kind: 'recurring' | 'sip';
  ref_id: string;
  due_on: string;
  amount_paise: number;
  status: 'pending' | 'done' | 'skipped';
  transaction_id: string | null;
}

export interface Budget extends BaseEntity {
  category_id: string | null;
  month: string; // YYYY-MM-01
  amount_paise: number;
  rollover: boolean;
}

export interface Goal extends BaseEntity {
  name: string;
  target_paise: number;
  target_date: string | null;
  linked_account_id: string | null;
  allocated_paise: number;
  icon?: string;
  achieved: boolean;
}

export interface EmiPlan extends BaseEntity {
  kind: 'pay_later' | 'card_emi';
  provider_account_id: string;
  item_name: string;
  category_id: string | null;
  item_price_paise: number;
  down_payment_paise: number;
  financed_paise: number;
  fee_paise: number;
  installments_count: number;
  first_due_on: string;
  pay_from_account_id: string | null;
  purchase_on: string;
  purchase_transaction_id: string | null;
  status: 'active' | 'completed' | 'cancelled';
  notes: string | null;
}

export interface EmiInstallment extends BaseEntity {
  plan_id: string;
  seq: number;
  due_on: string;
  amount_paise: number;
  status: 'pending' | 'paid' | 'skipped';
  paid_on: string | null;
  paid_transaction_id: string | null;
  late_fee_paise: number;
}

export interface SipPlan extends BaseEntity {
  name: string;
  platform: string | null;
  from_account_id: string;
  investment_account_id: string;
  amount_paise: number;
  debit_day: number;
  start_on: string;
  end_on: string | null;
  status: 'active' | 'paused' | 'stopped';
  auto_post?: boolean;
}

export interface SipAmountHistory extends BaseEntity {
  sip_plan_id: string;
  effective_from: string;
  amount_paise: number;
}

export interface InvestmentValuation extends BaseEntity {
  account_id: string;
  as_of: string;
  value_paise: number;
}

export interface ReminderSettings {
  card_days_before: number[];
  emi_days_before: number[];
  sip_days_before: number[];
  budget_alerts: number[];
}

export interface AppSettings extends BaseEntity {
  currency: 'INR';
  month_start_day: number;
  fy_start_month: number;
  safe_to_spend_horizon: SafeToSpendHorizon;
  card_due_basis: CardDueBasis;
  reminders: ReminderSettings;
  default_account_id: string | null;
  hide_all_balances?: boolean;
  pin_enabled?: boolean;
  auto_lock_seconds?: number;
}

export interface SmsDraft extends BaseEntity {
  parsed_amount_paise: number;
  direction: 'debit' | 'credit';
  account_last4: string | null;
  merchant: string | null;
  ref_no: string | null;
  balance_paise: number | null;
  sms_received_at: string;
  template_id: string;
  suggested_category_id: string | null;
  suggested_account_id: string | null;
  duplicate_of: string | null;
  is_card_bill_payment?: boolean;
  status: 'pending' | 'accepted' | 'rejected';
}

export interface OutboxEntry {
  seq?: number;
  table: string;
  row_id: string;
  op: 'upsert' | 'delete';
  payload: unknown;
  client_updated_at: string;
}

export interface SyncMeta {
  table: string;
  last_pulled_at: string | null;
  last_pushed_at: string | null;
}

export interface ReceiptBlob {
  transaction_id: string;
  data_url: string;
  uploaded: boolean;
}
