import type { EntityTable } from 'dexie';
import { addDaysYMD, todayIST } from '../domain/dates';
import { generateEmiSchedule } from '../domain/emi';
import { deduplicateScheduledCandidates, generateRecurringOccurrences } from '../domain/recurring';
import { generateSipOccurrences } from '../domain/sip';
import { findDuplicateTransaction, parseIndianBankSms, suggestMappingFromSms } from '../domain/smsParser';
import type {
  Account,
  AppSettings,
  BaseEntity,
  Budget,
  Category,
  EmiInstallment,
  EmiPlan,
  Goal,
  InvestmentValuation,
  MerchantRule,
  PaymentMethod,
  RecurringRule,
  ScheduledItem,
  SipAmountHistory,
  SipPlan,
  SmsDraft,
  Transaction,
  TransactionSource,
  TransactionType,
} from '../domain/types';
import { db } from './db';

function nowIso(): string {
  return new Date().toISOString();
}

function newId(): string {
  return crypto.randomUUID();
}

async function upsertWithOutbox<T extends BaseEntity>(
  tableName: string,
  table: EntityTable<T, 'id'>,
  row: T
): Promise<T> {
  const ts = nowIso();
  const stamped: T = { ...row, updated_at: ts, client_updated_at: ts };
  await db.transaction('rw', [table, db.outbox], async () => {
    await table.put(stamped as Parameters<typeof table.put>[0]);
    await db.outbox.add({
      table: tableName,
      row_id: stamped.id,
      op: stamped.deleted_at ? 'delete' : 'upsert',
      payload: stamped,
      client_updated_at: ts,
    });
  });
  return stamped;
}

export async function saveAccount(
  input: Partial<Account> & Pick<Account, 'name' | 'type'>
): Promise<Account> {
  const ts = nowIso();
  const existing = input.id ? await db.accounts.get(input.id) : undefined;
  const includeSpendable =
    input.include_in_spendable ??
    (['cash', 'bank', 'wallet'].includes(input.type));

  const row: Account = {
    id: existing?.id ?? input.id ?? newId(),
    created_at: existing?.created_at ?? ts,
    updated_at: ts,
    client_updated_at: ts,
    deleted_at: null,
    name: input.name.trim(),
    type: input.type,
    opening_balance_paise: input.opening_balance_paise ?? existing?.opening_balance_paise ?? 0,
    include_in_spendable: includeSpendable,
    hidden_balance: input.hidden_balance ?? existing?.hidden_balance ?? false,
    archived: input.archived ?? existing?.archived ?? false,
    color: input.color ?? existing?.color ?? '#0f172a',
    icon: input.icon ?? existing?.icon,
    sort_order: input.sort_order ?? existing?.sort_order ?? 50,
    credit_limit_paise: input.credit_limit_paise ?? existing?.credit_limit_paise,
    statement_day: input.statement_day ?? existing?.statement_day,
    due_day: input.due_day ?? existing?.due_day,
    last4: input.last4 ?? existing?.last4,
    network: input.network ?? existing?.network,
    min_due_pct: input.min_due_pct ?? existing?.min_due_pct ?? 5,
    annual_fee_paise: input.annual_fee_paise ?? existing?.annual_fee_paise,
    fee_waiver_spend_paise: input.fee_waiver_spend_paise ?? existing?.fee_waiver_spend_paise,
    provider: input.provider ?? existing?.provider,
  };

  return upsertWithOutbox('accounts', db.accounts, row);
}

export async function toggleAccountHidden(accountId: string): Promise<void> {
  const acc = await db.accounts.get(accountId);
  if (!acc) return;
  await upsertWithOutbox('accounts', db.accounts, {
    ...acc,
    hidden_balance: !acc.hidden_balance,
  });
}

