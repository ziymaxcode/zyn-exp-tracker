import { computeCardCycle } from './cardCycle';
import { addDaysYMD, endOfMonthYMD } from './dates';
import { generateRecurringOccurrences } from './recurring';
import type {
  Account,
  AppSettings,
  EmiInstallment,
  EmiPlan,
  RecurringRule,
  ScheduledItem,
  Transaction,
} from './types';

export interface SafeToSpendLineItem {
  id: string;
  label: string;
  sublabel?: string;
  amountPaise: number;
  dueOn?: string;
}

export interface SafeToSpendBreakdown {
  horizonEnd: string;
  horizonLabel: string;
  spendablePaise: number;
  spendableAccounts: SafeToSpendLineItem[];
  cardDuesPaise: number;
  cardDueItems: SafeToSpendLineItem[];
  payLaterEmiOutflowsPaise: number;
  payLaterEmiItems: SafeToSpendLineItem[];
  sipOutflowsPaise: number;
  sipItems: SafeToSpendLineItem[];
  recurringOutflowsPaise: number;
  recurringItems: SafeToSpendLineItem[];
  totalOutflowsPaise: number;
  safeToSpendPaise: number;
}

export function resolveHorizonEnd(
  today: string,
  settings: Pick<AppSettings, 'safe_to_spend_horizon'>,
  recurringRules: RecurringRule[]
): { horizonEnd: string; horizonLabel: string } {
  if (settings.safe_to_spend_horizon === '7_days') {
    return { horizonEnd: addDaysYMD(today, 7), horizonLabel: 'Next 7 days' };
  }

  if (settings.safe_to_spend_horizon === 'next_income') {
    const windowEnd = addDaysYMD(today, 60);
    let earliestIncome: string | null = null;
    for (const rule of recurringRules) {
      if (rule.deleted_at !== null || !rule.active || rule.type !== 'income') continue;
      const occurrences = generateRecurringOccurrences(rule, addDaysYMD(today, 1), windowEnd);
      if (occurrences.length > 0) {
        if (!earliestIncome || occurrences[0].dueOn < earliestIncome) {
          earliestIncome = occurrences[0].dueOn;
        }
      }
    }
    if (earliestIncome) {
      return { horizonEnd: earliestIncome, horizonLabel: 'Until next income' };
    }
  }

  return { horizonEnd: endOfMonthYMD(today), horizonLabel: 'Until month end' };
}

/**
 * Pure Safe-to-Spend engine:
 *   spendable     = Σ balance(cash, bank, wallet WHERE include_in_spendable)
 *   card_dues     = Σ max(0, -balance(card)) ['full'] OR statement balances ['billed']
 *   outflows      = pending pay_later EMIs + pending SIPs + pending recurring expenses <= horizon_end
 *                   (card_emi installments are EXCLUDED because they are inside card_dues)
 *   safe_to_spend = spendable - card_dues - outflows
 */
