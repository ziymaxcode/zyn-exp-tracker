import { X } from 'lucide-react';
import { updateSettings } from '../data/repos';
import { formatDisplayDate } from '../domain/dates';
import { formatINR, maskAmount } from '../domain/money';
import type { SafeToSpendBreakdown } from '../domain/safeToSpend';
import type { AppSettings, CardDueBasis, SafeToSpendHorizon } from '../domain/types';

interface SafeToSpendSheetProps {
  open: boolean;
  onClose: () => void;
  breakdown: SafeToSpendBreakdown;
  settings: AppSettings;
  hidden: boolean;
}

export function SafeToSpendSheet({
  open,
  onClose,
  breakdown,
  settings,
  hidden,
}: SafeToSpendSheetProps) {
  if (!open) return null;

  const fmt = (paise: number) => maskAmount(formatINR(paise), hidden);

  const changeHorizon = (horizon: SafeToSpendHorizon) => {
    void updateSettings({ safe_to_spend_horizon: horizon });
  };

  const changeCardBasis = (basis: CardDueBasis) => {
    void updateSettings({ card_due_basis: basis });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Safe to Spend breakdown"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-3 sm:hidden" />

        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Safe to Spend Breakdown
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {breakdown.horizonLabel} · through {formatDisplayDate(breakdown.horizonEnd)}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close breakdown"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-5">
          {/* Quick Formula Settings */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <span className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                Horizon
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    ['month_end', 'Month'],
                    ['next_income', 'Salary'],
                    ['7_days', '7 days'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => changeHorizon(val)}
                    className={`min-h-[36px] rounded-lg text-xs font-medium transition ${
                      settings.safe_to_spend_horizon === val
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                Card Dues Basis
              </span>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    ['full', 'Full owed'],
                    ['billed', 'Billed only'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => changeCardBasis(val)}
                    className={`min-h-[36px] rounded-lg text-xs font-medium transition ${
                      settings.card_due_basis === val
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 1. Spendable */}
          <section className="space-y-2">
            <div className="flex items-center justify-between text-sm font-semibold text-slate-900 dark:text-white">
              <span>Spendable Cash & Bank</span>
              <span className="font-money text-emerald-600 dark:text-emerald-400">
                {fmt(breakdown.spendablePaise)}
              </span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border-t border-slate-100 dark:border-slate-800">
              {breakdown.spendableAccounts.map((acc) => (
                <div key={acc.id} className="flex items-center justify-between py-2 text-xs">
                  <span className="text-slate-600 dark:text-slate-300">{acc.label}</span>
                  <span className="font-money font-medium text-slate-900 dark:text-slate-100">
                    {fmt(acc.amountPaise)}
                  </span>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Savings vaults and investment accounts are intentionally excluded from spendable cash.
            </p>
          </section>

          {/* 2. Card Dues */}
          <section className="space-y-2">
            <div className="flex items-center justify-between text-sm font-semibold text-slate-900 dark:text-white">
              <span>Minus Credit Card Dues</span>
              <span className="font-money text-rose-600 dark:text-rose-400">
                −{fmt(breakdown.cardDuesPaise)}
              </span>
            </div>
            {breakdown.cardDueItems.length === 0 ? (
              <p className="text-xs text-slate-500">No card dues outstanding.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border-t border-slate-100 dark:border-slate-800">
                {breakdown.cardDueItems.map((item) => (
                  <div key={item.id} className="flex items-center justify-between py-2 text-xs">
                    <div>
                      <span className="text-slate-700 dark:text-slate-200">{item.label}</span>
                      <span className="text-slate-400"> · {item.sublabel}</span>
                    </div>
                    <span className="font-money font-medium text-slate-900 dark:text-slate-100">
                      −{fmt(item.amountPaise)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 3. Upcoming Outflows */}
          <section className="space-y-2">
            <div className="flex items-center justify-between text-sm font-semibold text-slate-900 dark:text-white">
              <span>Minus Planned Outflows</span>
              <span className="font-money text-amber-600 dark:text-amber-400">
                −{fmt(breakdown.totalOutflowsPaise)}
              </span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border-t border-slate-100 dark:border-slate-800">
              {[...breakdown.payLaterEmiItems, ...breakdown.sipItems, ...breakdown.recurringItems].map(
                (item) => (
                  <div key={item.id} className="flex items-center justify-between py-2 text-xs">
                    <div className="min-w-0 pr-3">
                      <span className="text-slate-700 dark:text-slate-200 truncate block">
                        {item.label}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {item.sublabel}
                        {item.dueOn ? ` · Due ${formatDisplayDate(item.dueOn)}` : ''}
                      </span>
                    </div>
                    <span className="font-money font-medium text-slate-900 dark:text-slate-100 shrink-0">
                      −{fmt(item.amountPaise)}
                    </span>
                  </div>
                )
              )}
              {breakdown.totalOutflowsPaise === 0 && (
                <p className="py-2 text-xs text-slate-500">
                  No pending pay-later EMIs, SIPs, or bills before {formatDisplayDate(breakdown.horizonEnd)}.
                </p>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Credit card EMIs are excluded here so they are never double-counted with card dues.
            </p>
          </section>
        </div>

        {/* Exact Sum Footer */}
        <div className="px-5 py-4 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Safe to Spend
            </div>
            <div className="text-[11px] text-slate-400">
              Spendable − Card dues − Outflows
            </div>
          </div>
          <div
            className={`text-2xl font-bold font-money ${
              breakdown.safeToSpendPaise >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {fmt(breakdown.safeToSpendPaise)}
          </div>
        </div>
      </div>
    </div>
  );
}
