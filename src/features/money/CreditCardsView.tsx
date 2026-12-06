import { AlertTriangle, Award, ChevronRight } from 'lucide-react';
import type { AddTransactionPrefill } from '../../components/AddTransactionSheet';
import { formatDisplayDate } from '../../domain/dates';
import { formatINR, maskAmount } from '../../domain/money';
import type { LedgerData } from '../../hooks/useLedgerData';

interface CreditCardsViewProps {
  data: LedgerData;
  hidden: boolean;
  onOpenPayment: (prefill: AddTransactionPrefill) => void;
  onViewTransactions: (accountId: string) => void;
}

export function CreditCardsView({
  data,
  hidden,
  onOpenPayment,
  onViewTransactions,
}: CreditCardsViewProps) {
  const fmt = (paise: number) => maskAmount(formatINR(paise), hidden);
  const defaultBank =
    data.accounts.find((a) => !a.archived && a.type === 'bank')?.id ??
    data.accounts.find((a) => !a.archived && a.include_in_spendable)?.id;

  const bestCard = data.bestCardsRanked[0];

  if (data.cardSnapshots.length === 0) {
    return (
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center">
        <p className="text-sm font-semibold text-slate-900 dark:text-white">No credit cards added</p>
        <p className="text-xs text-slate-500 mt-1">
          Add a credit card from the Accounts tab to track billing cycles, utilization, and due dates.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Best Card to Use Today Ranking */}
      {bestCard && (
        <section className="rounded-2xl bg-slate-900 dark:bg-slate-900 border border-slate-800 text-white p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-emerald-400 flex items-center gap-1.5">
                <Award className="h-3.5 w-3.5" />
                <span>Best card to use today</span>
              </p>
              <h2 className="mt-1 text-lg font-bold text-white">
                {bestCard.card.name}
                {bestCard.card.last4 ? ` · •••• ${bestCard.card.last4}` : ''}
              </h2>
              <p className="mt-1 text-xs text-slate-300">
                {bestCard.interestFreeDaysIfSwipedToday} interest-free days if swiped today ·{' '}
                {Math.round(bestCard.utilizationPct)}% utilization · next bill{' '}
                {formatDisplayDate(bestCard.nextStatementDate, data.today)}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Card List */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {data.cardSnapshots.map((snap) => {
          const utilColor =
            snap.utilizationLevel === 'high'
              ? 'bg-rose-500'
              : snap.utilizationLevel === 'moderate'
              ? 'bg-amber-500'
              : 'bg-emerald-500';

          const utilLabel =
            snap.utilizationLevel === 'high'
              ? 'High (>60%)'
              : snap.utilizationLevel === 'moderate'
              ? 'Moderate (30–60%)'
              : 'Healthy (<30%)';

          const activeCardEmis = data.emiPlans.filter(
            (p) => p.status === 'active' && p.provider_account_id === snap.card.id
          );

          return (
            <article
              key={snap.card.id}
              data-testid={`card-${snap.card.id}`}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      {snap.card.name}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {snap.card.network ?? 'Card'} · •••• {snap.card.last4 ?? '0000'} · Stmt{' '}
                      {snap.card.statement_day ?? 15} / Due {snap.card.due_day ?? 5}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onViewTransactions(snap.card.id)}
                    className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-0.5"
                  >
                    <span>History</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Primary Metrics */}
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Outstanding</p>
                    <p
                      data-testid={`card-outstanding-${snap.card.id}`}
                      className="text-base font-bold font-money text-slate-900 dark:text-white"
                    >
                      {fmt(snap.outstandingPaise)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Billed due</p>
                    <p className="text-base font-bold font-money text-rose-600 dark:text-rose-400">
                      {fmt(snap.statementBalancePaise)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Unbilled</p>
                    <p className="text-base font-bold font-money text-slate-700 dark:text-slate-200">
                      {fmt(snap.unbilledPaise)}
                    </p>
                  </div>
                </div>

                {/* Utilization Bar with Explicit Text Label (no hue-only signaling) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-600 dark:text-slate-300">
                      Utilization · {utilLabel}
                    </span>
                    <span className="font-money font-semibold text-slate-900 dark:text-white">
                      {snap.utilizationPct.toFixed(1)}% of {fmt(snap.card.credit_limit_paise ?? 0)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${utilColor}`}
                      style={{ width: `${Math.min(100, snap.utilizationPct)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>Available {fmt(snap.availableLimitPaise)}</span>
                    <span>
                      Due {formatDisplayDate(snap.dueDate, data.today)} ({snap.interestFreeDaysIfSwipedToday}d float)
                    </span>
                  </div>
                </div>

                {/* Minimum Due Warning */}
                {snap.statementBalancePaise > 0 && (
                  <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-900/60 px-3 py-2 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <div>
                      <span className="font-medium">
                        Min due: <span className="font-money">{fmt(snap.minDuePaise)}</span>.
                      </span>{' '}
                      Paying only the minimum triggers 36–42% p.a. interest on the full balance.
                    </div>
                  </div>
                )}

                {/* Annual Fee Waiver Progress */}
                {snap.feeWaiverProgressPct !== null && snap.card.fee_waiver_spend_paise && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span>Annual fee waiver progress</span>
                      <span className="font-money">
                        {fmt(snap.cardYearSpendPaise)} / {fmt(snap.card.fee_waiver_spend_paise)}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-slate-700 dark:bg-slate-300"
                        style={{ width: `${snap.feeWaiverProgressPct}%` }}
                      />
                    </div>
                  </div>
                )}

                {activeCardEmis.length > 0 && (
                  <p className="text-xs text-slate-500">
                    {activeCardEmis.length} active card EMI{activeCardEmis.length > 1 ? 's' : ''} running on this card
                  </p>
                )}
              </div>

              {/* Record Bill Payment Action (Transfer bank -> card: never double-counts spending) */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onOpenPayment({
                      type: 'transfer',
                      accountId: defaultBank,
                      toAccountId: snap.card.id,
                      amountPaise: snap.statementBalancePaise || snap.outstandingPaise,
                      merchant: `${snap.card.name} Bill Payment`,
                      note: 'Card bill transfer (not counted as new spending)',
                    })
                  }
                  className="flex-1 min-h-[44px] px-3 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold hover:bg-slate-800 dark:hover:bg-emerald-500 transition whitespace-nowrap"
                >
                  Record payment ({snap.statementBalancePaise > 0 ? 'Billed' : 'Full'})
                </button>
                {snap.minDuePaise > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenPayment({
                        type: 'transfer',
                        accountId: defaultBank,
                        toAccountId: snap.card.id,
                        amountPaise: snap.minDuePaise,
                        merchant: `${snap.card.name} Minimum Due`,
                      })
                    }
                    className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap"
                  >
                    Min {fmt(snap.minDuePaise)}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