export async function saveTransaction(input: {
  id?: string;
  type: TransactionType;
  amount_paise: number;
  account_id: string;
  to_account_id?: string | null;
  category_id?: string | null;
  merchant?: string | null;
  note?: string | null;
  payment_method?: PaymentMethod | null;
  occurred_on: string;
  status?: 'posted' | 'draft';
  source?: TransactionSource;
  refund_of?: string | null;
  scheduled_item_id?: string | null;
  emi_installment_id?: string | null;
  sip_plan_id?: string | null;
  external_ref?: string | null;
  receiptDataUrl?: string | null;
}): Promise<Transaction> {
  const ts = nowIso();
  const existing = input.id ? await db.transactions.get(input.id) : undefined;
  const txId = existing?.id ?? input.id ?? newId();

  const row: Transaction = {
    id: txId,
    created_at: existing?.created_at ?? ts,
    updated_at: ts,
    client_updated_at: ts,
    deleted_at: null,
    type: input.type,
    amount_paise: Math.max(1, Math.round(input.amount_paise)),
    account_id: input.account_id,
    to_account_id: input.type === 'transfer' ? (input.to_account_id ?? null) : null,
    category_id: input.type === 'transfer' ? null : (input.category_id ?? null),
    merchant: input.merchant?.trim() || null,
    note: input.note?.trim() || null,
    payment_method: input.payment_method ?? existing?.payment_method ?? 'upi',
    occurred_on: input.occurred_on,
    status: input.status ?? existing?.status ?? 'posted',
    source: input.source ?? existing?.source ?? 'manual',
    refund_of: input.refund_of ?? existing?.refund_of ?? null,
    scheduled_item_id: input.scheduled_item_id ?? existing?.scheduled_item_id ?? null,
    emi_installment_id: input.emi_installment_id ?? existing?.emi_installment_id ?? null,
    sip_plan_id: input.sip_plan_id ?? existing?.sip_plan_id ?? null,
    external_ref: input.external_ref ?? existing?.external_ref ?? null,
    receipt_path: input.receiptDataUrl ? `local/${txId}.jpg` : (existing?.receipt_path ?? null),
  };

  await db.transaction(
    'rw',
    [db.transactions, db.outbox, db.receipt_blobs, db.merchant_rules],
    async () => {
      await db.transactions.put(row);
      await db.outbox.add({
        table: 'transactions',
        row_id: row.id,
        op: 'upsert',
        payload: row,
        client_updated_at: ts,
      });

      if (input.receiptDataUrl) {
        await db.receipt_blobs.put({
          transaction_id: row.id,
          data_url: input.receiptDataUrl,
          uploaded: false,
        });
      }

      // Learn merchant rule automatically on categorized manual entries
      if (row.merchant && row.category_id && row.type === 'expense') {
        const key = row.merchant.toLowerCase().trim();
        if (key.length >= 3) {
          const allRules = await db.merchant_rules.toArray();
          const matched = allRules.find(
            (r) => r.deleted_at === null && r.pattern.toLowerCase() === key
          );
          if (matched) {
            const updatedRule: MerchantRule = {
              ...matched,
              category_id: row.category_id,
              account_id: row.account_id,
              hits: matched.hits + 1,
              updated_at: ts,
              client_updated_at: ts,
            };
            await db.merchant_rules.put(updatedRule);
          } else {
            const newRule: MerchantRule = {
              id: newId(),
              created_at: ts,
              updated_at: ts,
              client_updated_at: ts,
              deleted_at: null,
              pattern: key,
              category_id: row.category_id,
              account_id: row.account_id,
              hits: 1,
            };
            await db.merchant_rules.put(newRule);
          }
        }
      }
    }
  );

  return row;
}

export async function softDeleteTransaction(txId: string): Promise<Transaction | null> {
  const existing = await db.transactions.get(txId);
  if (!existing) return null;
  const ts = nowIso();
  const deleted: Transaction = {
    ...existing,
    deleted_at: ts,
    updated_at: ts,
    client_updated_at: ts,
  };
  await upsertWithOutbox('transactions', db.transactions, deleted);
  return deleted;
}

export async function restoreTransaction(txId: string): Promise<void> {
  const existing = await db.transactions.get(txId);
  if (!existing) return;
  const ts = nowIso();
  await upsertWithOutbox('transactions', db.transactions, {
    ...existing,
    deleted_at: null,
    updated_at: ts,
    client_updated_at: ts,
  });
}

/**
 * Create a Pay-Later or Card EMI plan in one atomic Dexie transaction:
 * - Auto-creates pay_later account if providerName doesn't exist yet
 * - Records down payment expense (from payFromAccount) + financed expense (on providerAccount) + fee expense in "EMI Interest & Fees"
 * - Generates exact rounded installments
 */
