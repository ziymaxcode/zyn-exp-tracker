import { Eye, EyeOff, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { saveAccount, toggleAccountHidden } from '../../data/repos';
import { formatINR, maskAmount, toPaise } from '../../domain/money';
import type { AccountType } from '../../domain/types';
import type { LedgerData } from '../../hooks/useLedgerData';

export function AccountsView({
  data,
  hidden,
  onViewTransactions,
}: {
  data: LedgerData;
  hidden: boolean;
  onViewTransactions: (accountId: string) => void;
}) {
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('bank');
  const [openingStr, setOpeningStr] = useState('');
  const [last4, setLast4] = useState('');
  const [limitStr, setLimitStr] = useState('');
  const [stmtDay, setStmtDay] = useState('15');
  const [dueDay, setDueDay] = useState('5');

  const revealBriefly = (id: string) => {
    setRevealedIds((prev) => ({ ...prev, [id]: true }));
    window.setTimeout(() => {
      setRevealedIds((prev) => ({ ...prev, [id]: false }));
    }, 5000);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('Account name is required');
      return;
    }
    const rawOpening = toPaise(openingStr);
    const openingPaise =
      (type === 'credit_card' || type === 'pay_later') && rawOpening > 0
        ? -rawOpening
        : rawOpening;

    await saveAccount({
      name: name.trim(),
      type,
      opening_balance_paise: openingPaise,
      include_in_spendable: ['cash', 'bank', 'wallet'].includes(type),
      last4: last4.trim() || undefined,
      credit_limit_paise: type === 'credit_card' ? toPaise(limitStr) : undefined,
      statement_day: type === 'credit_card' ? parseInt(stmtDay, 10) || 15 : undefined,
      due_day: type === 'credit_card' ? parseInt(dueDay, 10) || 5 : undefined,
    });
    toast.success(`Added ${name.trim()}`);
    setName('');
    setOpeningStr('');
    setLast4('');
    setLimitStr('');
    setShowAdd(false);
  };

  const groups: Array<{ title: string; types: AccountType[] }> = [
    { title: 'Spendable (Cash, Bank & UPI)', types: ['bank', 'wallet', 'cash'] },
    { title: 'Savings Vaults (Excluded from Spendable)', types: ['savings'] },
    { title: 'Credit Cards & Pay-Later', types: ['credit_card', 'pay_later'] },
    { title: 'Investments', types: ['investment'] },
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">All Accounts</h2>
          <p className="text-xs text-slate-500">Balances are derived live from your transactions</p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="min-h-[42px] px-3.5 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add Account</span>
        </button>
      </div>

      {showAdd && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Account Name</label>
              <input
                type="text"
                required
                placeholder="e.g. ICICI Coral, Paytm Wallet"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as AccountType)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm"
              >
                <option value="bank">Bank Account</option>
                <option value="wallet">UPI / Wallet</option>
                <option value="cash">Cash</option>
                <option value="savings">Savings Vault</option>
                <option value="credit_card">Credit Card</option>
                <option value="pay_later">Pay-Later Provider</option>
                <option value="investment">Investment Account</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">
                {type === 'credit_card' || type === 'pay_later' ? 'Already Owed (₹)' : 'Opening Balance (₹)'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="0"
                value={openingStr}
                onChange={(e) => setOpeningStr(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm font-money"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Last 4 digits (optional)</label>
              <input
                type="text"
                maxLength={4}
                placeholder="4821"
                value={last4}
                onChange={(e) => setLast4(e.target.value.replace(/\D/g, ''))}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm font-money"
              />
            </div>
            {type === 'credit_card' && (
              <>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Credit Limit (₹)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="100000"
                    value={limitStr}
                    onChange={(e) => setLimitStr(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm font-money"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Statement Day</label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={stmtDay}
                    onChange={(e) => setStmtDay(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm font-money"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Due Day</label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={dueDay}
                    onChange={(e) => setDueDay(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm font-money"
                  />
                </div>
              </>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[40px] px-4 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold"
            >
              Save Account
            </button>
          </div>
        </form>
      )}

      <div className="space-y-4">
        {groups.map((grp) => {
          const accs = data.accounts.filter((a) => !a.archived && grp.types.includes(a.type));
          if (accs.length === 0) return null;
          return (
            <section
              key={grp.title}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden"
            >
              <div className="px-4 py-2.5 bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                {grp.title}
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {accs.map((acc) => {
                  const bal = data.balances[acc.id] ?? 0;
                  const isHidden = (hidden || acc.hidden_balance) && !revealedIds[acc.id];
                  const isLiability = acc.type === 'credit_card' || acc.type === 'pay_later';

                  return (
                    <div
                      key={acc.id}
                      className="px-4 py-3.5 flex items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => onViewTransactions(acc.id)}
                        className="text-left min-w-0 flex-1"
                      >
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {acc.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {acc.type.replace('_', ' ')}
                          {acc.last4 ? ` · •••• ${acc.last4}` : ''}
                        </p>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (isHidden) revealBriefly(acc.id);
                            else onViewTransactions(acc.id);
                          }}
                          className={`text-right font-money font-bold text-sm ${
                            isLiability && bal < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-900 dark:text-white'
                          }`}
                          title={isHidden ? 'Tap to reveal for 5 seconds' : undefined}
                        >
                          {isLiability
                            ? maskAmount(formatINR(Math.max(0, -bal)), isHidden) + (isHidden ? '' : ' owed')
                            : maskAmount(formatINR(bal), isHidden)}
                        </button>
                        <button
                          type="button"
                          aria-label={acc.hidden_balance ? `Always show ${acc.name}` : `Hide ${acc.name} balance`}
                          onClick={() => void toggleAccountHidden(acc.id)}
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          {acc.hidden_balance ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
