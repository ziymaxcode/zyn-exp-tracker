import { Copy, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import {
  copyBudgetsFromPreviousMonth,
  saveBudget,
  saveRecurringRule,
  updateSettings,
} from '../../data/repos';
import { addMonthsClampedYMD, formatMonthLabel } from '../../domain/dates';
import { formatINR, maskAmount, toPaise } from '../../domain/money';
import type { Frequency } from '../../domain/types';
import type { LedgerData } from '../../hooks/useLedgerData';

export function BudgetsRecurringScreen({
  data,
  hidden,
}: {
  data: LedgerData;
  hidden: boolean;
}) {
  const [catId, setCatId] = useState<string>('overall');
  const [capStr, setCapStr] = useState('');

  const [recTitle, setRecTitle] = useState('');
  const [recType, setRecType] = useState<'expense' | 'income'>('expense');
  const [recAmtStr, setRecAmtStr] = useState('');
  const [recFreq, setRecFreq] = useState<Frequency>('monthly');
  const [recDay, setRecDay] = useState('5');
  const [recAccId, setRecAccId] = useState(
    data.accounts.find((a) => !a.archived && a.type === 'bank')?.id ?? data.accounts[0]?.id ?? ''
  );

  const fmt = (paise: number) => maskAmount(formatINR(paise), hidden);

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = toPaise(capStr);
    if (amt <= 0) return;
    await saveBudget({
      categoryId: catId === 'overall' ? null : catId,
      month: data.budgetCycle.monthKey,
      amountPaise: amt,
    });
    toast.success('Budget saved');
    setCapStr('');
  };

  const handleCopyLastMonth = async () => {
    const prevMonth = addMonthsClampedYMD(data.budgetCycle.monthKey, -1, 1);
    const copied = await copyBudgetsFromPreviousMonth(prevMonth, data.budgetCycle.monthKey);
    if (copied > 0) toast.success(`Copied ${copied} budgets from ${formatMonthLabel(prevMonth)}`);
    else toast.info('No budgets found in previous month');
  };

  const handleSaveRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = toPaise(recAmtStr);
    if (!recTitle.trim() || amt <= 0 || !recAccId) return;
    await saveRecurringRule({
      title: recTitle.trim(),
      type: recType,
      amountPaise: amt,
      accountId: recAccId,
      frequency: recFreq,
      dayOfMonth: parseInt(recDay, 10) || 1,
      startOn: data.today,
    });
    toast.success(`Recurring rule "${recTitle.trim()}" added`);
    setRecTitle('');
    setRecAmtStr('');
  };

  const expenseCategories = data.categories.filter(
    (c) => c.kind === 'expense' && c.parent_id === null && !c.is_system
  );

  return (
    <div className="space-y-6">
      {/* Budgets Section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl lg:text-2xl font-bold text-slate-900 dark:text-white">
              Monthly Budgets
            </h1>
            <p className="text-xs text-slate-500">
              Cycle: {data.budgetCycle.startDate} to {data.budgetCycle.endDate} (Salary day{' '}
              {data.settings.month_start_day})
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs text-slate-500 flex items-center gap-1.5">
              <span>Cycle start day</span>
              <input
                type="number"
                min={1}
                max={28}
                value={data.settings.month_start_day}
                onChange={(e) => {
                  const v = Math.min(28, Math.max(1, parseInt(e.target.value, 10) || 1));
                  void updateSettings({ month_start_day: v });
                }}
                className="w-14 min-h-[36px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-center font-money text-xs"
              />
            </label>
            <button
              type="button"
              onClick={() => void handleCopyLastMonth()}
              className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Copy last month</span>
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => void handleSaveBudget(e)}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center gap-2.5"
        >
          <select
            aria-label="Budget scope"
            value={catId}
            onChange={(e) => setCatId(e.target.value)}
            className="flex-1 min-w-[160px] min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm"
          >
            <option value="overall">Overall Monthly Cap</option>
            {expenseCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            inputMode="decimal"
            placeholder="Monthly limit (₹)"
            value={capStr}
            onChange={(e) => setCapStr(e.target.value)}
            className="w-40 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm font-money"
          />
          <button
            type="submit"
            className="min-h-[42px] px-4 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Set Cap</span>
          </button>
        </form>

        {data.budgetProgress.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 text-center">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">No budgets set yet</p>
            <p className="text-xs text-slate-500 mt-1">
              Add an overall monthly cap or category limit above to track spending pace.
            </p>
          </div>
        ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {data.budgetProgress.map((bp) => {
            const label = bp.budget.category_id
              ? data.categoriesMap[bp.budget.category_id]?.name ?? 'Category'
              : 'Overall Monthly Cap';
            const statusText =
              bp.status === 'exceeded'
                ? 'Exceeded'
                : bp.status === 'warning'
                ? 'Near limit (≥80%)'
                : 'On track';

            return (
              <article
                key={bp.budget.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2"
              >
                <div className="flex items-center justify-between text-sm">
                  <span className="font-semibold text-slate-900 dark:text-white">{label}</span>
                  <span
                    className={`text-xs font-semibold ${
                      bp.status === 'exceeded'
                        ? 'text-rose-600'
                        : bp.status === 'warning'
                        ? 'text-amber-600'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {statusText} · {Math.round(bp.percentUsed)}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      bp.status === 'exceeded'
                        ? 'bg-rose-500'
                        : bp.status === 'warning'
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                    }`}
                    style={{ width: `${Math.min(100, bp.percentUsed)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-money">Spent {fmt(bp.spentPaise)}</span>
                  <span className="font-money">Cap {fmt(bp.budget.amount_paise)}</span>
                </div>
              </article>
            );
          })}
        </div>
        )}
      </section>

      {/* Recurring Rules Section */}
      <section className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Recurring Rules</h2>
          <p className="text-xs text-slate-500">
            Rent, subscriptions, salary, and utilities materialized 60 days ahead
          </p>
        </div>

        <form
          onSubmit={(e) => void handleSaveRecurring(e)}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 grid grid-cols-1 sm:grid-cols-6 gap-2.5"
        >
          <input
            type="text"
            required
            placeholder="Title (e.g. Jio Fiber)"
            value={recTitle}
            onChange={(e) => setRecTitle(e.target.value)}
            className="sm:col-span-2 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm"
          />
          <select
            value={recType}
            onChange={(e) => setRecType(e.target.value as 'expense' | 'income')}
            className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 text-xs"
          >
            <option value="expense">Expense</option>
            <option value="income">Income</option>
          </select>
          <input
            type="text"
            inputMode="decimal"
            required
            placeholder="Amount ₹"
            value={recAmtStr}
            onChange={(e) => setRecAmtStr(e.target.value)}
            className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm font-money"
          />
          <select
            value={recAccId}
            onChange={(e) => setRecAccId(e.target.value)}
            className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 text-xs"
          >
            {data.accounts
              .filter((a) => !a.archived)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
          <div className="flex gap-1.5">
            <select
              aria-label="Frequency"
              value={recFreq}
              onChange={(e) => setRecFreq(e.target.value as Frequency)}
              className="flex-1 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 text-xs"
            >
              <option value="monthly">Monthly</option>
              <option value="weekly">Weekly</option>
              <option value="yearly">Yearly</option>
            </select>
            <input
              type="number"
              min={1}
              max={31}
              aria-label="Day of month"
              value={recDay}
              onChange={(e) => setRecDay(e.target.value)}
              className="w-12 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-1 text-center text-xs font-money"
            />
            <button
              type="submit"
              className="min-h-[42px] px-3 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold"
            >
              Add
            </button>
          </div>
        </form>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
          {data.recurringRules.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">
              No recurring rules added yet. Add monthly rent, salary, or subscriptions above.
            </p>
          ) : (
            data.recurringRules.map((rule) => (
              <div key={rule.id} className="px-4 py-3 flex items-center justify-between text-sm">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">{rule.title}</p>
                  <p className="text-xs text-slate-500">
                    {rule.frequency} · Day {rule.day_of_month ?? 1} ·{' '}
                    {data.accountsMap[rule.account_id]?.name ?? ''}
                  </p>
                </div>
                <span
                  className={`font-money font-bold ${
                    rule.type === 'income'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {rule.type === 'income' ? '+' : '−'}
                  {fmt(rule.amount_paise)}
                </span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