export async function createEmiPlan(input: {
  kind: 'pay_later' | 'card_emi';
  providerAccountId?: string;
  providerName?: string;
  itemName: string;
  categoryId: string | null;
  itemPricePaise: number;
  downPaymentPaise: number;
  feePaise: number;
  installmentsCount: number;
  firstDueOn: string;
  payFromAccountId: string | null;
  purchaseOn: string;
  notes?: string;
}): Promise<EmiPlan> {
  const ts = nowIso();
  const financedPaise = Math.max(0, input.itemPricePaise - input.downPaymentPaise);
  const schedule = generateEmiSchedule(
    financedPaise,
    input.feePaise,
    input.installmentsCount,
    input.firstDueOn
  );

  let createdPlan!: EmiPlan;

  await db.transaction(
    'rw',
    [db.accounts, db.emi_plans, db.emi_installments, db.transactions, db.outbox],
    async () => {
      let providerId = input.providerAccountId;
      if (!providerId && input.kind === 'pay_later' && input.providerName?.trim()) {
        const cleanProvider = input.providerName.trim();
        const existingAccounts = await db.accounts.toArray();
        const found = existingAccounts.find(
          (a) =>
            a.deleted_at === null &&
            a.type === 'pay_later' &&
            a.name.toLowerCase() === cleanProvider.toLowerCase()
        );
        if (found) {
          providerId = found.id;
        } else {
          const newProv: Account = {
            id: newId(),
            created_at: ts,
            updated_at: ts,
            client_updated_at: ts,
            deleted_at: null,
            name: cleanProvider,
            type: 'pay_later',
            provider: cleanProvider,
            opening_balance_paise: 0,
            include_in_spendable: false,
            hidden_balance: false,
            archived: false,
            color: '#d97706',
            sort_order: 40,
          };
          await db.accounts.put(newProv);
          await db.outbox.add({
            table: 'accounts',
            row_id: newProv.id,
            op: 'upsert',
            payload: newProv,
            client_updated_at: ts,
          });
          providerId = newProv.id;
        }
      }

      if (!providerId) {
        throw new Error('Provider account is required');
      }

      const planId = newId();
      const purchaseTxId = newId();

      // 1. Down payment expense from pay_from_account
      if (input.downPaymentPaise > 0 && input.payFromAccountId) {
        const downTx: Transaction = {
          id: newId(),
          created_at: ts,
          updated_at: ts,
          client_updated_at: ts,
          deleted_at: null,
          type: 'expense',
          amount_paise: input.downPaymentPaise,
          account_id: input.payFromAccountId,
          to_account_id: null,
          category_id: input.categoryId,
          merchant: `${input.itemName} (Down payment)`,
          note: input.notes ?? null,
          payment_method: 'upi',
          occurred_on: input.purchaseOn,
          status: 'posted',
          source: 'emi',
          refund_of: null,
          scheduled_item_id: null,
          emi_installment_id: null,
          sip_plan_id: null,
          external_ref: null,
          receipt_path: null,
        };
        await db.transactions.put(downTx);
        await db.outbox.add({
          table: 'transactions',
          row_id: downTx.id,
          op: 'upsert',
          payload: downTx,
          client_updated_at: ts,
        });
      }

      // 2. Financed expense on provider account
      if (financedPaise > 0) {
        const finTx: Transaction = {
          id: purchaseTxId,
          created_at: ts,
          updated_at: ts,
          client_updated_at: ts,
          deleted_at: null,
          type: 'expense',
          amount_paise: financedPaise,
          account_id: providerId,
          to_account_id: null,
          category_id: input.categoryId,
          merchant: input.itemName,
          note: `${input.installmentsCount}-month EMI`,
          payment_method: input.kind === 'card_emi' ? 'card' : 'other',
          occurred_on: input.purchaseOn,
          status: 'posted',
          source: 'emi',
          refund_of: null,
          scheduled_item_id: null,
          emi_installment_id: null,
          sip_plan_id: null,
          external_ref: null,
          receipt_path: null,
        };
        await db.transactions.put(finTx);
        await db.outbox.add({
          table: 'transactions',
          row_id: finTx.id,
          op: 'upsert',
          payload: finTx,
          client_updated_at: ts,
        });
      }

      // 3. Fee / interest expense in "EMI Interest & Fees" on provider account
      if (input.feePaise > 0) {
        const feeTx: Transaction = {
          id: newId(),
          created_at: ts,
          updated_at: ts,
          client_updated_at: ts,
          deleted_at: null,
          type: 'expense',
          amount_paise: input.feePaise,
          account_id: providerId,
          to_account_id: null,
          category_id: 'cat-emi-fees',
          merchant: `${input.itemName} (EMI Fee/Interest)`,
          note: 'Processing / convenience / interest charge',
          payment_method: input.kind === 'card_emi' ? 'card' : 'other',
          occurred_on: input.purchaseOn,
          status: 'posted',
          source: 'emi',
          refund_of: null,
          scheduled_item_id: null,
          emi_installment_id: null,
          sip_plan_id: null,
          external_ref: null,
          receipt_path: null,
        };
        await db.transactions.put(feeTx);
        await db.outbox.add({
          table: 'transactions',
          row_id: feeTx.id,
          op: 'upsert',
          payload: feeTx,
          client_updated_at: ts,
        });
      }

      createdPlan = {
        id: planId,
        created_at: ts,
        updated_at: ts,
        client_updated_at: ts,
        deleted_at: null,
        kind: input.kind,
        provider_account_id: providerId,
        item_name: input.itemName.trim(),
        category_id: input.categoryId,
        item_price_paise: input.itemPricePaise,
        down_payment_paise: input.downPaymentPaise,
        financed_paise: financedPaise,
        fee_paise: input.feePaise,
        installments_count: input.installmentsCount,
        first_due_on: input.firstDueOn,
        pay_from_account_id: input.payFromAccountId,
        purchase_on: input.purchaseOn,
        purchase_transaction_id: financedPaise > 0 ? purchaseTxId : null,
        status: 'active',
        notes: input.notes?.trim() || null,
      };
      await db.emi_plans.put(createdPlan);
      await db.outbox.add({
        table: 'emi_plans',
        row_id: createdPlan.id,
        op: 'upsert',
        payload: createdPlan,
        client_updated_at: ts,
      });

      const installments: EmiInstallment[] = schedule.map((s) => ({
        id: newId(),
        created_at: ts,
        updated_at: ts,
        client_updated_at: ts,
        deleted_at: null,
        plan_id: planId,
        seq: s.seq,
        due_on: s.due_on,
        amount_paise: s.amount_paise,
        status: 'pending',
        paid_on: null,
        paid_transaction_id: null,
        late_fee_paise: 0,
      }));
      await db.emi_installments.bulkPut(installments);
      for (const inst of installments) {
        await db.outbox.add({
          table: 'emi_installments',
          row_id: inst.id,
          op: 'upsert',
          payload: inst,
          client_updated_at: ts,
        });
      }
    }
  );

  return createdPlan;
}

