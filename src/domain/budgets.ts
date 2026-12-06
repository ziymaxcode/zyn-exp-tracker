import { isCountableTransaction } from './balances';
import { addDaysYMD, addMonthsClampedYMD, clampDayInMonth, parseYMD } from './dates';
import type { Budget, Transaction } from './types';

export interface CycleRange {
  startDate: string;
  endDate: string;
  monthKey: string; // YYYY-MM-01
}

/**
 * Computes budget cycle start/end honoring custom month_start_day (e.g. 25 for salary cycle).
 */
export function getBudgetCycleRange(referenceDate: string, monthStartDay: number): CycleRange {
  const safeDay = Math.min(28, Math.max(1, monthStartDay || 1));
  const { year, month, day } = parseYMD(referenceDate);

  if (safeDay === 1) {
    const startDate = clampDayInMonth(year, month, 1);
    const nextStart = addMonthsClampedYMD(startDate, 1, 1);
    const endDate = addDaysYMD(nextStart, -1);
    return { startDate, endDate, monthKey: startDate };
  }

  let startYear = year;
  let startMonth = month;
  if (day < safeDay) {
    startMonth -= 1;
    if (startMonth < 1) {
      startMonth = 12;
      startYear -= 1;
    }
  }
  const startDate = clampDayInMonth(startYear, startMonth, safeDay);
  const nextStart = addMonthsClampedYMD(startDate, 1, safeDay);
  const endDate = addDaysYMD(nextStart, -1);
  const monthKey = clampDayInMonth(startYear, startMonth, 1);
  return { startDate, endDate, monthKey };
}

export interface BudgetProgress {
  budget: Budget;
  spentPaise: number;
  remainingPaise: number;
  percentUsed: number;
  status: 'safe' | 'warning' | 'exceeded';
}

export function computeBudgetProgress(
  budgets: Budget[],
  transactions: Transaction[],
  cycle: CycleRange,
  categoryMap?: Record<string, { parent_id: string | null }>
): BudgetProgress[] {
  const activeBudgets = budgets.filter(
    (b) => b.deleted_at === null && b.month === cycle.monthKey
  );

  let totalSpent = 0;
  const spentByCategory: Record<string, number> = {};

  for (const tx of transactions) {
    if (!isCountableTransaction(tx)) continue;
    if (tx.occurred_on < cycle.startDate || tx.occurred_on > cycle.endDate) continue;
    if (tx.type !== 'expense' && tx.type !== 'refund') continue;

    const delta = tx.type === 'expense' ? tx.amount_paise : -tx.amount_paise;
    totalSpent += delta;

    if (tx.category_id) {
      spentByCategory[tx.category_id] = (spentByCategory[tx.category_id] ?? 0) + delta;
      const parentId = categoryMap?.[tx.category_id]?.parent_id;
      if (parentId) {
        spentByCategory[parentId] = (spentByCategory[parentId] ?? 0) + delta;
      }
    }
  }

  totalSpent = Math.max(0, totalSpent);

  return activeBudgets.map((budget) => {
    const rawSpent = budget.category_id === null ? totalSpent : (spentByCategory[budget.category_id] ?? 0);
    const spentPaise = Math.max(0, rawSpent);
    const remainingPaise = budget.amount_paise - spentPaise;
    const percentUsed = budget.amount_paise > 0 ? (spentPaise / budget.amount_paise) * 100 : 0;
    const status: 'safe' | 'warning' | 'exceeded' =
      percentUsed >= 100 ? 'exceeded' : percentUsed >= 80 ? 'warning' : 'safe';

    return {
      budget,
      spentPaise,
      remainingPaise,
      percentUsed,
      status,
    };
  });
}
