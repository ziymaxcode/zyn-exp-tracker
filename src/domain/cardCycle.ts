import { computeAccountBalance, isCountableTransaction } from './balances';
import { addMonthsClampedYMD, clampDayInMonth, diffDaysYMD, parseYMD } from './dates';
import type { Account, Transaction } from './types';

export interface CardCycleSnapshot {
  card: Account;
  lastStatementDate: string;
  nextStatementDate: string;
  dueDate: string;
  nextCycleDueDate: string;
  outstandingPaise: number;
  statementBalancePaise: number;
  unbilledPaise: number;
  minDuePaise: number;
  availableLimitPaise: number;
  utilizationPct: number;
  utilizationLevel: 'healthy' | 'moderate' | 'high';
  daysUntilDue: number;
  daysUntilStatement: number;
  interestFreeDaysIfSwipedToday: number;
  cardYearSpendPaise: number;
  feeWaiverProgressPct: number | null;
}

export function getStatementDates(today: string, statementDay: number): {
  lastStatementDate: string;
  nextStatementDate: string;
} {
  const { year, month } = parseYMD(today);
  const thisMonthStmt = clampDayInMonth(year, month, statementDay);
  if (thisMonthStmt <= today) {
    return {
      lastStatementDate: thisMonthStmt,
      nextStatementDate: addMonthsClampedYMD(thisMonthStmt, 1, statementDay),
    };
  }
  return {
    lastStatementDate: addMonthsClampedYMD(thisMonthStmt, -1, statementDay),
    nextStatementDate: thisMonthStmt,
  };
}

export function getDueDateForStatement(statementDate: string, dueDay: number): string {
  const { year, month, day } = parseYMD(statementDate);
  if (dueDay > day) {
    return clampDayInMonth(year, month, dueDay);
  }
  const nextMonthBase = addMonthsClampedYMD(statementDate, 1, 1);
  const next = parseYMD(nextMonthBase);
  return clampDayInMonth(next.year, next.month, dueDay);
}

export function computeCardCycle(
  card: Account,
  transactions: Transaction[],
  today: string
): CardCycleSnapshot {
  const statementDay = card.statement_day ?? 15;
  const dueDay = card.due_day ?? 5;
  const creditLimit = card.credit_limit_paise ?? 0;
  const minDuePct = card.min_due_pct ?? 5;

  const { lastStatementDate, nextStatementDate } = getStatementDates(today, statementDay);
  const dueDate = getDueDateForStatement(lastStatementDate, dueDay);
  const nextCycleDueDate = getDueDateForStatement(nextStatementDate, dueDay);

  const currentBalance = computeAccountBalance(card, transactions, today);
  const outstandingPaise = Math.max(0, -currentBalance);

  // Statement balance (billed): -(card balance as of lastStatementDate) minus payments made after lastStatementDate
  const balanceAtLastStatement = computeAccountBalance(card, transactions, lastStatementDate);
  let paymentsSinceStatement = 0;
  let unbilledPaise = 0;

  // Rolling 12-month spend for annual fee waiver
  const yearStart = addMonthsClampedYMD(today, -12);
  let cardYearSpendPaise = 0;

  for (const tx of transactions) {
    if (!isCountableTransaction(tx)) continue;

    // Payments into card after lastStatementDate
    if (
      tx.type === 'transfer' &&
      tx.to_account_id === card.id &&
      tx.occurred_on > lastStatementDate &&
      tx.occurred_on <= today
    ) {
      paymentsSinceStatement += tx.amount_paise;
    }

    // Unbilled spend in (lastStatementDate, today]
    if (tx.account_id === card.id && tx.occurred_on > lastStatementDate && tx.occurred_on <= today) {
      if (tx.type === 'expense') unbilledPaise += tx.amount_paise;
      if (tx.type === 'refund') unbilledPaise -= tx.amount_paise;
    }

    // Card year spend
    if (tx.account_id === card.id && tx.occurred_on > yearStart && tx.occurred_on <= today) {
      if (tx.type === 'expense') cardYearSpendPaise += tx.amount_paise;
      if (tx.type === 'refund') cardYearSpendPaise -= tx.amount_paise;
    }
  }

  unbilledPaise = Math.max(0, unbilledPaise);
  cardYearSpendPaise = Math.max(0, cardYearSpendPaise);

  const statementBalancePaise = Math.max(0, -balanceAtLastStatement - paymentsSinceStatement);
  const minDuePaise = statementBalancePaise > 0
    ? Math.min(statementBalancePaise, Math.round((statementBalancePaise * minDuePct) / 100))
    : 0;

  const availableLimitPaise = Math.max(0, creditLimit - outstandingPaise);
  const utilizationPct = creditLimit > 0 ? (outstandingPaise / creditLimit) * 100 : 0;
  const utilizationLevel: 'healthy' | 'moderate' | 'high' =
    utilizationPct < 30 ? 'healthy' : utilizationPct <= 60 ? 'moderate' : 'high';

  const daysUntilDue = diffDaysYMD(today, dueDate);
  const daysUntilStatement = diffDaysYMD(today, nextStatementDate);
  const interestFreeDaysIfSwipedToday = Math.max(0, diffDaysYMD(today, nextCycleDueDate));

  const feeWaiverProgressPct =
    card.fee_waiver_spend_paise && card.fee_waiver_spend_paise > 0
      ? Math.min(100, (cardYearSpendPaise / card.fee_waiver_spend_paise) * 100)
      : null;

  return {
    card,
    lastStatementDate,
    nextStatementDate,
    dueDate,
    nextCycleDueDate,
    outstandingPaise,
    statementBalancePaise,
    unbilledPaise,
    minDuePaise,
    availableLimitPaise,
    utilizationPct,
    utilizationLevel,
    daysUntilDue,
    daysUntilStatement,
    interestFreeDaysIfSwipedToday,
    cardYearSpendPaise,
    feeWaiverProgressPct,
  };
}

/**
 * Best card to use today: longest interest-free days, ties broken by lowest utilization.
 */
export function rankBestCardsToday(snapshots: CardCycleSnapshot[]): CardCycleSnapshot[] {
  return [...snapshots].sort((a, b) => {
    if (b.interestFreeDaysIfSwipedToday !== a.interestFreeDaysIfSwipedToday) {
      return b.interestFreeDaysIfSwipedToday - a.interestFreeDaysIfSwipedToday;
    }
    return a.utilizationPct - b.utilizationPct;
  });
}
