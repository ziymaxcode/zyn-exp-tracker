import assert from 'node:assert/strict';
import test from 'node:test';
import { computeAccountBalance, computePeriodSummary } from './balances';
import { computeBudgetProgress, getBudgetCycleRange } from './budgets';
import { computeCardCycle, getDueDateForStatement, getStatementDates, rankBestCardsToday } from './cardCycle';
import { computeEmiRealCost, generateEmiSchedule } from './emi';
import { formatINR, toPaise } from './money';
import { parseQuickAdd } from './quickAdd';
import { computeSafeToSpend } from './safeToSpend';
import { generateSipOccurrences } from './sip';
import { findDuplicateTransaction, parseIndianBankSms } from './smsParser';
import type { Account, Budget, Category, EmiInstallment, EmiPlan, RecurringRule, ScheduledItem, SipAmountHistory, SipPlan, Transaction } from './types';

const BASE_META = {
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  client_updated_at: '2026-01-01T00:00:00Z',
  deleted_at: null,
};

function makeAccount(overrides: Partial<Account> & { id: string; name: string; type: Account['type'] }): Account {
  return {
    ...BASE_META,
    opening_balance_paise: 0,
    include_in_spendable: ['cash', 'bank', 'wallet'].includes(overrides.type),
    hidden_balance: false,
    archived: false,
    sort_order: 0,
    ...overrides,
  };
}

function makeTx(overrides: Partial<Transaction> & { id: string; type: Transaction['type']; amount_paise: number; account_id: string; occurred_on: string }): Transaction {
  return {
    ...BASE_META,
    to_account_id: null,
    category_id: null,
    merchant: null,
    note: null,
    payment_method: 'upi',
    status: 'posted',
    source: 'manual',
    refund_of: null,
    scheduled_item_id: null,
    emi_installment_id: null,
    sip_plan_id: null,
    external_ref: null,
    receipt_path: null,
    ...overrides,
  };
}

test('toPaise and INR en-IN lakh formatting', () => {
  assert.equal(toPaise('1,234.50'), 123450);
  assert.equal(toPaise('₹ 1,43,978'), 14397800);
  assert.equal(toPaise('450.5'), 45050);
  assert.equal(formatINR(14397800), '₹1,43,978');
  assert.equal(formatINR(123450), '₹1,234.50');
  assert.equal(formatINR(-50000), '−₹500');
});

test('Core accounting: card spend + card bill transfer never double-counts spending', () => {
  const bank = makeAccount({ id: 'bank-1', name: 'HDFC Bank', type: 'bank', opening_balance_paise: 1000000 });
  const card = makeAccount({ id: 'card-1', name: 'HDFC Millennia', type: 'credit_card', credit_limit_paise: 15000000, statement_day: 15, due_day: 5 });

  const txs: Transaction[] = [
    makeTx({ id: 't1', type: 'expense', amount_paise: 200000, account_id: 'card-1', category_id: 'cat-shop', occurred_on: '2026-03-10' }),
    makeTx({ id: 't2', type: 'transfer', amount_paise: 200000, account_id: 'bank-1', to_account_id: 'card-1', occurred_on: '2026-03-20' }),
    // Draft must be ignored
    makeTx({ id: 't3', type: 'expense', amount_paise: 999900, account_id: 'bank-1', occurred_on: '2026-03-21', status: 'draft' }),
  ];

  assert.equal(computeAccountBalance(bank, txs), 800000);
  assert.equal(computeAccountBalance(card, txs), 0);

  const summary = computePeriodSummary(txs, '2026-03-01', '2026-03-31');
  assert.equal(summary.spendingPaise, 200000);
});

test('Credit card billing cycle: Feb day-31 clamping, due_day < statement_day, billed vs unbilled, best card ranking', () => {
  const febDates = getStatementDates('2026-03-01', 31);
  assert.equal(febDates.lastStatementDate, '2026-02-28');
  assert.equal(febDates.nextStatementDate, '2026-03-31');
  assert.equal(getDueDateForStatement('2026-02-28', 15), '2026-03-15');

  const cardA = makeAccount({ id: 'cA', name: 'HDFC Millennia', type: 'credit_card', credit_limit_paise: 10000000, statement_day: 15, due_day: 5 });
  const cardB = makeAccount({ id: 'cB', name: 'SBI Cashback', type: 'credit_card', credit_limit_paise: 10000000, statement_day: 24, due_day: 14 });

  const txs: Transaction[] = [
    makeTx({ id: 't1', type: 'expense', amount_paise: 500000, account_id: 'cA', occurred_on: '2026-03-10' }),
    makeTx({ id: 't2', type: 'expense', amount_paise: 300000, account_id: 'cA', occurred_on: '2026-03-18' }),
    makeTx({ id: 't3', type: 'transfer', amount_paise: 200000, account_id: 'bank-1', to_account_id: 'cA', occurred_on: '2026-03-19' }),
  ];

  const snapA = computeCardCycle(cardA, txs, '2026-03-20');
  assert.equal(snapA.statementBalancePaise, 300000); // 5000 billed - 2000 paid = 3000
  assert.equal(snapA.unbilledPaise, 300000);
  assert.equal(snapA.outstandingPaise, 600000);

  const snapB = computeCardCycle(cardB, txs, '2026-03-20');
  const ranked = rankBestCardsToday([snapA, snapB]);
  // On Mar 20: cardA next stmt Apr 15 -> due May 5 (46 days); cardB next stmt Mar 24 -> due Apr 14 (25 days)
  assert.equal(ranked[0].card.id, 'cA');
});