export function computeSafeToSpend(params: {
  today: string;
  accounts: Account[];
  balances: Record<string, number>;
  transactions: Transaction[];
  emiPlans: EmiPlan[];
  emiInstallments: EmiInstallment[];
  scheduledItems: ScheduledItem[];
  recurringRules: RecurringRule[];
  sipNamesById: Record<string, string>;
  settings: Pick<AppSettings, 'safe_to_spend_horizon' | 'card_due_basis'>;
}): SafeToSpendBreakdown {
  const {
    today,
    accounts,
    balances,
    transactions,
    emiPlans,
    emiInstallments,
    scheduledItems,
    recurringRules,
    sipNamesById,
    settings,
  } = params;

  const { horizonEnd, horizonLabel } = resolveHorizonEnd(today, settings, recurringRules);

  // 1. Spendable accounts (savings, investment, credit_card, pay_later NEVER included)
  const spendableTypes = new Set(['cash', 'bank', 'wallet']);
  const spendableAccounts: SafeToSpendLineItem[] = [];
  let spendablePaise = 0;

  for (const acc of accounts) {
    if (acc.deleted_at !== null || acc.archived) continue;
    if (spendableTypes.has(acc.type) && acc.include_in_spendable) {
      const bal = balances[acc.id] ?? 0;
      spendablePaise += bal;
      spendableAccounts.push({
        id: acc.id,
        label: acc.name,
        sublabel: acc.type.toUpperCase(),
        amountPaise: bal,
      });
    }
  }

  // 2. Credit card dues
  const cardDueItems: SafeToSpendLineItem[] = [];
  let cardDuesPaise = 0;

  for (const acc of accounts) {
    if (acc.deleted_at !== null || acc.archived || acc.type !== 'credit_card') continue;
    const cycle = computeCardCycle(acc, transactions, today);
    const due = settings.card_due_basis === 'billed' ? cycle.statementBalancePaise : cycle.outstandingPaise;
    if (due > 0) {
      cardDuesPaise += due;
      cardDueItems.push({
        id: acc.id,
        label: acc.name,
        sublabel: settings.card_due_basis === 'billed' ? 'Billed statement' : 'Full outstanding',
        amountPaise: due,
        dueOn: cycle.dueDate,
      });
    }
  }

  // 3. Pending pay_later EMI installments due <= horizonEnd (card_emi EXCLUDED!)
  const planMap = new Map<string, EmiPlan>();
  for (const p of emiPlans) {
    if (p.deleted_at === null) planMap.set(p.id, p);
  }

  const payLaterEmiItems: SafeToSpendLineItem[] = [];
  let payLaterEmiOutflowsPaise = 0;

  for (const inst of emiInstallments) {
    if (inst.deleted_at !== null || inst.status !== 'pending') continue;
    if (inst.due_on > horizonEnd) continue;
    const plan = planMap.get(inst.plan_id);
    if (!plan || plan.status !== 'active') continue;
    if (plan.kind === 'card_emi') continue; // Already inside credit card dues

    payLaterEmiOutflowsPaise += inst.amount_paise;
    payLaterEmiItems.push({
      id: inst.id,
      label: `${plan.item_name} (#${inst.seq}/${plan.installments_count})`,
      sublabel: 'Pay-later EMI',
      amountPaise: inst.amount_paise,
      dueOn: inst.due_on,
    });
  }

  // 4. Pending SIP items and recurring expenses <= horizonEnd
  const ruleMap = new Map<string, RecurringRule>();
  for (const r of recurringRules) {
    if (r.deleted_at === null) ruleMap.set(r.id, r);
  }

  const sipItems: SafeToSpendLineItem[] = [];
  let sipOutflowsPaise = 0;
  const recurringItems: SafeToSpendLineItem[] = [];
  let recurringOutflowsPaise = 0;

  for (const item of scheduledItems) {
    if (item.deleted_at !== null || item.status !== 'pending') continue;
    if (item.due_on > horizonEnd) continue;

    if (item.kind === 'sip') {
      sipOutflowsPaise += item.amount_paise;
      sipItems.push({
        id: item.id,
        label: sipNamesById[item.ref_id] ?? 'SIP Debit',
        sublabel: 'SIP contribution',
        amountPaise: item.amount_paise,
        dueOn: item.due_on,
      });
    } else if (item.kind === 'recurring') {
      const rule = ruleMap.get(item.ref_id);
      if (!rule || rule.type !== 'expense') continue;
      recurringOutflowsPaise += item.amount_paise;
      recurringItems.push({
        id: item.id,
        label: rule.title,
        sublabel: 'Recurring bill',
        amountPaise: item.amount_paise,
        dueOn: item.due_on,
      });
    }
  }

  const totalOutflowsPaise = payLaterEmiOutflowsPaise + sipOutflowsPaise + recurringOutflowsPaise;
  const safeToSpendPaise = spendablePaise - cardDuesPaise - totalOutflowsPaise;

  return {
    horizonEnd,
    horizonLabel,
    spendablePaise,
    spendableAccounts,
    cardDuesPaise,
    cardDueItems,
    payLaterEmiOutflowsPaise,
    payLaterEmiItems,
    sipOutflowsPaise,
    sipItems,
    recurringOutflowsPaise,
    recurringItems,
    totalOutflowsPaise,
    safeToSpendPaise,
  };
}
