import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  Plus,
  Sparkles,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Area, AreaChart, ResponsiveContainer, Tooltip } from 'recharts';
import { toast } from 'sonner';
import type { AddTransactionPrefill } from '../../components/AddTransactionSheet';
import { saveTransaction } from '../../data/repos';
import { addDaysYMD, formatDisplayDate, formatMonthLabel } from '../../domain/dates';
import { formatINR, maskAmount } from '../../domain/money';
import { parseQuickAdd } from '../../domain/quickAdd';
import type { LedgerData } from '../../hooks/useLedgerData';
import type { MoneySegment } from '../money/MoneyScreen';
import type { MoreView } from '../more/MoreScreen';

interface DashboardScreenProps {
  data: LedgerData;
  hidden: boolean;
  onOpenSafeToSpend: () => void;
  onOpenAdd: (prefill?: AddTransactionPrefill) => void;
  onNavigateMoney: (segment: MoneySegment) => void;
  onNavigateMore: (view: MoreView) => void;
  onNavigateTransactions: () => void;
}

export function DashboardScreen({
  data,
  hidden,
  onOpenSafeToSpend,
  onOpenAdd,
  onNavigateMoney,
  onNavigateMore,
  onNavigateTransactions,
}: DashboardScreenProps) {
  const [quickText, setQuickText] = useState('');
  const [quickSaving, setQuickSaving] = useState(false);

  const fmt = (paise: number, compact = false) =>
    maskAmount(formatINR(paise, { compact }), hidden);

  const quickParsed = useMemo(
    () =>
      parseQuickAdd(
        quickText,
        data.accounts,
        data.categories,
        data.merchantRules,
        data.settings.default_account_id
      ),
    [quickText, data.accounts, data.categories, data.merchantRules, data.settings.default_account_id]
  );

  const handleQuickCommit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickParsed || !quickParsed.accountId) return;
    setQuickSaving(true);
    try {
      await saveTransaction({
        type: quickParsed.type,
        amount_paise: quickParsed.amountPaise,
        account_id: quickParsed.accountId,
        category_id: quickParsed.categoryId,
        merchant: quickParsed.merchant,
        occurred_on: data.today,
        source: 'quickadd',
      });
      toast.success(`Logged ${formatINR(quickParsed.amountPaise)} · ${quickParsed.merchant}`);
      setQuickText('');
    } finally {
      setQuickSaving(false);
    }
  };

  // Nearest card due date
  const nearestCard = useMemo(() => {
    return [...data.cardSnapshots]
      .filter((c) => c.outstandingPaise > 0)
      .sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1))[0];
  }, [data.cardSnapshots]);

  // Overall + Top 3 category budgets near limit
  const overallBudget = data.budgetProgress.find((b) => b.budget.category_id === null);
  const topCategoryBudgets = useMemo(
    () =>
      data.budgetProgress
        .filter((b) => b.budget.category_id !== null)
        .sort((a, b) => b.percentUsed - a.percentUsed)
        .slice(0, 3),
    [data.budgetProgress]
  );

  // Upcoming next 7 days (merged: pending pay-later EMIs + scheduled SIP/recurring + card dues)
  const upcomingNext7 = useMemo(() => {
    const end7 = addDaysYMD(data.today, 7);
    const items: Array<{
      id: string;
      title: string;
      subtitle: string;
      dueOn: string;
      amountPaise: number;
      overdue: boolean;
    }> = [];

    for (const inst of data.emiInstallments) {
      if (inst.status !== 'pending' || inst.due_on > end7) continue;
      const plan = data.emiPlans.find((p) => p.id === inst.plan_id);
      if (!plan || plan.status !== 'active') continue;
      items.push({
        id: `emi-${inst.id}`,
        title: `${plan.item_name} (#${inst.seq}/${plan.installments_count})`,
        subtitle: data.accountsMap[plan.provider_account_id]?.name ?? 'EMI',
        dueOn: inst.due_on,
        amountPaise: inst.amount_paise,
        overdue: inst.due_on < data.today,
      });
    }

    for (const sc of data.scheduledItems) {
      if (sc.status !== 'pending' || sc.due_on > end7) continue;
      if (sc.kind === 'sip') {
        const sip = data.sipPlans.find((s) => s.id === sc.ref_id);
        items.push({
          id: `sip-${sc.id}`,
          title: sip?.name ?? 'SIP Debit',
          subtitle: 'SIP auto-debit',
          dueOn: sc.due_on,
          amountPaise: sc.amount_paise,
          overdue: sc.due_on < data.today,
        });
      } else {
        const rule = data.recurringRules.find((r) => r.id === sc.ref_id);
        if (!rule) continue;
        items.push({
          id: `rec-${sc.id}`,
          title: rule.title,
          subtitle: rule.type === 'income' ? 'Expected income' : 'Recurring bill',
          dueOn: sc.due_on,
          amountPaise: sc.amount_paise,
          overdue: sc.due_on < data.today,
        });
      }
    }

    for (const c of data.cardSnapshots) {
      if (c.statementBalancePaise > 0 && c.dueDate <= end7) {
        items.push({
          id: `card-${c.card.id}`,
          title: `${c.card.name} Bill Due`,
          subtitle: 'Credit card statement',
          dueOn: c.dueDate,
          amountPaise: c.statementBalancePaise,
          overdue: c.dueDate < data.today,
        });
      }
    }

    return items.sort((a, b) => (a.dueOn < b.dueOn ? -1 : 1)).slice(0, 5);
  }, [data]);

  const recentTxs = data.transactions.slice(0, 5);

  const sparkData = data.sixMonthTrend.map((pt) => ({
    label: formatMonthLabel(pt.month),
    netWorth: pt.netWorthPaise / 100,
    spending: pt.spendingPaise / 100,
  }));

  const savingsRatePct = Math.round(data.monthSummary.savingsRate * 100);

  return (
    <div className="space-y-5">
      {/* Desktop Header */}
      <div className="hidden lg:flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Overview
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {formatMonthLabel(data.budgetCycle.monthKey)} · Offline-first Indian ledger
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpenAdd()}
          className="min-h-[44px] px-4 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-slate-800 dark:hover:bg-emerald-500 transition whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>New Transaction</span>
        </button>
      </div>

      {/* 1. Hero Safe-to-Spend Anchor + Quick-Add */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <section className="lg:col-span-7 rounded-3xl bg-slate-900 dark:bg-slate-900 border border-slate-800 text-white p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-slate-400 truncate">
                Safe to spend · {data.safeToSpend.horizonLabel}
              </p>
              <button
                type="button"
                onClick={onOpenSafeToSpend}
                className="min-h-[36px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white inline-flex items-center gap-1 transition whitespace-nowrap shrink-0"
              >
                <span>Breakdown</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div
              data-testid="safe-to-spend-value"
              className="mt-2 text-3xl sm:text-[42px] leading-tight font-bold font-money tracking-tight text-white"
            >
              {fmt(data.safeToSpend.safeToSpendPaise)}
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-white/10 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-300">
            <span>
              Spendable{' '}
              <strong className="font-money text-white">
                {fmt(data.safeToSpend.spendablePaise)}
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span>
              Card dues{' '}
              <strong className="font-money text-rose-300">
                −{fmt(data.safeToSpend.cardDuesPaise)}
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span>
              Outflows{' '}
              <strong className="font-money text-amber-300">
                −{fmt(data.safeToSpend.totalOutflowsPaise)}
              </strong>
            </span>
          </div>
        </section>

        {/* Deterministic Offline Quick-Add + Net Worth Sparkline */}
        <section className="lg:col-span-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between gap-4">
          <form onSubmit={handleQuickCommit} className="space-y-2">
            <label
              htmlFor="quick-add-input"
              className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5"
            >
              <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Quick add</span>
            </label>
            <div className="flex items-center gap-2">
              <input
                id="quick-add-input"
                type="text"
                value={quickText}
                onChange={(e) => setQuickText(e.target.value)}
                placeholder="Quick add: 450 swiggy food"
                className="flex-1 min-w-0 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-white placeholder:text-slate-400"
              />
              <button
                type="submit"
                disabled={!quickParsed || quickSaving}
                className="min-h-[44px] px-4 rounded-xl bg-emerald-600 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white text-xs font-semibold hover:bg-emerald-700 transition whitespace-nowrap shrink-0"
              >
                Add
              </button>
            </div>
            {quickParsed && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-300 pt-0.5">
                <span className="font-money font-semibold text-emerald-700 dark:text-emerald-400">
                  {formatINR(quickParsed.amountPaise)}
                </span>
                <span aria-hidden="true">·</span>
                <span>{quickParsed.merchant}</span>
                {quickParsed.categoryName && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{quickParsed.categoryName}</span>
                  </>
                )}
                {quickParsed.accountName && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{quickParsed.accountName}</span>
                  </>
                )}
              </div>
            )}
          </form>

          {/* Net Worth + 6-month Sparkline */}
          <div className="flex items-end justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Net worth</p>
              <p className="text-xl font-bold font-money text-slate-900 dark:text-white">
                {fmt(data.netWorthPaise)}
              </p>
              <p className="text-[11px] text-slate-400">
                {data.transactions.length === 0 && data.netWorthPaise === 0
                  ? 'Updates as you add accounts & entries'
                  : '6-month trend'}
              </p>
            </div>
            {(data.transactions.length > 0 || data.netWorthPaise !== 0) && (
              <div className="w-36 h-14">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={sparkData} margin={{ top: 4, right: 2, left: 2, bottom: 2 }}>
                    <defs>
                      <linearGradient id="nwGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#10b981" stopOpacity={0.3} />
                        <stop offset="100%" stopColor="#10b981" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <Tooltip
                      formatter={(v) => [formatINR(Math.round(Number(v ?? 0) * 100)), 'Net worth']}
                      labelStyle={{ fontSize: 11 }}
                      contentStyle={{
                        fontSize: 11,
                        borderRadius: 10,
                        border: '1px solid #e2e8f0',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="netWorth"
                      stroke="#10b981"
                      strokeWidth={2}
                      fill="url(#nwGrad)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* 2. Four Core Balance Tiles: Spendable, Card dues, Saved, Invested */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onNavigateMoney('accounts')}
          className="text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 hover:border-slate-300 dark:hover:border-slate-700 transition"
        >
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Spendable</p>
          <p className="mt-1.5 text-xl font-bold font-money text-slate-900 dark:text-white truncate">
            {fmt(data.safeToSpend.spendablePaise)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400 truncate">
            {data.safeToSpend.spendableAccounts.length}{' '}
            {data.safeToSpend.spendableAccounts.length === 1 ? 'active account' : 'active accounts'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateMoney('cards')}
          className="text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 hover:border-slate-300 dark:hover:border-slate-700 transition"
        >
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Card dues</p>
          <p className="mt-1.5 text-xl font-bold font-money text-rose-600 dark:text-rose-400 truncate">
            {fmt(data.safeToSpend.cardDuesPaise)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400 truncate">
            {nearestCard ? `Next due ${formatDisplayDate(nearestCard.dueDate)}` : 'All cards clear'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateMoney('savings')}
          className="text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 hover:border-slate-300 dark:hover:border-slate-700 transition"
        >
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Saved</p>
          <p className="mt-1.5 text-xl font-bold font-money text-emerald-600 dark:text-emerald-400 truncate">
            {fmt(data.totalSavedPaise)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400 truncate">Excluded from spendable</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateMoney('sips')}
          className="text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 hover:border-slate-300 dark:hover:border-slate-700 transition"
        >
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Invested</p>
          <p className="mt-1.5 text-xl font-bold font-money text-slate-900 dark:text-white truncate">
            {fmt(data.totalInvestedCurrentPaise)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400 truncate">
            {data.totalInvestedContributedPaise > 0 ? (
              <span className="text-emerald-600 dark:text-emerald-400">
                Cost {fmt(data.totalInvestedContributedPaise, true)}
              </span>
            ) : (
              'No investments yet'
            )}
          </p>
        </button>
      </div>

      {/* 3. Month Summary + EMI Load + Budgets */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* This Month Pulse & EMI Load */}
        <section className="lg:col-span-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">This Month</h2>
            <button
              type="button"
              onClick={() => onNavigateMore('reports')}
              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-0.5 hover:underline"
            >
              <span>Reports</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Income</p>
              <p className="mt-1 text-base font-bold font-money text-emerald-600 dark:text-emerald-400">
                {fmt(data.monthSummary.incomePaise, true)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Spending</p>
              <p
                data-testid="monthly-spending-value"
                className="mt-1 text-base font-bold font-money text-slate-900 dark:text-white"
              >
                {fmt(data.monthSummary.spendingPaise)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Savings rate</p>
              <p className="mt-1 text-base font-bold font-money text-slate-900 dark:text-white">
                {hidden ? '••%' : `${savingsRatePct}%`}
              </p>
            </div>
          </div>

          <div className="pt-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                EMI load this month
              </p>
              <p className="text-[11px] text-slate-400">Pending installments due this month</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateMoney('emis')}
              className="text-right group"
            >
              <span className="block text-base font-bold font-money text-amber-600 dark:text-amber-400 group-hover:underline">
                {fmt(data.emiLoadThisMonthPaise)}
              </span>
              <span className="text-[11px] text-slate-400">View plans</span>
            </button>
          </div>
        </section>

        {/* Budget Progress (Overall + Top 3 Categories) */}
        <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Budget Pace</h2>
            <button
              type="button"
              onClick={() => onNavigateMore('budgets')}
              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-0.5 hover:underline"
            >
              <span>Manage</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {overallBudget ? (
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between text-xs">
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  Overall Monthly Cap
                </span>
                <span className="font-money text-slate-600 dark:text-slate-300">
                  {fmt(overallBudget.spentPaise)} / {fmt(overallBudget.budget.amount_paise)} (
                  {Math.round(overallBudget.percentUsed)}%)
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    overallBudget.status === 'exceeded'
                      ? 'bg-rose-500'
                      : overallBudget.status === 'warning'
                      ? 'bg-amber-500'
                      : 'bg-emerald-500'
                  }`}
                  style={{ width: `${Math.min(100, overallBudget.percentUsed)}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="py-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-500">
                Set a monthly cap or category budgets to track your pace.
              </p>
              <button
                type="button"
                onClick={() => onNavigateMore('budgets')}
                className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition whitespace-nowrap"
              >
                Set Budget
              </button>
            </div>
          )}

          {topCategoryBudgets.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              {topCategoryBudgets.map((bp) => {
                const catName =
                  data.categoriesMap[bp.budget.category_id ?? '']?.name ?? 'Category';
                return (
                  <div key={bp.budget.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-1">
                      <span className="text-slate-700 dark:text-slate-200 truncate">
                        {catName}
                      </span>
                      <span className="font-money text-[11px] text-slate-500 shrink-0">
                        {Math.round(bp.percentUsed)}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          bp.status === 'exceeded'
                            ? 'bg-rose-500'
                            : bp.status === 'warning'
                            ? 'bg-amber-500'
                            : 'bg-slate-700 dark:bg-slate-400'
                        }`}
                        style={{ width: `${Math.min(100, bp.percentUsed)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* 4. Upcoming (Next 7 Days) + Recent Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Upcoming (Next 7 Days)
            </h2>
            <button
              type="button"
              onClick={() => onNavigateMore('upcoming')}
              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              See all
            </button>
          </div>

          {upcomingNext7.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">Nothing due in the next 7 days.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {upcomingNext7.map((item) => (
                <div
                  key={item.id}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {item.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {item.subtitle} ·{' '}
                      <span className={item.overdue ? 'text-rose-600 font-semibold' : ''}>
                        {item.overdue ? 'Overdue · ' : ''}
                        {formatDisplayDate(item.dueOn, data.today)}
                      </span>
                    </p>
                  </div>
                  <span className="text-sm font-semibold font-money text-slate-900 dark:text-white shrink-0">
                    {fmt(item.amountPaise)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recent Transactions
            </h2>
            <button
              type="button"
              onClick={onNavigateTransactions}
              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              See all
            </button>
          </div>

          {recentTxs.length === 0 ? (
            <div className="py-4 space-y-3">
              <p className="text-xs text-slate-500">
                No transactions recorded yet. Add your bank accounts or log your first expense to
                get started.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigateMoney('accounts')}
                  className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                >
                  Add Accounts
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAdd()}
                  className="min-h-[40px] px-3.5 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold hover:bg-slate-800 dark:hover:bg-emerald-500 transition"
                >
                  Log Transaction
                </button>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentTxs.map((tx) => {
                const acc = data.accountsMap[tx.account_id];
                const toAcc = tx.to_account_id ? data.accountsMap[tx.to_account_id] : null;
                const cat = tx.category_id ? data.categoriesMap[tx.category_id] : null;
                const isCredit = tx.type === 'income' || tx.type === 'refund';
                return (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() => onOpenAdd({ editTx: tx })}
                    className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 -mx-2 px-2 rounded-xl transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${
                          tx.type === 'transfer'
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            : isCredit
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {isCredit ? (
                          <ArrowDownLeft className="h-4 w-4" />
                        ) : (
                          <ArrowUpRight className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                          {tx.merchant || cat?.name || (tx.type === 'transfer' ? 'Transfer' : 'Entry')}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {tx.type === 'transfer'
                            ? `${acc?.name ?? ''} → ${toAcc?.name ?? ''}`
                            : `${cat?.name ?? 'Uncategorized'} · ${acc?.name ?? ''}`}
                          {' · '}
                          {formatDisplayDate(tx.occurred_on, data.today)}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-sm font-semibold font-money shrink-0 ${
                        isCredit
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : tx.type === 'transfer'
                          ? 'text-slate-500 dark:text-slate-400'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {tx.type === 'transfer'
                        ? fmt(tx.amount_paise)
                        : isCredit
                        ? `+${fmt(tx.amount_paise)}`
                        : `−${fmt(tx.amount_paise)}`}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