export async function markEmiInstallmentPaid(
  installmentId: string,
  payFromAccountId?: string,
  paidOn: string = todayIST()
): Promise<void> {
  const ts = nowIso();
  await db.transaction(
    'rw',
    [db.emi_installments, db.emi_plans, db.transactions, db.outbox],
    async () => {
      const inst = await db.emi_installments.get(installmentId);
      if (!inst || inst.status === 'paid') return;
      const plan = await db.emi_plans.get(inst.plan_id);
      if (!plan) return;

      let paidTxId: string | null = null;
      // For pay_later: create transfer from bank -> provider (no new expense!).
      // For card_emi: no money movement (already settled through card bill transfer).
      if (plan.kind === 'pay_later') {
        const sourceAcc = payFromAccountId ?? plan.pay_from_account_id;
        if (sourceAcc) {
          const tx: Transaction = {
            id: newId(),
            created_at: ts,
            updated_at: ts,
            client_updated_at: ts,
            deleted_at: null,
            type: 'transfer',
            amount_paise: inst.amount_paise,
            account_id: sourceAcc,
            to_account_id: plan.provider_account_id,
            category_id: null,
            merchant: `${plan.item_name} EMI #${inst.seq}/${plan.installments_count}`,
            note: 'Pay-later installment payment',
            payment_method: 'upi',
            occurred_on: paidOn,
            status: 'posted',
            source: 'emi',
            refund_of: null,
            scheduled_item_id: null,
            emi_installment_id: inst.id,
            sip_plan_id: null,
            external_ref: null,
            receipt_path: null,
          };
          await db.transactions.put(tx);
          await db.outbox.add({
            table: 'transactions',
            row_id: tx.id,
            op: 'upsert',
            payload: tx,
            client_updated_at: ts,
          });
          paidTxId = tx.id;
        }
      }

      const updatedInst: EmiInstallment = {
        ...inst,
        status: 'paid',
        paid_on: paidOn,
        paid_transaction_id: paidTxId,
        updated_at: ts,
        client_updated_at: ts,
      };
      await db.emi_installments.put(updatedInst);
      await db.outbox.add({
        table: 'emi_installments',
        row_id: updatedInst.id,
        op: 'upsert',
        payload: updatedInst,
        client_updated_at: ts,
      });

      const siblings = await db.emi_installments.where('plan_id').equals(plan.id).toArray();
      const allSettled = siblings
        .filter((s) => s.deleted_at === null)
        .every((s) => (s.id === inst.id ? true : s.status !== 'pending'));

      if (allSettled && plan.status !== 'completed') {
        const completedPlan: EmiPlan = {
          ...plan,
          status: 'completed',
          updated_at: ts,
          client_updated_at: ts,
        };
        await db.emi_plans.put(completedPlan);
        await db.outbox.add({
          table: 'emi_plans',
          row_id: completedPlan.id,
          op: 'upsert',
          payload: completedPlan,
          client_updated_at: ts,
        });
      }
    }
  );
}

