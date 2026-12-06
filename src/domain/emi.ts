import { addMonthsClampedYMD, parseYMD } from './dates';
import type { EmiInstallment, EmiPlan } from './types';

export interface GeneratedInstallmentSpec {
  seq: number;
  due_on: string;
  amount_paise: number;
}

/**
 * Generates n monthly installments for (financed + fee).
 * base = floor(total / n); installments 1..n-1 = base, last = remainder.
 * Due dates are monthly from firstDueOn with month-length clamping.
 */
export function generateEmiSchedule(
  financedPaise: number,
  feePaise: number,
  installmentsCount: number,
  firstDueOn: string
): GeneratedInstallmentSpec[] {
  if (installmentsCount <= 0) return [];
  const totalPayable = financedPaise + feePaise;
  const base = Math.floor(totalPayable / installmentsCount);
  const remainder = totalPayable - base * (installmentsCount - 1);
  const anchorDay = parseYMD(firstDueOn).day;

  const schedule: GeneratedInstallmentSpec[] = [];
  for (let i = 0; i < installmentsCount; i++) {
    schedule.push({
      seq: i + 1,
      due_on: i === 0 ? firstDueOn : addMonthsClampedYMD(firstDueOn, i, anchorDay),
      amount_paise: i === installmentsCount - 1 ? remainder : base,
    });
  }
  return schedule;
}

export interface EmiRealCostAnalysis {
  totalPaidPaise: number;
  extraCostPaise: number;
  isTrulyNoCost: boolean;
  badgeText: string;
}

export function computeEmiRealCost(
  plan: Pick<EmiPlan, 'item_price_paise' | 'down_payment_paise'>,
  installments: Pick<EmiInstallment, 'amount_paise' | 'late_fee_paise'>[]
): EmiRealCostAnalysis {
  const installmentsSum = installments.reduce(
    (sum, inst) => sum + inst.amount_paise + (inst.late_fee_paise || 0),
    0
  );
  const totalPaidPaise = plan.down_payment_paise + installmentsSum;
  const extraCostPaise = Math.max(0, totalPaidPaise - plan.item_price_paise);
  const isTrulyNoCost = extraCostPaise === 0;
  const formattedExtra = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: extraCostPaise % 100 === 0 ? 0 : 2,
  }).format(extraCostPaise / 100);

  return {
    totalPaidPaise,
    extraCostPaise,
    isTrulyNoCost,
    badgeText: isTrulyNoCost ? 'No-cost ✓' : `Not actually no-cost: +${formattedExtra}`,
  };
}

export function isInstallmentOverdue(installment: EmiInstallment, today: string): boolean {
  return installment.deleted_at === null && installment.status === 'pending' && installment.due_on < today;
}

export function computeMonthlyEmiLoad(
  installments: EmiInstallment[],
  monthStart: string,
  monthEnd: string
): number {
  return installments
    .filter(
      (i) =>
        i.deleted_at === null &&
        i.status === 'pending' &&
        i.due_on >= monthStart &&
        i.due_on <= monthEnd
    )
    .reduce((sum, i) => sum + i.amount_paise, 0);
}
