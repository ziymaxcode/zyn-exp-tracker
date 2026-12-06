import { toPaise } from './money';
import type { Account, Category, MerchantRule } from './types';

export interface QuickAddParsed {
  amountPaise: number;
  merchant: string;
  categoryId: string | null;
  categoryName: string | null;
  accountId: string | null;
  accountName: string | null;
  type: 'expense' | 'income';
}

/**
 * Deterministic offline parser for fast entries like:
 *   "450 swiggy food hdfc"
 *   "1200 uber cab axis"
 *   "+50000 salary hdfc"
 */
export function parseQuickAdd(
  input: string,
  accounts: Account[],
  categories: Category[],
  merchantRules: MerchantRule[],
  defaultAccountId?: string | null
): QuickAddParsed | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const isIncome = trimmed.startsWith('+');
  const normalized = isIncome ? trimmed.slice(1).trim() : trimmed;
  const tokens = normalized.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;

  let amountTokenIdx = -1;
  let amountPaise = 0;
  for (let i = 0; i < tokens.length; i++) {
    const cleaned = tokens[i].replace(/^₹/, '');
    if (/^\d[\d,]*(\.\d{1,2})?$/.test(cleaned)) {
      amountPaise = toPaise(cleaned);
      amountTokenIdx = i;
      break;
    }
  }
  if (amountTokenIdx === -1 || amountPaise <= 0) return null;

  const remaining = tokens.filter((_, idx) => idx !== amountTokenIdx);
  const activeAccounts = accounts.filter((a) => a.deleted_at === null && !a.archived);
  const targetKind = isIncome ? 'income' : 'expense';
  const activeCategories = categories.filter((c) => c.deleted_at === null && c.kind === targetKind);

  let matchedAccount: Account | null = null;
  let matchedAccountTokenIdx = -1;

  for (let i = remaining.length - 1; i >= 0; i--) {
    const tok = remaining[i].toLowerCase();
    if (tok.length < 2) continue;
    const found = activeAccounts.find(
      (a) =>
        a.name.toLowerCase().includes(tok) ||
        (a.last4 && a.last4 === tok) ||
        (a.provider && a.provider.toLowerCase().includes(tok))
    );
    if (found) {
      matchedAccount = found;
      matchedAccountTokenIdx = i;
      break;
    }
  }

  let matchedCategory: Category | null = null;
  let matchedCategoryTokenIdx = -1;

  for (let i = remaining.length - 1; i >= 0; i--) {
    if (i === matchedAccountTokenIdx) continue;
    const tok = remaining[i].toLowerCase();
    if (tok.length < 3) continue;
    const found = activeCategories.find((c) => c.name.toLowerCase().includes(tok));
    if (found) {
      matchedCategory = found;
      matchedCategoryTokenIdx = i;
      break;
    }
  }

  const merchantTokens = remaining.filter(
    (_, idx) => idx !== matchedAccountTokenIdx && idx !== matchedCategoryTokenIdx
  );
  const merchantRaw = merchantTokens.join(' ').trim();
  const merchant = merchantRaw
    ? merchantRaw.replace(/\b\w/g, (ch) => ch.toUpperCase())
    : matchedCategory?.name ?? (isIncome ? 'Income' : 'Expense');

  // Check merchant_rules if category or account wasn't explicitly specified
  const merchantLower = merchantRaw.toLowerCase();
  if (merchantLower) {
    const matchingRule = merchantRules
      .filter((r) => r.deleted_at === null && merchantLower.includes(r.pattern.toLowerCase()))
      .sort((a, b) => b.hits - a.hits)[0];

    if (matchingRule) {
      if (!matchedCategory && matchingRule.category_id) {
        matchedCategory = activeCategories.find((c) => c.id === matchingRule.category_id) ?? null;
      }
      if (!matchedAccount && matchingRule.account_id) {
        matchedAccount = activeAccounts.find((a) => a.id === matchingRule.account_id) ?? null;
      }
    }
  }

  if (!matchedAccount && defaultAccountId) {
    matchedAccount = activeAccounts.find((a) => a.id === defaultAccountId) ?? null;
  }
  if (!matchedAccount && activeAccounts.length > 0) {
    matchedAccount = activeAccounts.find((a) => a.include_in_spendable) ?? activeAccounts[0];
  }

  return {
    amountPaise,
    merchant,
    categoryId: matchedCategory?.id ?? null,
    categoryName: matchedCategory?.name ?? null,
    accountId: matchedAccount?.id ?? null,
    accountName: matchedAccount?.name ?? null,
    type: isIncome ? 'income' : 'expense',
  };
}