export async function addEmiLateFee(
  installmentId: string,
  lateFeePaise: number,
  payFromAccountId: string
): Promise<void> {
  if (lateFeePaise <= 0) return;
  const ts = nowIso();
  await db.transaction('rw', [db.emi_installments, db.emi_plans, db.transactions, db.outbox], async () => {
    const inst = await db.emi_installments.get(installmentId);
    if (!inst) return;
    const plan = await db.emi_plans.get(inst.plan_id);
    const feeTx: Transaction = {
      id: newId(),
      created_at: ts,
      updated_at: ts,
      client_updated_at: ts,
      deleted_at: null,
      type: 'expense',
      amount_paise: lateFeePaise,
      account_id: payFromAccountId,
      to_account_id: null,
      category_id: 'cat-fees',
      merchant: `${plan?.item_name ?? 'EMI'} Late Fee (#${inst.seq})`,
      note: 'EMI late payment fee',
      payment_method: 'upi',
      occurred_on: todayIST(),
      status: 'posted',
      source: 'emi',
      refund_of: null,
      scheduled_item_id: null,
      emi_installment_id: inst.id,
      sip_plan_id: null,
      external_ref: null,
      receipt_path: null,
    };
    await db.transactions.put(feeTx);
    await db.emi_installments.put({
      ...inst,
      late_fee_paise: (inst.late_fee_paise || 0) + lateFeePaise,
      updated_at: ts,
      client_updated_at: ts,
    });
  });
}

export async function rescheduleEmiInstallment(installmentId: string, newDueOn: string): Promise<void> {
  const inst = await db.emi_installments.get(installmentId);
  if (!inst) return;
  await upsertWithOutbox('emi_installments', db.emi_installments, {
    ...inst,
    due_on: newDueOn,
  });
}

export async function saveSipPlan(input: {
  id?: string;
  name: string;
  platform: string;
  fromAccountId: string;
  investmentAccountId?: string;
  amountPaise: number;
  debitDay: number;
  startOn: string;
  endOn?: string | null;
  status?: 'active' | 'paused' | 'stopped';
}): Promise<SipPlan> {
  const ts = nowIso();
  let invAccId = input.investmentAccountId;
  if (!invAccId) {
    const accounts = await db.accounts.toArray();
    const existingInv = accounts.find(
      (a) => a.deleted_at === null && a.type === 'investment'
    );
    if (existingInv) {
      invAccId = existingInv.id;
    } else {
      const createdInv = await saveAccount({
        name: input.platform ? `${input.platform} Investments` : 'Mutual Funds',
        type: 'investment',
        include_in_spendable: false,
      });
      invAccId = createdInv.id;
    }
  }

  const existing = input.id ? await db.sip_plans.get(input.id) : undefined;
  const plan: SipPlan = {
    id: existing?.id ?? input.id ?? newId(),
    created_at: existing?.created_at ?? ts,
    updated_at: ts,
    client_updated_at: ts,
    deleted_at: null,
    name: input.name.trim(),
    platform: input.platform.trim() || null,
    from_account_id: input.fromAccountId,
    investment_account_id: invAccId,
    amount_paise: input.amountPaise,
    debit_day: Math.min(31, Math.max(1, input.debitDay)),
    start_on: input.startOn,
    end_on: input.endOn ?? null,
    status: input.status ?? existing?.status ?? 'active',
  };

  await upsertWithOutbox('sip_plans', db.sip_plans, plan);
  await materializeUpcomingSchedule();
  return plan;
}

export async function stepUpSipPlan(sipPlanId: string, newAmountPaise: number, effectiveFrom: string): Promise<void> {
  const ts = nowIso();
  const plan = await db.sip_plans.get(sipPlanId);
  if (!plan) return;
  const historyRow: SipAmountHistory = {
    id: newId(),
    created_at: ts,
    updated_at: ts,
    client_updated_at: ts,
    deleted_at: null,
    sip_plan_id: sipPlanId,
    effective_from: effectiveFrom,
    amount_paise: newAmountPaise,
  };
  await upsertWithOutbox('sip_amount_history', db.sip_amount_history, historyRow);
  await upsertWithOutbox('sip_plans', db.sip_plans, { ...plan, amount_paise: newAmountPaise });
  await materializeUpcomingSchedule();
}

