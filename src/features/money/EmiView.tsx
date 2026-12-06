import { Check, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  addEmiLateFee,
  createEmiPlan,
  markEmiInstallmentPaid,
  rescheduleEmiInstallment,
} from '../../data/repos';
import { addMonthsClampedYMD, formatDisplayDate } from '../../domain/dates';
import { computeEmiRealCost, isInstallmentOverdue } from '../../domain/emi';
import { formatINR, maskAmount, toPaise } from '../../domain/money';
import type { LedgerData } from '../../hooks/useLedgerData';

const KNOWN_PROVIDERS = [
  'Snapmint',
  'Simpl',
  'LazyPay',
  'Amazon Pay Later',
  'Flipkart Pay Later',
  'ZestMoney',
  'Kissht',
];

export function EmiView({ data, hidden }: { data: LedgerData; hidden: boolean }) {
  const [filterStatus, setFilterStatus] = useState<'active' | 'completed'>('active');
  const [showCreate, setShowCreate] = useState(false);

  const [kind, setKind] = useState<'pay_later' | 'card_emi'>('pay_later');
  const [providerName, setProviderName] = useState('Snapmint');
  const [cardId, setCardId] = useState(
    data.accounts.find((a) => a.type === 'credit_card')?.id ?? ''
  );
  const [itemName, setItemName] = useState('');
  const [priceStr, setPriceStr] = useState('');
  const [downStr, setDownStr] = useState('');
  const [feeStr, setFeeStr] = useState('');
  const [months, setMonths] = useState('3');
  const [firstDueOn, setFirstDueOn] = useState(addMonthsClampedYMD(data.today, 1));
  const [payFromId, setPayFromId] = useState(
    data.accounts.find((a) => a.type === 'bank')?.id ?? data.settings.default_account_id ?? ''
  );
  const [categoryId, setCategoryId] = useState('cat-shopping');

  const fmt = (paise: number) => maskAmount(formatINR(paise), hidden);

  const providerSummary = useMemo(() => {
    const totals: Record<string, { name: string; remainingPaise: number }> = {};
    for (const plan of data.emiPlans) {
      if (plan.status !== 'active') continue;
      const pending = data.emiInstallments
        .filter((i) => i.plan_id === plan.id && i.status === 'pending')
        .reduce((s, i) => s + i.amount_paise, 0);
      if (pending <= 0) continue;
      const pName = data.accountsMap[plan.provider_account_id]?.name ?? 'Provider';
      if (!totals[plan.provider_account_id]) {
        totals[plan.provider_account_id] = { name: pName, remainingPaise: 0 };
      }
      totals[plan.provider_account_id].remainingPaise += pending;
    }
    return Object.values(totals);
  }, [data.emiPlans, data.emiInstallments, data.accountsMap]);

  const plans = data.emiPlans.filter((p) => p.status === filterStatus);
  const cards = data.accounts.filter((a) => !a.archived && a.type === 'credit_card');
  const spendableAccounts = data.accounts.filter((a) => !a.archived && a.include_in_spendable);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const itemPricePaise = toPaise(priceStr);
    if (!itemName.trim() || itemPricePaise <= 0) {
      toast.error('Enter an item name and valid price');
      return;
    }
    try {
      await createEmiPlan({
        kind,
        providerAccountId: kind === 'card_emi' ? cardId : undefined,
        providerName: kind === 'pay_later' ? providerName : undefined,
        itemName: itemName.trim(),
        categoryId,
        itemPricePaise,
        downPaymentPaise: toPaise(downStr),
        feePaise: toPaise(feeStr),
        installmentsCount: Math.max(1, parseInt(months, 10) || 3),
        firstDueOn,
        payFromAccountId: payFromId || null,
        purchaseOn: data.today,
      });
      toast.success(`Created EMI plan for ${itemName.trim()}`);
      setItemName('');
      setPriceStr('');
      setDownStr('');
      setFeeStr('');
      setShowCreate(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not create EMI plan');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">EMIs & Pay-Later</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {providerSummary.length > 0
              ? providerSummary.map((p) => `${p.name} ${fmt(p.remainingPaise)}`).join(' · ')
              : 'No pending pay-later balances'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            {(['active', 'completed'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilterStatus(st)}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-medium capitalize ${
                  filterStatus === st
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="min-h-[42px] px-3.5 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New EMI</span>
          </button>
        </div>
      </div>

      {/* Fast Create EMI Form */}
      {showCreate && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3"
        >
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 max-w-xs">
            {(
              [
                ['pay_later', 'Pay-Later'],
                ['card_emi', 'Card EMI'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={`min-h-[36px] rounded-lg text-xs font-semibold ${
                  kind === k
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Item Name</label>
              <input
                type="text"
                required
                placeholder="e.g. Nike Pegasus, iPhone"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm"
              />
            </div>

            {kind === 'pay_later' ? (
              <div>
                <label className="block text-xs text-slate-500 mb-1">Provider</label>
                <input
                  type="text"
                  list="emi-providers-list"
                  value={providerName}
                  onChange={(e) => setProviderName(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm"
                />
                <datalist id="emi-providers-list">
                  {KNOWN_PROVIDERS.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              </div>
            ) : (
              <div>
                <label className="block text-xs text-slate-500 mb-1">Credit Card</label>
                <select
                  value={cardId}
                  onChange={(e) => setCardId(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm"
                >
                  {cards.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs text-slate-500 mb-1">Sticker Price (₹)</label>
              <input
                type="text"
                inputMode="decimal"
                required
                placeholder="6000"
                value={priceStr}
                onChange={(e) => setPriceStr(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm font-money"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Down Payment (₹)</label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="0"
                value={downStr}
                onChange={(e) => setDownStr(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm font-money"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Total Fees / GST (₹)</label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="0"
                value={feeStr}
                onChange={(e) => setFeeStr(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm font-money"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Installments</label>
              <input
                type="number"
                min={1}
                max={36}
                value={months}
                onChange={(e) => setMonths(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm font-money"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">First Due Date</label>
              <input
                type="date"
                value={firstDueOn}
                onChange={(e) => setFirstDueOn(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Pay From</label>
              <select
                value={payFromId}
                onChange={(e) => setPayFromId(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 text-xs"
              >
                {spendableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <select
              aria-label="EMI category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 text-xs"
            >
              {data.categories
                .filter((c) => c.kind === 'expense' && !c.is_system)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold"
              >
                Create Plan
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Plans List */}
      {plans.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            No {filterStatus} EMI plans
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {plans.map((plan) => {
            const insts = data.emiInstallments
              .filter((i) => i.plan_id === plan.id)
              .sort((a, b) => a.seq - b.seq);
            const provider = data.accountsMap[plan.provider_account_id]?.name ?? 'Provider';
            const remainingCount = insts.filter((i) => i.status === 'pending').length;
            const remainingPaise = insts
              .filter((i) => i.status === 'pending')
              .reduce((s, i) => s + i.amount_paise, 0);
            const realCost = computeEmiRealCost(plan, insts);

            return (
              <article
                key={plan.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      {plan.item_name}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {provider} · {plan.kind === 'card_emi' ? 'Card EMI' : 'Pay-Later'} ·{' '}
                      {remainingCount} of {plan.installments_count} left
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-base font-bold font-money text-slate-900 dark:text-white">
                      {fmt(remainingPaise)} left
                    </p>
                    <p
                      className={`text-xs font-semibold ${
                        realCost.isTrulyNoCost
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {realCost.badgeText}
                    </p>
                  </div>
                </div>

                {/* Installment Schedule */}
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
                  {insts.map((inst) => {
                    const overdue = isInstallmentOverdue(inst, data.today);
                    return (
                      <div
                        key={inst.id}
                        className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-slate-800 dark:text-slate-100">
                            Installment #{inst.seq}
                          </span>
                          <span className="text-slate-400"> · </span>
                          <span className={overdue ? 'text-rose-600 font-semibold' : 'text-slate-500'}>
                            {overdue ? 'Overdue · ' : ''}
                            {formatDisplayDate(inst.due_on, data.today)}
                          </span>
                          {inst.late_fee_paise > 0 && (
                            <span className="text-rose-600">
                              {' '}
                              · Late fee {fmt(inst.late_fee_paise)}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="font-money font-semibold text-slate-900 dark:text-white">
                            {fmt(inst.amount_paise)}
                          </span>
                          {inst.status === 'paid' ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold inline-flex items-center gap-1">
                              <Check className="h-3.5 w-3.5" />
                              Paid
                            </span>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  await markEmiInstallmentPaid(
                                    inst.id,
                                    plan.pay_from_account_id ?? payFromId
                                  );
                                  toast.success(`Installment #${inst.seq} marked paid`);
                                }}
                                className="min-h-[36px] px-3 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white font-semibold hover:bg-slate-800"
                              >
                                Mark paid
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const nextDate = addMonthsClampedYMD(inst.due_on, 1);
                                  await rescheduleEmiInstallment(inst.id, nextDate);
                                  toast.success(`Moved #${inst.seq} to ${nextDate}`);
                                }}
                                className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                              >
                                +1 mo
                              </button>
                              {overdue && payFromId && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await addEmiLateFee(inst.id, 15000, payFromId);
                                    toast.warning('Added ₹150 late fee expense');
                                  }}
                                  className="min-h-[36px] px-2.5 rounded-lg text-rose-600 border border-rose-200 dark:border-rose-900"
                                >
                                  +₹150 fee
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
