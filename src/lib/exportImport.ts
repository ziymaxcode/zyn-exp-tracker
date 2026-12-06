import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { db } from '../data/db';
import { saveTransaction } from '../data/repos';
import { formatRupeeInput, toPaise } from '../domain/money';
import { findDuplicateTransaction } from '../domain/smsParser';
import type { Account, BaseEntity, Category, Transaction, TransactionType } from '../domain/types';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportTransactionsCsv(
  transactions: Transaction[],
  accountsMap: Record<string, Account>,
  categoriesMap: Record<string, Category>
): void {
  const rows = transactions.map((t) => ({
    date: t.occurred_on,
    type: t.type,
    amount: formatRupeeInput(t.amount_paise),
    account: accountsMap[t.account_id]?.name ?? t.account_id,
    to_account: t.to_account_id ? (accountsMap[t.to_account_id]?.name ?? t.to_account_id) : '',
    category: t.category_id ? (categoriesMap[t.category_id]?.name ?? '') : '',
    merchant: t.merchant ?? '',
    note: t.note ?? '',
    payment_method: t.payment_method ?? '',
    external_ref: t.external_ref ?? '',
    source: t.source,
  }));

  const csv = Papa.unparse(rows);
  triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), `expense-tracker-${new Date().toISOString().slice(0, 10)}.csv`);
}