export async function updateSipStatus(sipPlanId: string, status: 'active' | 'paused' | 'stopped'): Promise<void> {
  const plan = await db.sip_plans.get(sipPlanId);
  if (!plan) return;
  await upsertWithOutbox('sip_plans', db.sip_plans, { ...plan, status });
  await materializeUpcomingSchedule();
}

export async function recordInvestmentValuation(accountId: string, valuePaise: number, asOf: string = todayIST()): Promise<void> {
  const ts = nowIso();
  const row: InvestmentValuation = {
    id: newId(),
    created_at: ts,
    updated_at: ts,
    client_updated_at: ts,
    deleted_at: null,
    account_id: accountId,
    as_of: asOf,
    value_paise: valuePaise,
  };
  await upsertWithOutbox('investment_valuations', db.investment_valuations, row);
}

export async function saveGoal(input: {
  id?: string;
  name: string;
  targetPaise: number;
  targetDate: string | null;
  linkedAccountId: string | null;
  allocatedPaise: number;
}): Promise<Goal> {
  const ts = nowIso();
  const existing = input.id ? await db.goals.get(input.id) : undefined;
  const row: Goal = {
    id: existing?.id ?? input.id ?? newId(),
    created_at: existing?.created_at ?? ts,
    updated_at: ts,
    client_updated_at: ts,
    deleted_at: null,
    name: input.name.trim(),
    target_paise: input.targetPaise,
    target_date: input.targetDate,
    linked_account_id: input.linkedAccountId,
    allocated_paise: input.allocatedPaise,
    achieved: input.allocatedPaise >= input.targetPaise,
  };
  return upsertWithOutbox('goals', db.goals, row);
}

export async function saveBudget(input: {
  categoryId: string | null;
  month: string;
  amountPaise: number;
  rollover?: boolean;
}): Promise<Budget> {
  const ts = nowIso();
  const existingAll = await db.budgets.where('month').equals(input.month).toArray();
  const existing = existingAll.find(
    (b) => b.deleted_at === null && b.category_id === input.categoryId
  );
  const row: Budget = {
    id: existing?.id ?? newId(),
    created_at: existing?.created_at ?? ts,
    updated_at: ts,
    client_updated_at: ts,
    deleted_at: null,
    category_id: input.categoryId,
    month: input.month,
    amount_paise: input.amountPaise,
    rollover: input.rollover ?? existing?.rollover ?? false,
  };
  return upsertWithOutbox('budgets', db.budgets, row);
}

export async function copyBudgetsFromPreviousMonth(prevMonth: string, targetMonth: string): Promise<number> {
  const prev = (await db.budgets.where('month').equals(prevMonth).toArray()).filter(
    (b) => b.deleted_at === null
  );
  let count = 0;
  for (const b of prev) {
    await saveBudget({
      categoryId: b.category_id,
      month: targetMonth,
      amountPaise: b.amount_paise,
      rollover: b.rollover,
    });
    count += 1;
  }
  return count;
}

export async function saveRecurringRule(input: {
  id?: string;
  title: string;
  type: 'expense' | 'income' | 'transfer';
  amountPaise: number;
  accountId: string;
  toAccountId?: string | null;
  categoryId?: string | null;
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  dayOfMonth?: number | null;
  startOn: string;
  autoPost?: boolean;
}): Promise<RecurringRule> {
  const ts = nowIso();
  const existing = input.id ? await db.recurring_rules.get(input.id) : undefined;
  const row: RecurringRule = {
    id: existing?.id ?? input.id ?? newId(),
    created_at: existing?.created_at ?? ts,
    updated_at: ts,
    client_updated_at: ts,
    deleted_at: null,
    title: input.title.trim(),
    type: input.type,
    amount_paise: input.amountPaise,
    account_id: input.accountId,
    to_account_id: input.toAccountId ?? null,
    category_id: input.categoryId ?? null,
    frequency: input.frequency,
    interval: 1,
    day_of_month: input.dayOfMonth ?? null,
    weekday: null,
    start_on: input.startOn,
    end_on: null,
    auto_post: input.autoPost ?? false,
    active: true,
  };
  await upsertWithOutbox('recurring_rules', db.recurring_rules, row);
  await materializeUpcomingSchedule();
  return row;
}

/**
 * Idempotently materializes upcoming recurring + SIP scheduled_items for the next 60 days.
 */
