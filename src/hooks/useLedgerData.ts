import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { db } from '../data/db';
import {
  computeAllAccountBalances,
  computeNetWorth,
  computePeriodSummary,
  getLatestValuationMap,
} from '../domain/balances';
import { computeBudgetProgress, getBudgetCycleRange } from '../domain/budgets';
import { computeCardCycle, rankBestCardsToday, type CardCycleSnapshot } from '../domain/cardCycle';
import { addMonthsClampedYMD, endOfMonthYMD, startOfMonthYMD, todayIST } from '../domain/dates';
import { computeMonthlyEmiLoad } from '../domain/emi';
import { computeSafeToSpend } from '../domain/safeToSpend';
import type { Account, Category } from '../domain/types';

export function useLedgerData() {
  const raw = useLiveQuery(async () => {
    const [
      accounts,
      categories,
      tags,
      transactions,
      merchantRules,
      recurringRules,
      scheduledItems,
      budgets,
      goals,
      emiPlans,
      emiInstallments,
      sipPlans,
      sipAmountHistory,
      valuations,
      settingsArr,
      smsDrafts,
      outboxCount,
    ] = await Promise.all([
      db.accounts.orderBy('sort_order').toArray(),
      db.categories.orderBy('sort_order').toArray(),
      db.tags.toArray(),
      db.transactions.orderBy('occurred_on').reverse().toArray(),
      db.merchant_rules.toArray(),
      db.recurring_rules.toArray(),
      db.scheduled_items.orderBy('due_on').toArray(),
      db.budgets.toArray(),
      db.goals.toArray(),
      db.emi_plans.toArray(),
      db.emi_installments.orderBy('due_on').toArray(),
      db.sip_plans.toArray(),
      db.sip_amount_history.toArray(),
      db.investment_valuations.toArray(),
      db.settings.toArray(),
      db.sms_drafts.orderBy('sms_received_at').reverse().toArray(),
      db.outbox.count(),
    ]);

    return {
      accounts: accounts.filter((a) => a.deleted_at === null),
      categories: categories.filter((c) => c.deleted_at === null),
      tags: tags.filter((t) => t.deleted_at === null),
      transactions: transactions.filter((t) => t.deleted_at === null),
      merchantRules: merchantRules.filter((r) => r.deleted_at === null),
      recurringRules: recurringRules.filter((r) => r.deleted_at === null),
      scheduledItems: scheduledItems.filter((s) => s.deleted_at === null),
      budgets: budgets.filter((b) => b.deleted_at === null),
      goals: goals.filter((g) => g.deleted_at === null),
      emiPlans: emiPlans.filter((p) => p.deleted_at === null),
      emiInstallments: emiInstallments.filter((i) => i.deleted_at === null),
      sipPlans: sipPlans.filter((s) => s.deleted_at === null),
      sipAmountHistory: sipAmountHistory.filter((h) => h.deleted_at === null),
      valuations: valuations.filter((v) => v.deleted_at === null),
      settings: settingsArr[0] ?? null,
      smsDrafts: smsDrafts.filter((d) => d.deleted_at === null),
      outboxCount,
    };
  }, []);

  const derived = useMemo(() => {
    if (!raw) return null;
    const today = todayIST();
    const settings = raw.settings ?? {
      id: 'fallback',
      created_at: '',
      updated_at: '',
      client_updated_at: '',
      deleted_at: null,
      currency: 'INR' as const,
      month_start_day: 1,
      fy_start_month: 4,
      safe_to_spend_horizon: 'month_end' as const,
      card_due_basis: 'full' as const,
      reminders: { card_days_before: [3, 0], emi_days_before: [2, 0], sip_days_before: [1], budget_alerts: [80, 100] },
      default_account_id: raw.accounts[0]?.id ?? null,
      hide_all_balances: false,
      pin_enabled: false,
      auto_lock_seconds: 60,
    };

    const accountsMap: Record<string, Account> = {};
    for (const a of raw.accounts) accountsMap[a.id] = a;

    const categoriesMap: Record<string, Category> = {};
    for (const c of raw.categories) categoriesMap[c.id] = c;

    const balances = computeAllAccountBalances(raw.accounts, raw.transactions);
    const latestValuations = getLatestValuationMap(raw.valuations);

    const cardSnapshots: CardCycleSnapshot[] = raw.accounts
      .filter((a) => !a.archived && a.type === 'credit_card')
      .map((card) => computeCardCycle(card, raw.transactions, today));

    const bestCardsRanked = rankBestCardsToday(cardSnapshots);

    const sipNamesById: Record<string, string> = {};
    for (const s of raw.sipPlans) sipNamesById[s.id] = s.name;

    const safeToSpend = computeSafeToSpend({
      today,
      accounts: raw.accounts,
      balances,
      transactions: raw.transactions,
      emiPlans: raw.emiPlans,
      emiInstallments: raw.emiInstallments,
      scheduledItems: raw.scheduledItems,
      recurringRules: raw.recurringRules,
      sipNamesById,
      settings,
    });

    const totalSavedPaise = raw.accounts
      .filter((a) => !a.archived && a.type === 'savings')
      .reduce((sum, a) => sum + (balances[a.id] ?? 0), 0);

    const totalInvestedContributedPaise = raw.accounts
      .filter((a) => !a.archived && a.type === 'investment')
      .reduce((sum, a) => sum + (balances[a.id] ?? 0), 0);

    const totalInvestedCurrentPaise = raw.accounts
      .filter((a) => !a.archived && a.type === 'investment')
      .reduce((sum, a) => sum + (latestValuations[a.id]?.value_paise ?? (balances[a.id] ?? 0)), 0);

    const netWorthPaise = computeNetWorth(raw.accounts, balances, raw.valuations);

    // Current budget cycle honoring month_start_day
    const budgetCycle = getBudgetCycleRange(today, settings.month_start_day);
    const budgetProgress = computeBudgetProgress(
      raw.budgets,
      raw.transactions,
      budgetCycle,
      categoriesMap
    );

    const monthSummary = computePeriodSummary(
      raw.transactions,
      budgetCycle.startDate,
      budgetCycle.endDate
    );

    const emiLoadThisMonthPaise = computeMonthlyEmiLoad(
      raw.emiInstallments,
      startOfMonthYMD(today),
      endOfMonthYMD(today)
    );

    // 6-month trend for net worth sparkline & savings trend
    const sixMonthTrend: Array<{
      month: string;
      incomePaise: number;
      spendingPaise: number;
      netWorthPaise: number;
    }> = [];
    for (let offset = -5; offset <= 0; offset++) {
      const mDate = addMonthsClampedYMD(today, offset, 1);
      const mStart = startOfMonthYMD(mDate);
      const mEnd = offset === 0 ? today : endOfMonthYMD(mDate);
      const summary = computePeriodSummary(raw.transactions, mStart, mEnd);
      const histBalances = computeAllAccountBalances(raw.accounts, raw.transactions, mEnd);
      const histNw = computeNetWorth(raw.accounts, histBalances, offset === 0 ? raw.valuations : []);
      sixMonthTrend.push({
        month: mStart,
        incomePaise: summary.incomePaise,
        spendingPaise: summary.spendingPaise,
        netWorthPaise: histNw,
      });
    }

    const pendingSmsCount = raw.smsDrafts.filter((d) => d.status === 'pending').length;

    return {
      ...raw,
      today,
      settings,
      accountsMap,
      categoriesMap,
      balances,
      latestValuations,
      cardSnapshots,
      bestCardsRanked,
      safeToSpend,
      totalSavedPaise,
      totalInvestedContributedPaise,
      totalInvestedCurrentPaise,
      netWorthPaise,
      budgetCycle,
      budgetProgress,
      monthSummary,
      emiLoadThisMonthPaise,
      sixMonthTrend,
      pendingSmsCount,
    };
  }, [raw]);

  return {
    loading: !derived,
    data: derived,
  };
}

export type LedgerData = NonNullable<ReturnType<typeof useLedgerData>['data']>;
