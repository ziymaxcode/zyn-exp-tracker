import { Calendar, List } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import type { AddTransactionPrefill } from '../../components/AddTransactionSheet';
import { confirmScheduledItem, markEmiInstallmentPaid, skipScheduledItem } from '../../data/repos';
import {
  addDaysYMD,
  daysInMonth,
  formatDisplayDate,
  formatYMD,
  parseYMD,
} from '../../domain/dates';
import { formatINR, maskAmount } from '../../domain/money';
import type { LedgerData } from '../../hooks/useLedgerData';

interface TimelineEntry {
  id: string;
  kind: 'emi' | 'sip' | 'recurring' | 'card_due' | 'card_stmt';
  title: string;
  subtitle: string;
  dueOn: string;
  amountPaise: number;
  overdue: boolean;
  refId: string;
  payFromId?: string | null;
  toAccountId?: string | null;
}

export function UpcomingScreen({
  data,
  hidden,
  onOpenAdd,
}: {
  data: LedgerData;
  hidden: boolean;
  onOpenAdd: (prefill?: AddTransactionPrefill) => void;
}) {
  const [mode, setMode] = useState<'list' | 'calendar'>('list');
  const [windowDays, setWindowDays] = useState<7 | 30>(30);

  const fmt = (paise: number) => maskAmount(formatINR(paise), hidden);
  const cutoff = addDaysYMD(data.today, windowDays);
  const defaultBank = data.accounts.find((a) => !a.archived && a.type === 'bank')?.id;

  const timeline = useMemo<TimelineEntry[]>(() => {
    const list: TimelineEntry[] = [];

    for (const inst of data.emiInstallments) {
      if (inst.status !== 'pending' || inst.due_on > cutoff) continue;
      const plan = data.emiPlans.find((p) => p.id === inst.plan_id);
      if (!plan || plan.status !== 'active') continue;
      list.push({
        id: `emi-${inst.id}`,
        kind: 'emi',
        title: `${plan.item_name} (#${inst.seq}/${plan.installments_count})`,
        subtitle: `${data.accountsMap[plan.provider_account_id]?.name ?? 'EMI'} · ${
          plan.kind === 'card_emi' ? 'Card EMI' : 'Pay-Later'
        }`,
        dueOn: inst.due_on,
        amountPaise: inst.amount_paise,
        overdue: inst.due_on < data.today,
        refId: inst.id,
        payFromId: plan.pay_from_account_id,
      });
    }

    for (const sc of data.scheduledItems) {
      if (sc.status !== 'pending' || sc.due_on > cutoff) continue;
      if (sc.kind === 'sip') {
        const sip = data.sipPlans.find((s) => s.id === sc.ref_id);
        list.push({
          id: `sip-${sc.id}`,
          kind: 'sip',
          title: sip?.name ?? 'SIP Debit',
          subtitle: `SIP · ${data.accountsMap[sip?.from_account_id ?? '']?.name ?? ''}`,
          dueOn: sc.due_on,
          amountPaise: sc.amount_paise,
          overdue: sc.due_on < data.today,
          refId: sc.id,
        });
      } else {
        const rule = data.recurringRules.find((r) => r.id === sc.ref_id);
        if (!rule) continue;
        list.push({
          id: `rec-${sc.id}`,
          kind: 'recurring',
          title: rule.title,
          subtitle: `Recurring ${rule.type} · ${data.accountsMap[rule.account_id]?.name ?? ''}`,
          dueOn: sc.due_on,
          amountPaise: sc.amount_paise,
          overdue: sc.due_on < data.today,
          refId: sc.id,
        });
      }
    }

    for (const c of data.cardSnapshots) {
      if (c.statementBalancePaise > 0 && c.dueDate <= cutoff) {
        list.push({
          id: `card-due-${c.card.id}`,
          kind: 'card_due',
          title: `${c.card.name} Bill Due`,
          subtitle: 'Credit card statement payment',
          dueOn: c.dueDate,
          amountPaise: c.statementBalancePaise,
          overdue: c.dueDate < data.today,
          refId: c.card.id,
          toAccountId: c.card.id,
        });
      }
      if (c.nextStatementDate <= cutoff) {
        list.push({
          id: `card-stmt-${c.card.id}`,
          kind: 'card_stmt',
          title: `${c.card.name} Statement Generates`,
          subtitle: 'Billing cycle closes (info)',
          dueOn: c.nextStatementDate,
          amountPaise: c.unbilledPaise,
          overdue: false,
          refId: c.card.id,
        });
      }
    }

    // Overdue pinned on top, then chronological
    return list.sort((a, b) => {
      if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
      return a.dueOn < b.dueOn ? -1 : 1;
    });
  }, [data, cutoff]);

  // Month Calendar grid for current month
  const { year, month } = parseYMD(data.today);
  const totalDays = daysInMonth(year, month);
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const byDay = useMemo(() => {
    const map: Record<string, TimelineEntry[]> = {};
    for (const item of timeline) {
      if (!map[item.dueOn]) map[item.dueOn] = [];
      map[item.dueOn].push(item);
    }
    return map;
  }, [timeline]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl lg:text-2xl font-bold text-slate-900 dark:text-white">
            Upcoming Dues
          </h1>
          <p className="text-xs text-slate-500">
            Card dues, EMIs, SIP debits, and recurring bills in one timeline
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            {([7, 30] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setWindowDays(d)}
                className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium ${
                  windowDays === d
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {d === 7 ? '7 days' : '30 days'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              aria-label="List view"
              onClick={() => setMode('list')}
              className={`min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center ${
                mode === 'list'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500'
              }`}
            >
              <List className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Calendar view"
              onClick={() => setMode('calendar')}
              className={`min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center ${
                mode === 'calendar'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500'
              }`}
            >
              <Calendar className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {mode === 'calendar' && (
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-slate-400 mb-2">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: firstWeekday }).map((_, i) => (
              <div key={`pad-${i}`} className="h-12" />
            ))}
            {Array.from({ length: totalDays }).map((_, idx) => {
              const day = idx + 1;
              const ymd = formatYMD(year, month, day);
              const items = byDay[ymd] ?? [];
              const isToday = ymd === data.today;
              const hasOverdue = items.some((i) => i.overdue);

              return (
                <div
                  key={ymd}
                  className={`h-12 rounded-xl border flex flex-col items-center justify-center text-xs ${
                    isToday
                      ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40 font-bold'
                      : 'border-slate-100 dark:border-slate-800'
                  }`}
                >
                  <span className="font-money">{day}</span>
                  {items.length > 0 && (
                    <span
                      className={`mt-0.5 text-[10px] font-semibold ${
                        hasOverdue ? 'text-rose-600' : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {items.length} due
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {timeline.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            All clear for the next {windowDays} days
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
          {timeline.map((item) => (
            <div
              key={item.id}
              className={`px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 ${
                item.overdue ? 'bg-rose-50/50 dark:bg-rose-950/20' : ''
              }`}
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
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

              <div className="flex items-center gap-2 shrink-0">
                <span className="text-sm font-bold font-money text-slate-900 dark:text-white">
                  {fmt(item.amountPaise)}
                </span>

                {item.kind === 'emi' && (
                  <button
                    type="button"
                    onClick={async () => {
                      await markEmiInstallmentPaid(item.refId, item.payFromId ?? defaultBank);
                      toast.success('EMI installment marked paid');
                    }}
                    className="min-h-[36px] px-3 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold"
                  >
                    Mark paid
                  </button>
                )}

                {(item.kind === 'sip' || item.kind === 'recurring') && (
                  <>
                    <button
                      type="button"
                      onClick={async () => {
                        await confirmScheduledItem(item.refId);
                        toast.success(`Confirmed ${item.title}`);
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await skipScheduledItem(item.refId);
                        toast('Skipped scheduled item');
                      }}
                      className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300"
                    >
                      Skip
                    </button>
                  </>
                )}

                {item.kind === 'card_due' && item.toAccountId && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenAdd({
                        type: 'transfer',
                        accountId: defaultBank,
                        toAccountId: item.toAccountId ?? undefined,
                        amountPaise: item.amountPaise,
                        merchant: item.title,
                      })
                    }
                    className="min-h-[36px] px-3 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold"
                  >
                    Pay bill
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
