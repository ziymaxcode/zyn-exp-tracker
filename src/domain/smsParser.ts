import { diffDaysYMD } from './dates';
import { toPaise } from './money';
import type { Account, MerchantRule, Transaction } from './types';

export interface ParsedSmsResult {
  parsed_amount_paise: number;
  direction: 'debit' | 'credit';
  account_last4: string | null;
  merchant: string | null;
  ref_no: string | null;
  balance_paise: number | null;
  template_id: string;
  is_card_bill_payment: boolean;
}

const TEMPLATES: Array<{
  id: string;
  test: (body: string) => boolean;
  parse: (body: string) => Omit<ParsedSmsResult, 'template_id'> | null;
}> = [
  {
    id: 'card_bill_payment',
    test: (b) => /credit\s*card\s*bill|card\s*payment|cred\s*club|bill\s*payment.*card/i.test(b),
    parse: (b) => {
      const amtMatch = b.match(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
      if (!amtMatch) return null;
      const last4Match = b.match(/(?:xx|x{2,4}|ending\s*(?:with\s*)?|card\s*\*+)(\d{4})/i);
      const refMatch = b.match(/(?:ref(?:\s*no\.?)?|utr|upi)[:\s#-]*([A-Z0-9]{6,22})/i);
      const balMatch = b.match(/(?:avl\.?\s*bal|bal(?:ance)?)[:\s]*(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
      return {
        parsed_amount_paise: toPaise(amtMatch[1]),
        direction: 'debit',
        account_last4: last4Match ? last4Match[1] : null,
        merchant: 'Credit Card Bill Payment',
        ref_no: refMatch ? refMatch[1] : null,
        balance_paise: balMatch ? toPaise(balMatch[1]) : null,
        is_card_bill_payment: true,
      };
    },
  },
  {
    id: 'indian_card_spend',
    test: (b) => /(?:spent|used|debited).*card|credit\s*card.*(?:spent|used|debited)/i.test(b),
    parse: (b) => {
      const amtMatch = b.match(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
      if (!amtMatch) return null;
      const last4Match = b.match(/(?:xx|x{2,4}|ending\s*(?:with\s*)?|card\s*\*+)(\d{4})/i);
      const merchantMatch = b.match(/\bat\s+([A-Za-z0-9 &._'-]{2,40}?)(?:\s+on|\s+using|\s+avl|\.|,|$)/i);
      const refMatch = b.match(/(?:ref(?:\s*no\.?)?|auth)[:\s#-]*([A-Z0-9]{6,22})/i);
      const balMatch = b.match(/(?:avl\.?\s*limit|avl\.?\s*bal)[:\s]*(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
      return {
        parsed_amount_paise: toPaise(amtMatch[1]),
        direction: 'debit',
        account_last4: last4Match ? last4Match[1] : null,
        merchant: merchantMatch ? merchantMatch[1].trim() : 'Card Spend',
        ref_no: refMatch ? refMatch[1] : null,
        balance_paise: balMatch ? toPaise(balMatch[1]) : null,
        is_card_bill_payment: false,
      };
    },
  },
  {
    id: 'indian_bank_upi_debit',
    test: (b) => /(?:debited|sent|paid|withdrawn)/i.test(b) && /(?:rs\.?|inr|₹)/i.test(b),
    parse: (b) => {
      const amtMatch = b.match(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
      if (!amtMatch) return null;
      const last4Match = b.match(/(?:a\/c|acct|account|xx|x{2,4})\s*[x*]*(\d{4})/i);
      const merchantMatch = b.match(/(?:\bto\s+|\bvpa\s+|\bat\s+)([A-Za-z0-9@ &._'-]{2,40}?)(?:\s+on|\s+ref|\s+upi|\.|,|$)/i);
      const refMatch = b.match(/(?:upi\s*ref(?:\s*no\.?)?|ref(?:\s*no\.?)?|utr)[:\s#-]*([A-Z0-9]{6,22})/i);
      const balMatch = b.match(/(?:avl\.?\s*bal|bal(?:ance)?)[:\s]*(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
      return {
        parsed_amount_paise: toPaise(amtMatch[1]),
        direction: 'debit',
        account_last4: last4Match ? last4Match[1] : null,
        merchant: merchantMatch ? merchantMatch[1].trim() : 'UPI / Bank Debit',
        ref_no: refMatch ? refMatch[1] : null,
        balance_paise: balMatch ? toPaise(balMatch[1]) : null,
        is_card_bill_payment: false,
      };
    },
  },
  {
    id: 'indian_bank_credit',
    test: (b) => /(?:credited|received|deposited)/i.test(b) && /(?:rs\.?|inr|₹)/i.test(b),
    parse: (b) => {
      const amtMatch = b.match(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
      if (!amtMatch) return null;
      const last4Match = b.match(/(?:a\/c|acct|account|xx|x{2,4})\s*[x*]*(\d{4})/i);
      const merchantMatch = b.match(/(?:\bfrom\s+|\bby\s+|\binfo[:\s]+)([A-Za-z0-9@ &._'-]{2,40}?)(?:\s+on|\s+ref|\.|,|$)/i);
      const refMatch = b.match(/(?:ref(?:\s*no\.?)?|utr)[:\s#-]*([A-Z0-9]{6,22})/i);
      const balMatch = b.match(/(?:avl\.?\s*bal|bal(?:ance)?)[:\s]*(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
      return {
        parsed_amount_paise: toPaise(amtMatch[1]),
        direction: 'credit',
        account_last4: last4Match ? last4Match[1] : null,
        merchant: merchantMatch ? merchantMatch[1].trim() : 'Bank Credit',
        ref_no: refMatch ? refMatch[1] : null,
        balance_paise: balMatch ? toPaise(balMatch[1]) : null,
        is_card_bill_payment: false,
      };
    },
  },
];

/**
 * Pure Indian bank / UPI / card SMS parser.
 * Unknown formats return null (never guess). Caller MUST discard raw SMS text after parsing.
 */
export function parseIndianBankSms(rawBody: string): ParsedSmsResult | null {
  const clean = rawBody.replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  // Ignore OTP or promo messages
  if (/\botp\b|one time password|verification code|valid for \d+ min/i.test(clean)) {
    return null;
  }

  for (const tpl of TEMPLATES) {
    if (tpl.test(clean)) {
      const parsed = tpl.parse(clean);
      if (parsed && parsed.parsed_amount_paise > 0) {
        return { ...parsed, template_id: tpl.id };
      }
    }
  }
  return null;
}

export function findDuplicateTransaction(
  candidate: {
    accountId: string | null;
    amountPaise: number;
    occurredOn: string;
    merchant: string | null;
    externalRef: string | null;
  },
  existing: Transaction[]
): Transaction | null {
  for (const tx of existing) {
    if (tx.deleted_at !== null) continue;
    if (candidate.externalRef && tx.external_ref && tx.external_ref === candidate.externalRef) {
      return tx;
    }
    if (
      candidate.accountId &&
      tx.account_id === candidate.accountId &&
      tx.amount_paise === candidate.amountPaise &&
      Math.abs(diffDaysYMD(tx.occurred_on, candidate.occurredOn)) <= 1
    ) {
      const a = (candidate.merchant ?? '').toLowerCase().trim();
      const b = (tx.merchant ?? '').toLowerCase().trim();
      if (!a || !b || a.includes(b) || b.includes(a)) {
        return tx;
      }
    }
  }
  return null;
}

export function suggestMappingFromSms(
  parsed: ParsedSmsResult,
  accounts: Account[],
  merchantRules: MerchantRule[]
): { suggestedAccountId: string | null; suggestedCategoryId: string | null } {
  let suggestedAccountId: string | null = null;
  if (parsed.account_last4) {
    const match = accounts.find(
      (a) => a.deleted_at === null && !a.archived && a.last4 === parsed.account_last4
    );
    if (match) suggestedAccountId = match.id;
  }

  let suggestedCategoryId: string | null = null;
  if (parsed.merchant) {
    const lower = parsed.merchant.toLowerCase();
    const rule = merchantRules
      .filter((r) => r.deleted_at === null && lower.includes(r.pattern.toLowerCase()))
      .sort((a, b) => b.hits - a.hits)[0];
    if (rule) {
      suggestedCategoryId = rule.category_id;
      if (!suggestedAccountId && rule.account_id) {
        suggestedAccountId = rule.account_id;
      }
    }
  }

  return { suggestedAccountId, suggestedCategoryId };
}