export async function materializeUpcomingSchedule(today: string = todayIST()): Promise<void> {
  const windowEnd = addDaysYMD(today, 60);
  const [rules, sips, history, existingItems] = await Promise.all([
    db.recurring_rules.toArray(),
    db.sip_plans.toArray(),
    db.sip_amount_history.toArray(),
    db.scheduled_items.toArray(),
  ]);

  const candidates: Array<{
    kind: 'recurring' | 'sip';
    ref_id: string;
    due_on: string;
    amount_paise: number;
  }> = [];

  for (const rule of rules) {
    const occs = generateRecurringOccurrences(rule, today, windowEnd);
    for (const o of occs) {
      candidates.push({
        kind: 'recurring',
        ref_id: rule.id,
        due_on: o.dueOn,
        amount_paise: o.amountPaise,
      });
    }
  }

  for (const sip of sips) {
    const occs = generateSipOccurrences(sip, history, today, windowEnd);
    for (const o of occs) {
      candidates.push({
        kind: 'sip',
        ref_id: sip.id,
        due_on: o.dueOn,
        amount_paise: o.amountPaise,
      });
    }
  }

  const toInsert = deduplicateScheduledCandidates(existingItems, candidates);
  if (toInsert.length === 0) return;

  const ts = nowIso();
  const rows: ScheduledItem[] = toInsert.map((c) => ({
    id: newId(),
    created_at: ts,
    updated_at: ts,
    client_updated_at: ts,
    deleted_at: null,
    kind: c.kind,
    ref_id: c.ref_id,
    due_on: c.due_on,
    amount_paise: c.amount_paise,
    status: 'pending',
    transaction_id: null,
  }));

  await db.transaction('rw', [db.scheduled_items, db.outbox], async () => {
    await db.scheduled_items.bulkPut(rows);
    for (const r of rows) {
      await db.outbox.add({
        table: 'scheduled_items',
        row_id: r.id,
        op: 'upsert',
        payload: r,
        client_updated_at: ts,
      });
    }
  });
}

export async function confirmScheduledItem(
  itemId: string,
  overrideAmountPaise?: number
): Promise<void> {
  const ts = nowIso();
  await db.transaction(
    'rw',
    [db.scheduled_items, db.recurring_rules, db.sip_plans, db.transactions, db.outbox],
    async () => {
      const item = await db.scheduled_items.get(itemId);
      if (!item || item.status !== 'pending') return;
      const amount = overrideAmountPaise ?? item.amount_paise;
      const txId = newId();

      if (item.kind === 'sip') {
        const sip = await db.sip_plans.get(item.ref_id);
        if (!sip) return;
        const tx: Transaction = {
          id: txId,
          created_at: ts,
          updated_at: ts,
          client_updated_at: ts,
          deleted_at: null,
          type: 'transfer',
          amount_paise: amount,
          account_id: sip.from_account_id,
          to_account_id: sip.investment_account_id,
          category_id: null,
          merchant: sip.name,
          note: `SIP contribution (${sip.platform ?? 'Investment'})`,
          payment_method: 'netbanking',
          occurred_on: item.due_on <= todayIST() ? item.due_on : todayIST(),
          status: 'posted',
          source: 'sip',
          refund_of: null,
          scheduled_item_id: item.id,
          emi_installment_id: null,
          sip_plan_id: sip.id,
          external_ref: null,
          receipt_path: null,
        };
        await db.transactions.put(tx);
      } else {
        const rule = await db.recurring_rules.get(item.ref_id);
        if (!rule) return;
        const tx: Transaction = {
          id: txId,
          created_at: ts,
          updated_at: ts,
          client_updated_at: ts,
          deleted_at: null,
          type: rule.type,
          amount_paise: amount,
          account_id: rule.account_id,
          to_account_id: rule.to_account_id,
          category_id: rule.category_id,
          merchant: rule.title,
          note: 'Recurring entry',
          payment_method: 'netbanking',
          occurred_on: item.due_on <= todayIST() ? item.due_on : todayIST(),
          status: 'posted',
          source: 'recurring',
          refund_of: null,
          scheduled_item_id: item.id,
          emi_installment_id: null,
          sip_plan_id: null,
          external_ref: null,
          receipt_path: null,
        };
        await db.transactions.put(tx);
      }

      const updated: ScheduledItem = {
        ...item,
        amount_paise: amount,
        status: 'done',
        transaction_id: txId,
        updated_at: ts,
        client_updated_at: ts,
      };
      await db.scheduled_items.put(updated);
      await db.outbox.add({
        table: 'scheduled_items',
        row_id: updated.id,
        op: 'upsert',
        payload: updated,
        client_updated_at: ts,
      });
    }
  );
}

