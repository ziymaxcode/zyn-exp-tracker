import { addDaysYMD, addMonthsClampedYMD, clampDayInMonth, parseYMD } from './dates';
import type { RecurringRule, ScheduledItem } from './types';

export interface RecurringOccurrence {
  ruleId: string;
  dueOn: string;
  amountPaise: number;
}

/**
 * Generates recurring occurrences in [windowStart, windowEnd] idempotently.
 */
export function generateRecurringOccurrences(
  rule: RecurringRule,
  windowStart: string,
  windowEnd: string
): RecurringOccurrence[] {
  if (rule.deleted_at !== null || !rule.active) return [];

  const interval = Math.max(1, rule.interval || 1);
  const results: RecurringOccurrence[] = [];
  const effectiveEnd = rule.end_on && rule.end_on < windowEnd ? rule.end_on : windowEnd;
  if (rule.start_on > effectiveEnd) return [];

  let cursor = rule.start_on;
  const anchorDay = rule.day_of_month ?? parseYMD(rule.start_on).day;
  let guard = 0;

  while (cursor <= effectiveEnd && guard < 2000) {
    guard += 1;
    if (cursor >= windowStart) {
      results.push({
        ruleId: rule.id,
        dueOn: cursor,
        amountPaise: rule.amount_paise,
      });
    }

    if (rule.frequency === 'daily') {
      cursor = addDaysYMD(cursor, interval);
    } else if (rule.frequency === 'weekly') {
      cursor = addDaysYMD(cursor, 7 * interval);
    } else if (rule.frequency === 'monthly') {
      cursor = addMonthsClampedYMD(cursor, interval, anchorDay);
    } else if (rule.frequency === 'yearly') {
      const p = parseYMD(cursor);
      cursor = clampDayInMonth(p.year + interval, p.month, anchorDay);
    } else {
      break;
    }
  }

  return results;
}

export function deduplicateScheduledCandidates(
  existing: ScheduledItem[],
  candidates: Array<{ kind: 'recurring' | 'sip'; ref_id: string; due_on: string; amount_paise: number }>
): Array<{ kind: 'recurring' | 'sip'; ref_id: string; due_on: string; amount_paise: number }> {
  const seen = new Set(
    existing
      .filter((item) => item.deleted_at === null)
      .map((item) => `${item.kind}:${item.ref_id}:${item.due_on}`)
  );

  const uniqueNew: typeof candidates = [];
  for (const c of candidates) {
    const key = `${c.kind}:${c.ref_id}:${c.due_on}`;
    if (!seen.has(key)) {
      seen.add(key);
      uniqueNew.push(c);
    }
  }
  return uniqueNew;
}