test('EMI schedule rounding puts remainder on last installment and detects hidden fees', () => {
  const schedule = generateEmiSchedule(100000, 0, 3, '2026-01-31');
  assert.equal(schedule.length, 3);
  assert.equal(schedule[0].amount_paise, 33333);
  assert.equal(schedule[1].amount_paise, 33333);
  assert.equal(schedule[2].amount_paise, 33334);
  assert.equal(schedule[1].due_on, '2026-02-28');
  assert.equal(schedule.reduce((s, i) => s + i.amount_paise, 0), 100000);

  const feeSchedule = generateEmiSchedule(1000000, 15000, 4, '2026-04-05');
  const analysis = computeEmiRealCost(
    { item_price_paise: 1000000, down_payment_paise: 0 },
    feeSchedule.map((i) => ({ amount_paise: i.amount_paise, late_fee_paise: 0 }))
  );
  assert.equal(analysis.isTrulyNoCost, false);
  assert.equal(analysis.extraCostPaise, 15000);
  assert.match(analysis.badgeText, /Not actually no-cost: \+₹150/);
});

test('SIP step-up history applies effective amount on future debit dates', () => {
  const plan: SipPlan = {
    ...BASE_META,
    id: 'sip-1',
    name: 'Nifty 50 Index',
    platform: 'Groww',
    from_account_id: 'bank-1',
    investment_account_id: 'inv-1',
    amount_paise: 500000,
    debit_day: 10,
    start_on: '2026-01-10',
    end_on: null,
    status: 'active',
  };
  const history: SipAmountHistory[] = [
    { ...BASE_META, id: 'h1', sip_plan_id: 'sip-1', effective_from: '2026-04-01', amount_paise: 750000 },
  ];

  const occ = generateSipOccurrences(plan, history, '2026-03-01', '2026-05-31');
  assert.equal(occ.length, 3);
  assert.equal(occ[0].amountPaise, 500000);
  assert.equal(occ[1].amountPaise, 750000);
  assert.equal(occ[2].amountPaise, 750000);
});