export async function skipScheduledItem(itemId: string): Promise<void> {
  const item = await db.scheduled_items.get(itemId);
  if (!item) return;
  await upsertWithOutbox('scheduled_items', db.scheduled_items, {
    ...item,
    status: 'skipped',
  });
}

export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const all = await db.settings.toArray();
  const current = all[0];
  if (!current) {
    throw new Error('Settings not initialized');
  }
  const updated: AppSettings = {
    ...current,
    ...patch,
  };
  return upsertWithOutbox('settings', db.settings, updated);
}

/**
 * Phase 2 SMS parsing into sms_drafts (NEVER stores raw SMS body).
 */
export async function ingestSmsTextToDraft(rawSms: string): Promise<SmsDraft | null> {
  const parsed = parseIndianBankSms(rawSms);
  if (!parsed) return null;

  const [accounts, rules, transactions] = await Promise.all([
    db.accounts.toArray(),
    db.merchant_rules.toArray(),
    db.transactions.toArray(),
  ]);

  const { suggestedAccountId, suggestedCategoryId } = suggestMappingFromSms(
    parsed,
    accounts,
    rules
  );
  const duplicate = findDuplicateTransaction(
    {
      accountId: suggestedAccountId,
      amountPaise: parsed.parsed_amount_paise,
      occurredOn: todayIST(),
      merchant: parsed.merchant,
      externalRef: parsed.ref_no,
    },
    transactions
  );

  const ts = nowIso();
  const draft: SmsDraft = {
    id: newId(),
    created_at: ts,
    updated_at: ts,
    client_updated_at: ts,
    deleted_at: null,
    parsed_amount_paise: parsed.parsed_amount_paise,
    direction: parsed.direction,
    account_last4: parsed.account_last4,
    merchant: parsed.merchant,
    ref_no: parsed.ref_no,
    balance_paise: parsed.balance_paise,
    sms_received_at: ts,
    template_id: parsed.template_id,
    suggested_category_id: suggestedCategoryId,
    suggested_account_id: suggestedAccountId,
    duplicate_of: duplicate?.id ?? null,
    is_card_bill_payment: parsed.is_card_bill_payment,
    status: 'pending',
  };

  return upsertWithOutbox('sms_drafts', db.sms_drafts, draft);
}

export async function acceptSmsDraft(
  draftId: string,
  overrides: {
    accountId: string;
    toAccountId?: string | null;
    categoryId: string | null;
    merchant: string;
    asTransfer?: boolean;
  }
): Promise<void> {
  const draft = await db.sms_drafts.get(draftId);
  if (!draft || draft.status !== 'pending') return;

  const txType: TransactionType = overrides.asTransfer
    ? 'transfer'
    : draft.direction === 'credit'
    ? 'income'
    : 'expense';

  await saveTransaction({
    type: txType,
    amount_paise: draft.parsed_amount_paise,
    account_id: overrides.accountId,
    to_account_id: overrides.asTransfer ? (overrides.toAccountId ?? null) : null,
    category_id: overrides.asTransfer ? null : overrides.categoryId,
    merchant: overrides.merchant,
    note: draft.ref_no ? `Ref: ${draft.ref_no}` : 'Imported from SMS',
    payment_method: draft.template_id.includes('card') ? 'card' : 'upi',
    occurred_on: draft.sms_received_at.slice(0, 10),
    source: 'sms',
    external_ref: draft.ref_no,
  });

  await upsertWithOutbox('sms_drafts', db.sms_drafts, {
    ...draft,
    status: 'accepted',
  });
}

export async function rejectSmsDraft(draftId: string): Promise<void> {
  const draft = await db.sms_drafts.get(draftId);
  if (!draft) return;
  await upsertWithOutbox('sms_drafts', db.sms_drafts, {
    ...draft,
    status: 'rejected',
  });
}

export async function saveCategory(input: {
  name: string;
  kind: 'expense' | 'income';
  color?: string;
}): Promise<Category> {
  const ts = nowIso();
  const row: Category = {
    id: newId(),
    created_at: ts,
    updated_at: ts,
    client_updated_at: ts,
    deleted_at: null,
    name: input.name.trim(),
    kind: input.kind,
    parent_id: null,
    color: input.color ?? '#0f172a',
    sort_order: 200,
    is_system: false,
  };
  return upsertWithOutbox('categories', db.categories, row);
}
