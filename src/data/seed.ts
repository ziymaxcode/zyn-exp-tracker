import type { Account, AppSettings, Category } from '../domain/types';
import { db } from './db';
import { materializeUpcomingSchedule } from './repos';

function nowIso(): string {
  return new Date().toISOString();
}

function baseMeta(id: string) {
  const ts = nowIso();
  return {
    id,
    created_at: ts,
    updated_at: ts,
    client_updated_at: ts,
    deleted_at: null,
  };
}

export function buildDefaultCategories(): Category[] {
  const expenseParents: Array<{
    id: string;
    name: string;
    color: string;
    isSystem?: boolean;
    children?: string[];
  }> = [
    {
      id: 'cat-food',
      name: 'Food & Dining',
      color: '#f97316',
      children: ['Groceries', 'Eating Out', 'Snacks/Tea'],
    },
    {
      id: 'cat-transport',
      name: 'Transport',
      color: '#0ea5e9',
      children: ['Fuel', 'Auto/Cab', 'Bus/Train'],
    },
    {
      id: 'cat-bills',
      name: 'Bills & Utilities',
      color: '#6366f1',
      children: ['Mobile', 'Internet', 'Electricity', 'Rent'],
    },
    { id: 'cat-shopping', name: 'Shopping', color: '#ec4899' },
    { id: 'cat-health', name: 'Health', color: '#10b981' },
    { id: 'cat-education', name: 'Education', color: '#8b5cf6' },
    { id: 'cat-entertainment', name: 'Entertainment', color: '#f43f5e' },
    { id: 'cat-subscriptions', name: 'Subscriptions', color: '#06b6d4' },
    { id: 'cat-travel', name: 'Travel', color: '#14b8a6' },
    { id: 'cat-personal', name: 'Personal Care', color: '#a855f7' },
    { id: 'cat-gifts', name: 'Gifts & Donations', color: '#eab308' },
    { id: 'cat-family', name: 'Family', color: '#84cc16' },
    { id: 'cat-fees', name: 'Fees & Charges', color: '#ef4444', isSystem: true },
    { id: 'cat-emi-fees', name: 'EMI Interest & Fees', color: '#dc2626', isSystem: true },
    { id: 'cat-others', name: 'Others', color: '#64748b' },
  ];

  const incomeNames = [
    'Salary',
    'Business/Freelance',
    'Interest',
    'Refund/Cashback',
    'Gift',
    'Others',
  ];
  const list: Category[] = [];
  let sort = 1;

  for (const p of expenseParents) {
    list.push({
      ...baseMeta(p.id),
      name: p.name,
      kind: 'expense',
      parent_id: null,
      color: p.color,
      sort_order: sort++,
      is_system: Boolean(p.isSystem),
    });
    if (p.children) {
      for (const ch of p.children) {
        const slug = ch.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        list.push({
          ...baseMeta(`${p.id}-${slug}`),
          name: ch,
          kind: 'expense',
          parent_id: p.id,
          color: p.color,
          sort_order: sort++,
          is_system: false,
        });
      }
    }
  }

  incomeNames.forEach((name, idx) => {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    list.push({
      ...baseMeta(`cat-inc-${slug}`),
      name,
      kind: 'income',
      parent_id: null,
      color: '#10b981',
      sort_order: 100 + idx,
      is_system: name === 'Interest' || name === 'Refund/Cashback',
    });
  });

  return list;
}

async function hasLegacyDummyData(): Promise<boolean> {
  const [dummyAcc, dummyTx, dummyEmi, dummySms] = await Promise.all([
    db.accounts.get('acc-hdfc-bank'),
    db.transactions.get('tx-curr-sal'),
    db.emi_plans.get('emi-snapmint-shoes'),
    db.sms_drafts.get('sms-draft-1'),
  ]);
  return Boolean(dummyAcc || dummyTx || dummyEmi || dummySms);
}

export async function ensureSeeded(): Promise<void> {
  const existingSettings = await db.settings.count();

  if (existingSettings === 0 || (await hasLegacyDummyData())) {
    await resetToCleanLedger();
    return;
  }

  await materializeUpcomingSchedule();
}

export async function resetToCleanLedger(): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.accounts,
      db.categories,
      db.tags,
      db.transaction_tags,
      db.transactions,
      db.merchant_rules,
      db.recurring_rules,
      db.scheduled_items,
      db.budgets,
      db.goals,
      db.emi_plans,
      db.emi_installments,
      db.sip_plans,
      db.sip_amount_history,
      db.investment_valuations,
      db.settings,
      db.sms_drafts,
      db.outbox,
      db.receipt_blobs,
    ],
    async () => {
      await Promise.all([
        db.accounts.clear(),
        db.categories.clear(),
        db.tags.clear(),
        db.transaction_tags.clear(),
        db.transactions.clear(),
        db.merchant_rules.clear(),
        db.recurring_rules.clear(),
        db.scheduled_items.clear(),
        db.budgets.clear(),
        db.goals.clear(),
        db.emi_plans.clear(),
        db.emi_installments.clear(),
        db.sip_plans.clear(),
        db.sip_amount_history.clear(),
        db.investment_valuations.clear(),
        db.settings.clear(),
        db.sms_drafts.clear(),
        db.outbox.clear(),
        db.receipt_blobs.clear(),
      ]);

      const categories = buildDefaultCategories();
      const cashAccount: Account = {
        ...baseMeta('acc-cash'),
        name: 'Cash',
        type: 'cash',
        opening_balance_paise: 0,
        include_in_spendable: true,
        hidden_balance: false,
        archived: false,
        color: '#10b981',
        sort_order: 1,
      };
      const settings: AppSettings = {
        ...baseMeta('settings-default'),
        currency: 'INR',
        month_start_day: 1,
        fy_start_month: 4,
        safe_to_spend_horizon: 'month_end',
        card_due_basis: 'full',
        reminders: {
          card_days_before: [3, 0],
          emi_days_before: [2, 0],
          sip_days_before: [1],
          budget_alerts: [80, 100],
        },
        default_account_id: cashAccount.id,
        hide_all_balances: false,
        pin_enabled: false,
        auto_lock_seconds: 60,
      };

      await db.categories.bulkPut(categories);
      await db.accounts.put(cashAccount);
      await db.settings.put(settings);
    }
  );
}
