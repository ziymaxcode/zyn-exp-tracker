import { Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type { AddTransactionPrefill } from '../../components/AddTransactionSheet';
import { saveGoal } from '../../data/repos';
import { diffDaysYMD } from '../../domain/dates';
import { formatINR, maskAmount, toPaise } from '../../domain/money';
import type { LedgerData } from '../../hooks/useLedgerData';

export function SavingsView({
  data,
  hidden,
  onOpenTransfer,
}: {
  data: LedgerData;
  hidden: boolean;
  onOpenTransfer: (prefill: AddTransactionPrefill) => void;
}) {
  const [showGoalForm, setShowGoalForm] = useState(false);
  const [goalName, setGoalName] = useState('');
  const [targetStr, setTargetStr] = useState('');
  const [allocStr, setAllocStr] = useState('');
  const [targetDate, setTargetDate] = useState('');

  const fmt = (paise: number) => maskAmount(formatINR(paise), hidden);
  const savingsAccounts = data.accounts.filter((a) => !a.archived && a.type === 'savings');
  const bankAcc = data.accounts.find((a) => !a.archived && a.type === 'bank');

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetPaise = toPaise(targetStr);
    if (!goalName.trim() || targetPaise <= 0) {
      toast.error('Enter goal name and target amount');
      return;
    }
    await saveGoal({
      name: goalName.trim(),
      targetPaise,
      allocatedPaise: toPaise(allocStr),
      targetDate: targetDate || null,
      linkedAccountId: savingsAccounts[0]?.id ?? null,
    });
    toast.success(`Goal "${goalName.trim()}" saved`);
    setGoalName('');
    setTargetStr('');
    setAllocStr('');
    setTargetDate('');
    setShowGoalForm(false);
  };

  return (
    <div className="space-y-5">
      {/* Savings Vaults */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total Protected Savings
            </p>
            <p className="mt-1 text-2xl font-bold font-money text-emerald-600 dark:text-emerald-400">
              {fmt(data.totalSavedPaise)}
            </p>
            <p className="mt-0.5 text-xs text-slate-400">
              Never counted inside Spendable or Safe-to-Spend
            </p>
          </div>
          {savingsAccounts[0] && bankAcc && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onOpenTransfer({
                    type: 'transfer',
                    accountId: bankAcc.id,
                    toAccountId: savingsAccounts[0].id,
                    merchant: 'Savings Vault Deposit',
                    note: 'Planned deposit',
                  })
                }
                className="min-h-[42px] px-3.5 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold whitespace-nowrap"
              >
                Deposit
              </button>
              <button
                type="button"
                onClick={() =>
                  onOpenTransfer({
                    type: 'transfer',
                    accountId: savingsAccounts[0].id,
                    toAccountId: bankAcc.id,
                    merchant: 'Savings Withdrawal',
                    note: 'Reason: Planned / Emergency',
                  })
                }
                className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
              >
                Withdraw
              </button>
            </div>
          )}
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
          {savingsAccounts.length === 0 ? (
            <p className="pt-3 text-xs text-slate-500">
              No savings vault accounts yet. Add a Savings Vault from the Accounts tab to keep
              protected savings separate from spendable balances.
            </p>
          ) : (
            savingsAccounts.map((acc) => (
              <div key={acc.id} className="py-2.5 flex items-center justify-between text-sm">
                <span className="font-medium text-slate-800 dark:text-slate-100">{acc.name}</span>
                <span className="font-money font-bold text-slate-900 dark:text-white">
                  {fmt(data.balances[acc.id] ?? 0)}
                </span>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Goals */}
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">Savings Goals</h2>
        <button
          type="button"
          onClick={() => setShowGoalForm((v) => !v)}
          className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New Goal</span>
        </button>
      </div>

      {showGoalForm && (
        <form
          onSubmit={(e) => void handleSaveGoal(e)}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 grid grid-cols-1 sm:grid-cols-4 gap-3"
        >
          <input
            type="text"
            required
            placeholder="Goal name"
            value={goalName}
            onChange={(e) => setGoalName(e.target.value)}
            className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm"
          />
          <input
            type="text"
            inputMode="decimal"
            required
            placeholder="Target ₹"
            value={targetStr}
            onChange={(e) => setTargetStr(e.target.value)}
            className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm font-money"
          />
          <input
            type="text"
            inputMode="decimal"
            placeholder="Allocated so far ₹"
            value={allocStr}
            onChange={(e) => setAllocStr(e.target.value)}
            className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm font-money"
          />
          <div className="flex gap-2">
            <input
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="flex-1 min-w-0 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 text-xs"
            />
            <button
              type="submit"
              className="min-h-[42px] px-4 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold"
            >
              Add
            </button>
          </div>
        </form>
      )}

      {data.goals.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">No savings goals yet</p>
          <p className="text-xs text-slate-500 mt-1">
            Create a goal to track target amounts, allocations, and required monthly savings pace.
          </p>
        </div>
      ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {data.goals.map((goal) => {
          const pct = goal.target_paise > 0 ? Math.min(100, (goal.allocated_paise / goal.target_paise) * 100) : 0;
          const remaining = Math.max(0, goal.target_paise - goal.allocated_paise);
          let paceLabel: string | null = null;
          if (goal.target_date && remaining > 0) {
            const monthsLeft = Math.max(1, Math.ceil(diffDaysYMD(data.today, goal.target_date) / 30));
            paceLabel = `Needs ${fmt(Math.ceil(remaining / monthsLeft))}/month`;
          }

          return (
            <article
              key={goal.id}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">{goal.name}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {paceLabel ?? (remaining === 0 ? 'Goal achieved' : 'Flexible date')}
                  </p>
                </div>
                <span className="text-xs font-money font-semibold text-emerald-600 dark:text-emerald-400">
                  {Math.round(pct)}%
                </span>
              </div>

              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-500"
                  style={{ width: `${pct}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                <span className="font-money font-semibold">
                  {fmt(goal.allocated_paise)} / {fmt(goal.target_paise)}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await saveGoal({
                      id: goal.id,
                      name: goal.name,
                      targetPaise: goal.target_paise,
                      targetDate: goal.target_date,
                      linkedAccountId: goal.linked_account_id,
                      allocatedPaise: Math.min(goal.target_paise, goal.allocated_paise + 500000),
                    });
                    toast.success(`Allocated +₹5,000 to ${goal.name}`);
                  }}
                  className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline"
                >
                  +₹5k allocate
                </button>
              </div>
            </article>
          );
        })}
      </div>
      )}
    </div>
  );
}
