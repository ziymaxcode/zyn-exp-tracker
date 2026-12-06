import { clampDayInMonth, parseYMD } from './dates';
import type { SipAmountHistory, SipPlan } from './types';

export function getEffectiveSipAmount(
  plan: SipPlan,
  history: SipAmountHistory[],
  asOfDate: string
): number {
  const relevant = history
    .filter((h) => h.deleted_at === null && h.sip_plan_id === plan.id && h.effective_from <= asOfDate)
    .sort((a, b) => (a.effective_from < b.effective_from ? 1 : a.effective_from > b.effective_from ? -1 : 0));

  if (relevant.length > 0) {
    return relevant[0].amount_paise;
  }
  return plan.amount_paise;
}

export interface SipOccurrence {
  sipPlanId: string;
  dueOn: string;
  amountPaise: number;
}

/**
 * Generates upcoming SIP debit dates in [windowStart, windowEnd] honoring step-up history.
 */
export function generateSipOccurrences(
  plan: SipPlan,
  history: SipAmountHistory[],
  windowStart: string,
  windowEnd: string
): SipOccurrence[] {
  if (plan.deleted_at !== null || plan.status !== 'active') return [];

  const start = parseYMD(windowStart);
  const end = parseYMD(windowEnd);
  const occurrences: SipOccurrence[] = [];

  let cursorYear = start.year;
  let cursorMonth = start.month;

  while (cursorYear < end.year || (cursorYear === end.year && cursorMonth <= end.month)) {
    const dueOn = clampDayInMonth(cursorYear, cursorMonth, plan.debit_day);
    if (
      dueOn >= windowStart &&
      dueOn <= windowEnd &&
      dueOn >= plan.start_on &&
      (!plan.end_on || dueOn <= plan.end_on)
    ) {
      occurrences.push({
        sipPlanId: plan.id,
        dueOn,
        amountPaise: getEffectiveSipAmount(plan, history, dueOn),
      });
    }
    cursorMonth += 1;
    if (cursorMonth > 12) {
      cursorMonth = 1;
      cursorYear += 1;
    }
  }

  return occurrences;
}