export async function exportWorkbookExcel(
  accountsMap: Record<string, Account>,
  categoriesMap: Record<string, Category>,
  balances: Record<string, number>
): Promise<void> {
  const [txs, accounts, emiPlans, sips, budgets] = await Promise.all([
    db.transactions.toArray(),
    db.accounts.toArray(),
    db.emi_plans.toArray(),
    db.sip_plans.toArray(),
    db.budgets.toArray(),
  ]);

  const wb = XLSX.utils.book_new();

  const txRows = txs
    .filter((t) => t.deleted_at === null)
    .map((t) => ({
      Date: t.occurred_on,
      Type: t.type,
      Amount_INR: t.amount_paise / 100,
      Account: accountsMap[t.account_id]?.name ?? '',
      To_Account: t.to_account_id ? (accountsMap[t.to_account_id]?.name ?? '') : '',
      Category: t.category_id ? (categoriesMap[t.category_id]?.name ?? '') : '',
      Merchant: t.merchant ?? '',
      Note: t.note ?? '',
      Ref: t.external_ref ?? '',
    }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(txRows), 'Transactions');

  const accRows = accounts
    .filter((a) => a.deleted_at === null)
    .map((a) => ({
      Name: a.name,
      Type: a.type,
      Balance_INR: (balances[a.id] ?? 0) / 100,
      Spendable: a.include_in_spendable ? 'Yes' : 'No',
      Limit_INR: a.credit_limit_paise ? a.credit_limit_paise / 100 : '',
    }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(accRows), 'Accounts');

  const emiRows = emiPlans
    .filter((e) => e.deleted_at === null)
    .map((e) => ({
      Item: e.item_name,
      Kind: e.kind,
      Provider: accountsMap[e.provider_account_id]?.name ?? '',
      Item_Price_INR: e.item_price_paise / 100,
      Extra_Fees_INR: e.fee_paise / 100,
      Installments: e.installments_count,
      Status: e.status,
    }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(emiRows), 'EMIs');

  const sipRows = sips
    .filter((s) => s.deleted_at === null)
    .map((s) => ({
      Fund: s.name,
      Platform: s.platform ?? '',
      Monthly_INR: s.amount_paise / 100,
      Debit_Day: s.debit_day,
      Status: s.status,
    }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sipRows), 'SIPs');

  const budgetRows = budgets
    .filter((b) => b.deleted_at === null)
    .map((b) => ({
      Month: b.month,
      Category: b.category_id ? (categoriesMap[b.category_id]?.name ?? '') : 'Overall',
      Cap_INR: b.amount_paise / 100,
    }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(budgetRows), 'Budgets');

  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  triggerDownload(
    new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `expense-tracker-workbook-${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

export async function exportFullJsonBackup(): Promise<void> {
  const payload = {
    version: 1,
    exported_at: new Date().toISOString(),
    tables: {
      accounts: await db.accounts.toArray(),
      categories: await db.categories.toArray(),
      tags: await db.tags.toArray(),
      transaction_tags: await db.transaction_tags.toArray(),
      transactions: await db.transactions.toArray(),
      merchant_rules: await db.merchant_rules.toArray(),
      recurring_rules: await db.recurring_rules.toArray(),
      scheduled_items: await db.scheduled_items.toArray(),
      budgets: await db.budgets.toArray(),
      goals: await db.goals.toArray(),
      emi_plans: await db.emi_plans.toArray(),
      emi_installments: await db.emi_installments.toArray(),
      sip_plans: await db.sip_plans.toArray(),
      sip_amount_history: await db.sip_amount_history.toArray(),
      investment_valuations: await db.investment_valuations.toArray(),
      settings: await db.settings.toArray(),
      sms_drafts: await db.sms_drafts.toArray(),
    },
  };
  const json = JSON.stringify(payload, null, 2);
  triggerDownload(
    new Blob([json], { type: 'application/json' }),
    `expense-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`
  );
}

async function mergeLwwTable(tableName: string, rows: unknown): Promise<number> {
  if (!Array.isArray(rows)) return 0;
  const table = db.table<BaseEntity, string>(tableName);
  let merged = 0;
  for (const item of rows) {
    const row = item as BaseEntity;
    if (!row || typeof row.id !== 'string') continue;
    const local = await table.get(row.id);
    if (!local || (row.client_updated_at && row.client_updated_at >= local.client_updated_at)) {
      await table.put(row);
      merged += 1;
    }
  }
  return merged;
}

export async function restoreFromJsonBackup(fileText: string): Promise<number> {
  const parsed = JSON.parse(fileText) as { tables?: Record<string, unknown> };
  if (!parsed?.tables) throw new Error('Invalid backup JSON file');
  const t = parsed.tables;
  const tableNames = [
    'accounts',
    'categories',
    'transactions',
    'budgets',
    'goals',
    'emi_plans',
    'emi_installments',
    'sip_plans',
    'sip_amount_history',
    'investment_valuations',
    'recurring_rules',
    'scheduled_items',
    'merchant_rules',
    'settings',
  ];
  let count = 0;
  for (const name of tableNames) {
    count += await mergeLwwTable(name, t[name]);
  }
  return count;
}

export interface CsvImportPreviewRow {
  rowIndex: number;
  date: string;
  amountPaise: number;
  type: TransactionType;
  merchant: string;
  externalRef: string | null;
  isDuplicate: boolean;
}

export function parseCsvForImport(
  csvText: string,
  accountId: string,
  existingTransactions: Transaction[]
): { headers: string[]; rows: Record<string, string>[]; preview: CsvImportPreviewRow[] } {
  const result = Papa.parse<Record<string, string>>(csvText, {
    header: true,
    skipEmptyLines: true,
  });
  const headers = result.meta.fields ?? [];
  const rows = result.data ?? [];

  const preview: CsvImportPreviewRow[] = [];
  rows.forEach((row, idx) => {
    const dateVal = row.date || row.Date || row.occurred_on || '';
    const amountVal = row.amount || row.Amount || row.Amount_INR || '';
    const typeRaw = (row.type || row.Type || 'expense').toLowerCase();
    const merchant = row.merchant || row.Merchant || row.description || row.Description || 'Imported Entry';
    const ref = row.external_ref || row.Ref || row.ref || null;

    const amountPaise = Math.abs(toPaise(amountVal));
    if (!dateVal || !/^\d{4}-\d{2}-\d{2}$/.test(dateVal.trim()) || amountPaise <= 0) return;

    const type: TransactionType =
      typeRaw === 'income' || typeRaw === 'credit'
        ? 'income'
        : typeRaw === 'refund'
        ? 'refund'
        : 'expense';

    const dup = findDuplicateTransaction(
      {
        accountId,
        amountPaise,
        occurredOn: dateVal.trim(),
        merchant,
        externalRef: ref,
      },
      existingTransactions
    );

    preview.push({
      rowIndex: idx,
      date: dateVal.trim(),
      amountPaise,
      type,
      merchant,
      externalRef: ref,
      isDuplicate: Boolean(dup),
    });
  });

  return { headers, rows, preview };
}

export async function commitCsvImport(
  preview: CsvImportPreviewRow[],
  accountId: string,
  skipDuplicates = true
): Promise<{ imported: number; skipped: number }> {
  let imported = 0;
  let skipped = 0;
  for (const row of preview) {
    if (skipDuplicates && row.isDuplicate) {
      skipped += 1;
      continue;
    }
    await saveTransaction({
      type: row.type,
      amount_paise: row.amountPaise,
      account_id: accountId,
      merchant: row.merchant,
      occurred_on: row.date,
      source: 'import',
      external_ref: row.externalRef,
    });
    imported += 1;
  }
  return { imported, skipped };
}
