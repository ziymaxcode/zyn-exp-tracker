import { Pause, Play, Plus, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type { AddTransactionPrefill } from '../../components/AddTransactionSheet';
import {
  recordInvestmentValuation,
  saveSipPlan,
  stepUpSipPlan,
  updateSipStatus,
} from '../../data/repos';
import { formatINR, maskAmount, toPaise } from '../../domain/money';
import type { LedgerData } from '../../hooks/useLedgerData';

export function SipsView({
  data,
  hidden,
  onOpenTopUp,
}: {
  data: LedgerData;
  hidden: boolean;
  onOpenTopUp: (prefill: AddTransactionPrefill) => void;
}) {
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [platform, setPlatform] = useState('Groww');
  const [amountStr, setAmountStr] = useState('');
  const [debitDay, setDebitDay] = useState('10');
  const [fromAccId, setFromAccId] = useState(
    data.accounts.find((a) => !a.archived && a.type === 'bank')?.id ??
      data.accounts.find((a) => !a.archived && a.include_in_spendable)?.id ??
      ''
  );

  const [valInput, setValInput] = useState('');
  const [stepUpId, setStepUpId] = useState<string | null>(null);
  const [stepUpStr, setStepUpStr] = useState('');

  const fmt = (paise: number) => maskAmount(formatINR(paise), hidden);
  const invAccount = data.accounts.find((a) => !a.archived && a.type === 'investment');
  const bankAccounts = data.accounts.filter((a) => !a.archived && a.include_in_spendable);
  const effectiveFromAccId = bankAccounts.some((a) => a.id === fromAccId)
    ? fromAccId
    : bankAccounts[0]?.id ?? '';

  const totalInvested = data.totalInvestedContributedPaise;
  const currentVal = data.totalInvestedCurrentPaise;
  const gainPaise = currentVal - totalInvested;
  const gainPct = totalInvested > 0 ? (gainPaise / totalInvested) * 100 : 0;

  const handleCreateSip = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = toPaise(amountStr);
    if (!name.trim() || amt <= 0 || !effectiveFromAccId) {
      toast.error('Fill fund name, amount, and debit account');
      return;
    }
    await saveSipPlan({
      name: name.trim(),
      platform,
      fromAccountId: effectiveFromAccId,
      investmentAccountId: invAccount?.id,
      amountPaise: amt,
      debitDay: parseInt(debitDay, 10) || 10,
      startOn: data.today,
    });
    toast.success(`SIP "${name.trim()}" added`);
    setName('');
    setAmountStr('');
    setShowAdd(false);
  };

  const handleSaveValuation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invAccount) return;
    const valPaise = toPaise(valInput);
    if (valPaise <= 0) return;
    await recordInvestmentValuation(invAccount.id, valPaise, data.today);
    toast.success('Updated portfolio valuation');
    setValInput('');
  };

  return (
    <div className="space-y-5">
      {/* Portfolio Valuation Summary */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Current Portfolio Value (Manual)
            </p>
            <p className="mt-1 text-2xl font-bold font-money text-slate-900 dark:text-white">
              {fmt(currentVal)}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Contributed <span className="font-money font-semibold">{fmt(totalInvested)}</span> ·{' '}
              <span
                className={`font-money font-semibold ${
                  gainPaise >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {gainPaise >= 0 ? '+' : ''}
                {fmt(gainPaise)} ({gainPct.toFixed(1)}%)
              </span>
            </p>
          </div>

          <div className="flex items-center gap-2">
            {invAccount && effectiveFromAccId && (
              <button
                type="button"
                onClick={() =>
                  onOpenTopUp({
                    type: 'transfer',
                    accountId: effectiveFromAccId,
                    toAccountId: invAccount.id,
                    merchant: 'Lump-sum Investment Top-up',
                  })
                }
                className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
              >
                Lump-sum top-up
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="min-h-[42px] px-3.5 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add SIP</span>
            </button>
          </div>
        </div>

        {invAccount && (
          <form
            onSubmit={(e) => void handleSaveValuation(e)}
            className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2"
          >
            <input
              type="text"
              inputMode="decimal"
              aria-label="Update current valuation from SIP app"
              placeholder="Update current value from Groww/Coin (₹)"
              value={valInput}
              onChange={(e) => setValInput(e.target.value)}
              className="flex-1 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs font-money"
            />
            <button
              type="submit"
              className="min-h-[40px] px-3.5 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold whitespace-nowrap"
            >
              Update Value
            </button>
          </form>
        )}
      </section>

      {showAdd && (
        <form
          onSubmit={(e) => void handleCreateSip(e)}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Fund / SIP Name</label>
              <input
                type="text"
                required
                placeholder="e.g. Nifty Next 50 Index"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Platform</label>
              <input
                type="text"
                placeholder="Groww, Zerodha Coin"
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Monthly Amount (₹)</label>
              <input
                type="text"
                inputMode="decimal"
                required
                placeholder="5000"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm font-money"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Debit Day (1–31)</label>
              <input
                type="number"
                min={1}
                max={31}
                value={debitDay}
                onChange={(e) => setDebitDay(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm font-money"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Debit From Account</label>
              <select
                value={effectiveFromAccId}
                onChange={(e) => setFromAccId(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm"
              >
                {bankAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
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
              Save SIP
            </button>
          </div>
        </form>
      )}

      {/* SIP Plans List */}
      {data.sipPlans.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">No SIP plans yet</p>
          <p className="text-xs text-slate-500 mt-1">
            Add your recurring mutual fund SIPs to track monthly debit dates, step-ups, and returns.
          </p>
        </div>
      ) : (
      <div className="space-y-3">
        {data.sipPlans.map((sip) => {
          const fromBal = data.balances[sip.from_account_id] ?? 0;
          const lowBalance = sip.status === 'active' && fromBal < sip.amount_paise;
          const count = data.transactions.filter((t) => t.sip_plan_id === sip.id).length;

          return (
            <article
              key={sip.id}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">{sip.name}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {sip.platform ?? 'Mutual Fund'} · Day {sip.debit_day} ·{' '}
                    {data.accountsMap[sip.from_account_id]?.name ?? ''} · {count} logged ·{' '}
                    <span className="capitalize font-medium">{sip.status}</span>
                  </p>
                  {lowBalance && (
                    <p className="mt-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                      Low balance warning: debit account has {fmt(fromBal)}
                    </p>
                  )}
                </div>
                <div className="text-right">
                  <p className="text-base font-bold font-money text-slate-900 dark:text-white">
                    {fmt(sip.amount_paise)}/mo
                  </p>
                </div>
              </div>

              {stepUpId === sip.id ? (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="New monthly ₹"
                    value={stepUpStr}
                    onChange={(e) => setStepUpStr(e.target.value)}
                    className="flex-1 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs font-money"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const nextAmt = toPaise(stepUpStr);
                      if (nextAmt <= 0) return;
                      await stepUpSipPlan(sip.id, nextAmt, data.today);
                      toast.success(`Stepped up ${sip.name} to ${formatINR(nextAmt)}`);
                      setStepUpId(null);
                      setStepUpStr('');
                    }}
                    className="min-h-[38px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                  >
                    Apply
                  </button>
                  <button
                    type="button"
                    onClick={() => setStepUpId(null)}
                    className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setStepUpId(sip.id);
                      setStepUpStr(String(sip.amount_paise / 100));
                    }}
                    className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1"
                  >
                    <TrendingUp className="h-3.5 w-3.5" />
                    <span>Step-up</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const next = sip.status === 'active' ? 'paused' : 'active';
                      await updateSipStatus(sip.id, next);
                      toast.success(`SIP ${next}`);
                    }}
                    className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1"
                  >
                    {sip.status === 'active' ? (
                      <>
                        <Pause className="h-3.5 w-3.5" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        <span>Resume</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>
      )}
    </div>
  );
}