test('Safe-to-Spend excludes savings accounts and excludes card EMIs from duplicate outflows', () => {
  const bank = makeAccount({ id: 'bank-1', name: 'HDFC Bank', type: 'bank', opening_balance_paise: 5000000 });
  const savings = makeAccount({ id: 'sav-1', name: 'Emergency Vault', type: 'savings', opening_balance_paise: 10000000, include_in_spendable: false });
  const card = makeAccount({ id: 'card-1', name: 'HDFC Millennia', type: 'credit_card', opening_balance_paise: -1000000, credit_limit_paise: 10000000, statement_day: 15, due_day: 5 });
  const snapmint = makeAccount({ id: 'pl-1', name: 'Snapmint', type: 'pay_later', opening_balance_paise: -300000, include_in_spendable: false });

  const emiPlans: EmiPlan[] = [
    { ...BASE_META, id: 'p-pl', kind: 'pay_later', provider_account_id: 'pl-1', item_name: 'Shoes', category_id: null, item_price_paise: 300000, down_payment_paise: 0, financed_paise: 300000, fee_paise: 0, installments_count: 3, first_due_on: '2026-03-25', pay_from_account_id: 'bank-1', purchase_on: '2026-03-01', purchase_transaction_id: null, status: 'active', notes: null },
    { ...BASE_META, id: 'p-card', kind: 'card_emi', provider_account_id: 'card-1', item_name: 'Phone', category_id: null, item_price_paise: 1000000, down_payment_paise: 0, financed_paise: 1000000, fee_paise: 0, installments_count: 5, first_due_on: '2026-03-26', pay_from_account_id: 'bank-1', purchase_on: '2026-03-01', purchase_transaction_id: null, status: 'active', notes: null },
  ];
  const installments: EmiInstallment[] = [
    { ...BASE_META, id: 'i1', plan_id: 'p-pl', seq: 1, due_on: '2026-03-25', amount_paise: 100000, status: 'pending', paid_on: null, paid_transaction_id: null, late_fee_paise: 0 },
    { ...BASE_META, id: 'i2', plan_id: 'p-card', seq: 1, due_on: '2026-03-26', amount_paise: 200000, status: 'pending', paid_on: null, paid_transaction_id: null, late_fee_paise: 0 },
  ];
  const scheduled: ScheduledItem[] = [
    { ...BASE_META, id: 's1', kind: 'sip', ref_id: 'sip-1', due_on: '2026-03-28', amount_paise: 500000, status: 'pending', transaction_id: null },
  ];
  const recurring: RecurringRule[] = [];

  const result = computeSafeToSpend({
    today: '2026-03-20',
    accounts: [bank, savings, card, snapmint],
    balances: { 'bank-1': 5000000, 'sav-1': 10000000, 'card-1': -1000000, 'pl-1': -300000 },
    transactions: [],
    emiPlans,
    emiInstallments: installments,
    scheduledItems: scheduled,
    recurringRules: recurring,
    sipNamesById: { 'sip-1': 'Nifty 50' },
    settings: { safe_to_spend_horizon: 'month_end', card_due_basis: 'full' },
  });

  // Spendable = 50,000 (savings excluded), Card dues = 10,000, Outflows = 1,000 pay_later + 5,000 SIP (2,000 card_emi excluded)
  assert.equal(result.spendablePaise, 5000000);
  assert.equal(result.cardDuesPaise, 1000000);
  assert.equal(result.totalOutflowsPaise, 600000);
  assert.equal(result.safeToSpendPaise, 3400000);
});

test('Budget range respects custom month_start_day and net refunds', () => {
  const cycle = getBudgetCycleRange('2026-03-10', 25);
  assert.equal(cycle.startDate, '2026-02-25');
  assert.equal(cycle.endDate, '2026-03-24');

  const budgets: Budget[] = [
    { ...BASE_META, id: 'b1', category_id: 'food', month: cycle.monthKey, amount_paise: 100000, rollover: false },
  ];
  const txs: Transaction[] = [
    makeTx({ id: 't1', type: 'expense', amount_paise: 90000, account_id: 'bank-1', category_id: 'food', occurred_on: '2026-03-02' }),
    makeTx({ id: 't2', type: 'refund', amount_paise: 20000, account_id: 'bank-1', category_id: 'food', occurred_on: '2026-03-04' }),
  ];

  const progress = computeBudgetProgress(budgets, txs, cycle);
  assert.equal(progress[0].spentPaise, 70000);
  assert.equal(progress[0].status, 'safe');
});

test('Quick-add parser and Indian Bank SMS parser + duplicate detection', () => {
  const accounts = [
    makeAccount({ id: 'a1', name: 'HDFC Bank', type: 'bank', last4: '4821' }),
    makeAccount({ id: 'a2', name: 'HDFC Millennia', type: 'credit_card', last4: '9042' }),
  ];
  const categories: Category[] = [
    { ...BASE_META, id: 'c1', name: 'Food & Dining', kind: 'expense', parent_id: null, sort_order: 1, is_system: false },
  ];

  const qa = parseQuickAdd('450 swiggy food hdfc', accounts, categories, []);
  assert.ok(qa);
  assert.equal(qa.amountPaise, 45000);
  assert.equal(qa.merchant, 'Swiggy');
  assert.equal(qa.categoryId, 'c1');

  const sms = parseIndianBankSms(
    'HDFC Bank: Rs.1,499.00 spent on Credit Card ending 9042 at SWIGGY INSTAMART on 14-Mar. Ref: 607412980111. Avl Limit: Rs.1,42,000.'
  );
  assert.ok(sms);
  assert.equal(sms.parsed_amount_paise, 149900);
  assert.equal(sms.account_last4, '9042');
  assert.equal(sms.ref_no, '607412980111');
  assert.equal(sms.is_card_bill_payment, false);

  const otp = parseIndianBankSms('Your OTP for transaction of Rs.500 is 482910. Valid for 5 min.');
  assert.equal(otp, null);

  const dup = findDuplicateTransaction(
    { accountId: 'a2', amountPaise: 149900, occurredOn: '2026-03-14', merchant: 'SWIGGY INSTAMART', externalRef: '607412980111' },
    [makeTx({ id: 'existing-1', type: 'expense', amount_paise: 149900, account_id: 'a2', occurred_on: '2026-03-14', external_ref: '607412980111' })]
  );
  assert.equal(dup?.id, 'existing-1');
});
