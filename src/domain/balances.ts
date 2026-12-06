import type { Account, InvestmentValuation, Transaction } from './types';

export function isCountableTransaction(tx: Transaction): boolean {
  return tx.status === 'posted' && tx.deleted_at === null;
}

/**
 * Core accounting rule:
 * balance(account) = opening_balance
 *   + Σ income     where account_id = account
 *   + Σ refund     where account_id = account
 *   − Σ expense    where account_id = account
 *   − Σ transfer   where account_id = account
 *   + Σ transfer   where to_account_id = account
 */
export function computeAccountBalance(
  account: Account,
  transactions: Transaction[],
  asOfDate?: string
): number {
  let balance = account.opening_balance_paise;

  for (const tx of transactions) {
    if (!isCountableTransaction(tx)) continue;
    if (asOfDate && tx.occurred_on > asOfDate) continue;

    if (tx.type === 'income' || tx.type === 'refund') {
      if (tx.account_id === account.id) {
        balance += tx.amount_paise;
      }
    } else if (tx.type === 'expense') {
      if (tx.account_id === account.id) {
        balance -= tx.amount_paise;
      }
    } else if (tx.type === 'transfer') {
      if (tx.account_id === account.id) {
        balance -= tx.amount_paise;
      }
      if (tx.to_account_id === account.id) {
        balance += tx.amount_paise;
      }
    }
  }

  return balance;
}

export function computeAllAccountBalances(
  accounts: Account[],
  transactions: Transaction[],
  asOfDate?: string
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const acc of accounts) {
    if (acc.deleted_at !== null) continue;
    result[acc.id] = acc.opening_balance_paise;
  }

  for (const tx of transactions) {
    if (!isCountableTransaction(tx)) continue;
    if (asOfDate && tx.occurred_on > asOfDate) continue;

    if (tx.type === 'income' || tx.type === 'refund') {
      if (result[tx.account_id] !== undefined) {
        result[tx.account_id] += tx.amount_paise;
      }
    } else if (tx.type === 'expense') {
      if (result[tx.account_id] !== undefined) {
        result[tx.account_id] -= tx.amount_paise;
      }
    } else if (tx.type === 'transfer') {
      if (result[tx.account_id] !== undefined) {
        result[tx.account_id] -= tx.amount_paise;
      }
      if (tx.to_account_id && result[tx.to_account_id] !== undefined) {
        result[tx.to_account_id] += tx.amount_paise;
      }
    }
  }

  return result;
}

/**
 * Period spending = Σ expense − Σ refund (transfers/SIPs/card payments excluded).
 */
export function computePeriodSummary(
  transactions: Transaction[],
  startDate: string,
  endDate: string
): {
  incomePaise: number;
  spendingPaise: number;
  refundsPaise: number;
  savingsRate: number;
  byCategory: Record<string, number>;
} {
  let incomePaise = 0;
  let grossExpensePaise = 0;
  let refundsPaise = 0;
  const byCategory: Record<string, number> = {};

  for (const tx of transactions) {
    if (!isCountableTransaction(tx)) continue;
    if (tx.occurred_on < startDate || tx.occurred_on > endDate) continue;

    if (tx.type === 'income') {
      incomePaise += tx.amount_paise;
    } else if (tx.type === 'expense') {
      grossExpensePaise += tx.amount_paise;
      const key = tx.category_id ?? 'uncategorized';
      byCategory[key] = (byCategory[key] ?? 0) + tx.amount_paise;
    } else if (tx.type === 'refund') {
      refundsPaise += tx.amount_paise;
      const key = tx.category_id ?? 'uncategorized';
      byCategory[key] = Math.max(0, (byCategory[key] ?? 0) - tx.amount_paise);
    }
  }

  const spendingPaise = Math.max(0, grossExpensePaise - refundsPaise);
  const savingsRate = incomePaise > 0 ? (incomePaise - spendingPaise) / incomePaise : 0;

  return {
    incomePaise,
    spendingPaise,
    refundsPaise,
    savingsRate,
    byCategory,
  };
}

export function getLatestValuationMap(
  valuations: InvestmentValuation[]
): Record<string, InvestmentValuation> {
  const latest: Record<string, InvestmentValuation> = {};
  for (const val of valuations) {
    if (val.deleted_at !== null) continue;
    const prev = latest[val.account_id];
    if (!prev || val.as_of > prev.as_of || (val.as_of === prev.as_of && val.updated_at > prev.updated_at)) {
      latest[val.account_id] = val;
    }
  }
  return latest;
}

export function computeNetWorth(
  accounts: Account[],
  balances: Record<string, number>,
  valuations: InvestmentValuation[]
): number {
  const latestValuations = getLatestValuationMap(valuations);
  let total = 0;
  for (const acc of accounts) {
    if (acc.deleted_at !== null || acc.archived) continue;
    if (acc.type === 'investment' && latestValuations[acc.id]) {
      total += latestValuations[acc.id].value_paise;
    } else {
      total += balances[acc.id] ?? 0;
    }
  }
  return total;
}
