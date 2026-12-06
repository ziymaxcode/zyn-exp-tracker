import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { TransactionFilterPreset } from '../../App';
import { computePeriodSummary, isCountableTransaction } from '../../domain/balances';
import {
  addMonthsClampedYMD,
  endOfMonthYMD,
  formatMonthLabel,
  parseYMD,
  startOfMonthYMD,
} from '../../domain/dates';
import { formatINR, maskAmount } from '../../domain/money';
import type { LedgerData } from '../../hooks/useLedgerData';

type PeriodKey = 'this_month' | 'last_month' | '3m' | '6m' | 'fy';

const PIE_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4', '#14b8a6', '#94a3b8'];

export function ReportsScreen({
  data,
  hidden,
  onDrillToTransactions,
}: {
  data: LedgerData;
  hidden: boolean;
  onDrillToTransactions: (preset: TransactionFilterPreset) => void;
}) {
  const [period, setPeriod] = useState<PeriodKey>('this_month');
  const fmt = (paise: number) => maskAmount(formatINR(paise), hidden);

  const range = useMemo(() => {
    const today = data.today;
    if (period === 'this_month') {
      return { start: startOfMonthYMD(today), end: today, label: 'This Month' };
    }
    if (period === 'last_month') {
      const prev = addMonthsClampedYMD(today, -1, 1);
      return { start: startOfMonthYMD(prev), end: endOfMonthYMD(prev), label: 'Last Month' };
    }
    if (period === '3m') {
      return { start: startOfMonthYMD(addMonthsClampedYMD(today, -2, 1)), end: today, label: 'Last 3 Months' };
    }
    if (period === '6m') {
      return { start: startOfMonthYMD(addMonthsClampedYMD(today, -5, 1)), end: today, label: 'Last 6 Months' };
    }
    // Indian Financial Year: April 1 to March 31
    const { year, month } = parseYMD(today);
    const fyStartYear = month >= 4 ? year : year - 1;
    return {
      start: `${fyStartYear}-04-01`,
      end: `${fyStartYear + 1}-03-31`,
      label: `FY ${fyStartYear}–${String(fyStartYear + 1).slice(2)}`,
    };
  }, [period, data.today]);

  const summary = useMemo(
    () => computePeriodSummary(data.transactions, range.start, range.end),
    [data.transactions, range]
  );

  // Category Donut data (rolled up to parent category)
  const categoryData = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const [catId, amount] of Object.entries(summary.byCategory)) {
      if (amount <= 0) continue;
      const cat = data.categoriesMap[catId];
      const topId = cat?.parent_id ?? catId;
      totals[topId] = (totals[topId] ?? 0) + amount;
    }
    return Object.entries(totals)
      .map(([id, paise]) => ({
        id,
        name: data.categoriesMap[id]?.name ?? 'Others',
        value: Math.round(paise / 100),
        paise,
      }))
      .sort((a, b) => b.paise - a.paise);
  }, [summary.byCategory, data.categoriesMap]);

  // Top merchants, payment methods, card-wise spend
  const { topMerchants, paymentSplit, cardSpend } = useMemo(() => {
    const merch: Record<string, number> = {};
    const methods: Record<string, number> = {};
    const cards: Record<string, number> = {};

    for (const tx of data.transactions) {
      if (!isCountableTransaction(tx)) continue;
      if (tx.occurred_on < range.start || tx.occurred_on > range.end) continue;
      if (tx.type !== 'expense' && tx.type !== 'refund') continue;
      const delta = tx.type === 'expense' ? tx.amount_paise : -tx.amount_paise;

      const mName = tx.merchant || 'Unnamed';
      merch[mName] = (merch[mName] ?? 0) + delta;

      const pm = tx.payment_method ?? 'other';
      methods[pm] = (methods[pm] ?? 0) + delta;

      const acc = data.accountsMap[tx.account_id];
      if (acc?.type === 'credit_card') {
        cards[acc.id] = (cards[acc.id] ?? 0) + delta;
      }
    }

    return {
      topMerchants: Object.entries(merch)
        .filter(([, p]) => p > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6),
      paymentSplit: Object.entries(methods)
        .filter(([, p]) => p > 0)
        .sort((a, b) => b[1] - a[1]),
      cardSpend: Object.entries(cards)
        .filter(([, p]) => p > 0)
        .map(([id, p]) => ({ id, name: data.accountsMap[id]?.name ?? 'Card', paise: p }))
        .sort((a, b) => b.paise - a.paise),
    };
  }, [data.transactions, data.accountsMap, range]);

  const barData = data.sixMonthTrend.map((pt) => ({
    month: formatMonthLabel(pt.month).split(' ')[0],
    Income: Math.round(pt.incomePaise / 100),
    Spending: Math.round(pt.spendingPaise / 100),
  }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl lg:text-2xl font-bold text-slate-900 dark:text-white">
            Reports & Analytics
          </h1>
          <p className="text-xs text-slate-500">
            {range.label} · Transfers, card bills, and SIPs are never counted as spending
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 overflow-x-auto no-scrollbar">
          {(
            [
              ['this_month', 'This mo'],
              ['last_month', 'Last mo'],
              ['3m', '3M'],
              ['6m', '6M'],
              ['fy', 'Indian FY'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setPeriod(k)}
              className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                period === k
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Period Summary KPIs */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
          <p className="text-xs text-slate-500">Income</p>
          <p className="mt-1 text-lg sm:text-xl font-bold font-money text-emerald-600 dark:text-emerald-400">
            {fmt(summary.incomePaise)}
          </p>
        </div>
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
          <p className="text-xs text-slate-500">Net Spending</p>
          <p className="mt-1 text-lg sm:text-xl font-bold font-money text-slate-900 dark:text-white">
            {fmt(summary.spendingPaise)}
          </p>
        </div>
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
          <p className="text-xs text-slate-500">Savings Rate</p>
          <p className="mt-1 text-lg sm:text-xl font-bold font-money text-slate-900 dark:text-white">
            {hidden ? '••%' : `${Math.round(summary.savingsRate * 100)}%`}
          </p>
        </div>
      </div>

      {/* Main Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Category Donut (Tap to drill down) */}
        <section className="lg:col-span-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Spending by Category
            </h2>
            <p className="text-xs text-slate-500">Tap any slice or row to inspect transactions</p>
          </div>

          {categoryData.length === 0 ? (
            <p className="text-xs text-slate-500 py-10 text-center">No spending in this period.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categoryData}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={52}
                      outerRadius={82}
                      paddingAngle={2}
                      isAnimationActive={false}
                      onClick={(_entry, idx) => {
                        const target = categoryData[idx];
                        if (target) onDrillToTransactions({ categoryId: target.id });
                      }}
                    >
                      {categoryData.map((entry, idx) => (
                        <Cell
                          key={entry.id}
                          fill={PIE_COLORS[idx % PIE_COLORS.length]}
                          className="cursor-pointer"
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(v) => formatINR(Math.round(Number(v ?? 0) * 100))}
                      contentStyle={{ fontSize: 12, borderRadius: 10 }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="space-y-1.5">
                {categoryData.slice(0, 6).map((cat, idx) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => onDrillToTransactions({ categoryId: cat.id })}
                    className="w-full flex items-center justify-between gap-2 py-1.5 px-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/50 text-xs transition"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2.5 w-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                      />
                      <span className="truncate text-slate-700 dark:text-slate-200">{cat.name}</span>
                    </span>
                    <span className="font-money font-semibold text-slate-900 dark:text-white shrink-0">
                      {fmt(cat.paise)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* 6-Month Income vs Spending Bar Chart */}
        <section className="lg:col-span-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Income vs Spending (6 Months)
            </h2>
            <p className="text-xs text-slate-500">Monthly cash flow comparison in ₹</p>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={barData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <XAxis dataKey="month" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                />
                <Tooltip
                  formatter={(v) => formatINR(Math.round(Number(v ?? 0) * 100))}
                  contentStyle={{ fontSize: 12, borderRadius: 10 }}
                />
                <Bar dataKey="Income" fill="#10b981" radius={[6, 6, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="Spending" fill="#6366f1" radius={[6, 6, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Bottom Breakdowns: Top Merchants, Payment Method, Card-wise Spend */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Top Merchants</h3>
          {topMerchants.length === 0 ? (
            <p className="text-xs text-slate-500">No merchant spend yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {topMerchants.map(([name, paise]) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => onDrillToTransactions({ search: name })}
                  className="w-full py-2 flex items-center justify-between text-xs hover:text-emerald-600"
                >
                  <span className="truncate pr-2 text-slate-700 dark:text-slate-200">{name}</span>
                  <span className="font-money font-semibold text-slate-900 dark:text-white">
                    {fmt(paise)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Payment Methods</h3>
          {paymentSplit.length === 0 ? (
            <p className="text-xs text-slate-500">No payment activity in this period.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {paymentSplit.map(([method, paise]) => (
                <div key={method} className="py-2 flex items-center justify-between text-xs">
                  <span className="uppercase font-medium text-slate-600 dark:text-slate-300">
                    {method}
                  </span>
                  <span className="font-money font-semibold text-slate-900 dark:text-white">
                    {fmt(paise)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Card-wise Spend</h3>
          {cardSpend.length === 0 ? (
            <p className="text-xs text-slate-500">No credit card spend in this period.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {cardSpend.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onDrillToTransactions({ accountId: c.id })}
                  className="w-full py-2 flex items-center justify-between text-xs hover:text-emerald-600"
                >
                  <span className="text-slate-700 dark:text-slate-200">{c.name}</span>
                  <span className="font-money font-semibold text-slate-900 dark:text-white">
                    {fmt(c.paise)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
