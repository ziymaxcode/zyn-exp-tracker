import { Camera, Delete, MoreHorizontal, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { createEmiPlan, saveTransaction } from '../data/repos';
import { addDaysYMD, addMonthsClampedYMD, todayIST } from '../domain/dates';
import { formatINR, formatRupeeInput, toPaise } from '../domain/money';
import type { PaymentMethod, Transaction, TransactionType } from '../domain/types';
import type { LedgerData } from '../hooks/useLedgerData';

export interface AddTransactionPrefill {
  type?: TransactionType;
  amountPaise?: number;
  accountId?: string;
  toAccountId?: string;
  categoryId?: string;
  merchant?: string;
  note?: string;
  editTx?: Transaction;
}

interface AddTransactionSheetProps {
  open: boolean;
  onClose: () => void;
  data: LedgerData;
  prefill?: AddTransactionPrefill | null;
}

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1200;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas unavailable'));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = reject;
      img.src = String(reader.result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function AddTransactionSheet({
  open,
  onClose,
  data,
  prefill,
}: AddTransactionSheetProps) {
  const today = data.today;
  const activeAccounts = useMemo(
    () => data.accounts.filter((a) => !a.archived),
    [data.accounts]
  );

  const [type, setType] = useState<TransactionType>('expense');
  const [amountStr, setAmountStr] = useState('');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [occurredOn, setOccurredOn] = useState(today);
  const [merchant, setMerchant] = useState('');
  const [note, setNote] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('upi');
  const [showRefundMenu, setShowRefundMenu] = useState(false);
  const [showKeypad, setShowKeypad] = useState(true);
  const [receiptDataUrl, setReceiptDataUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Inline "Convert to EMI" mode when selecting a credit_card or pay_later account
  const [convertToEmi, setConvertToEmi] = useState(false);
  const [emiMonths, setEmiMonths] = useState('3');
  const [emiDownStr, setEmiDownStr] = useState('');
  const [emiFeeStr, setEmiFeeStr] = useState('');
  const [emiFirstDue, setEmiFirstDue] = useState(addMonthsClampedYMD(today, 1));
  const [emiPayFromId, setEmiPayFromId] = useState('');

  useEffect(() => {
    if (!open) return;
    const edit = prefill?.editTx;
    const defaultAcc =
      prefill?.accountId ??
      edit?.account_id ??
      data.settings.default_account_id ??
      activeAccounts[0]?.id ??
      '';
    const bankAcc =
      activeAccounts.find((a) => a.type === 'bank')?.id ??
      activeAccounts.find((a) => a.include_in_spendable)?.id ??
      defaultAcc;

    setType(edit?.type ?? prefill?.type ?? 'expense');
    setAmountStr(
      edit ? formatRupeeInput(edit.amount_paise) : prefill?.amountPaise ? formatRupeeInput(prefill.amountPaise) : ''
    );
    setAccountId(defaultAcc);
    setToAccountId(edit?.to_account_id ?? prefill?.toAccountId ?? (activeAccounts.find((a) => a.id !== defaultAcc)?.id ?? ''));
    setCategoryId(edit?.category_id ?? prefill?.categoryId ?? '');
    setOccurredOn(edit?.occurred_on ?? today);
    setMerchant(edit?.merchant ?? prefill?.merchant ?? '');
    setNote(edit?.note ?? prefill?.note ?? '');
    setPaymentMethod(edit?.payment_method ?? 'upi');
    setShowRefundMenu(false);
    setShowKeypad(true);
    setReceiptDataUrl(null);
    setConvertToEmi(false);
    setEmiMonths('3');
    setEmiDownStr('');
    setEmiFeeStr('');
    setEmiFirstDue(addMonthsClampedYMD(today, 1));
    setEmiPayFromId(bankAcc);
  }, [open, prefill, activeAccounts, data.settings.default_account_id, today]);

  // Frequent categories sorted by usage count
  const availableCategories = useMemo(() => {
    const kind = type === 'income' ? 'income' : 'expense';
    const freq: Record<string, number> = {};
    for (const tx of data.transactions.slice(0, 120)) {
      if (tx.category_id) freq[tx.category_id] = (freq[tx.category_id] ?? 0) + 1;
    }
    return data.categories
      .filter((c) => c.kind === kind && !c.is_system)
      .sort((a, b) => (freq[b.id] ?? 0) - (freq[a.id] ?? 0) || a.sort_order - b.sort_order);
  }, [data.categories, data.transactions, type]);

  const selectedAccount = data.accountsMap[accountId];
  const supportsEmi =
    !prefill?.editTx &&
    type === 'expense' &&
    selectedAccount &&
    (selectedAccount.type === 'credit_card' || selectedAccount.type === 'pay_later');

  if (!open) return null;

  const amountPaise = toPaise(amountStr);

  const handleKey = (key: string) => {
    if (key === 'del') {
      setAmountStr((prev) => prev.slice(0, -1));
      return;
    }
    if (key === '.') {
      if (amountStr.includes('.')) return;
      setAmountStr((prev) => (prev ? prev + '.' : '0.'));
      return;
    }
    if (amountStr.includes('.') && amountStr.split('.')[1].length >= 2) return;
    if (amountStr.length >= 10) return;
    setAmountStr((prev) => (prev === '0' ? key : prev + key));
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file);
      setReceiptDataUrl(compressed);
      toast.success('Receipt attached locally');
    } catch {
      toast.error('Could not attach receipt');
    }
  };

  const handleSave = async (addAnother: boolean) => {
    if (amountPaise <= 0) {
      toast.error('Enter an amount greater than ₹0');
      return;
    }
    if (!accountId) {
      toast.error('Select an account');
      return;
    }
    if (type === 'transfer' && (!toAccountId || toAccountId === accountId)) {
      toast.error('Select a different destination account');
      return;
    }

    setSaving(true);
    try {
      if (convertToEmi && supportsEmi && selectedAccount) {
        const months = Math.max(1, parseInt(emiMonths, 10) || 3);
        const downPaise = toPaise(emiDownStr);
        const feePaise = toPaise(emiFeeStr);
        await createEmiPlan({
          kind: selectedAccount.type === 'credit_card' ? 'card_emi' : 'pay_later',
          providerAccountId: selectedAccount.id,
          itemName: merchant.trim() || 'EMI Purchase',
          categoryId: categoryId || null,
          itemPricePaise: amountPaise,
          downPaymentPaise: downPaise,
          feePaise,
          installmentsCount: months,
          firstDueOn: emiFirstDue,
          payFromAccountId: emiPayFromId || null,
          purchaseOn: occurredOn,
          notes: note,
        });
        toast.success(`Created ${months}-month EMI plan`);
      } else {
        await saveTransaction({
          id: prefill?.editTx?.id,
          type,
          amount_paise: amountPaise,
          account_id: accountId,
          to_account_id: type === 'transfer' ? toAccountId : null,
          category_id: type === 'transfer' ? null : categoryId || availableCategories[0]?.id || null,
          merchant: merchant.trim() || null,
          note: note.trim() || null,
          payment_method:
            selectedAccount?.type === 'credit_card'
              ? 'card'
              : selectedAccount?.type === 'cash'
              ? 'cash'
              : paymentMethod,
          occurred_on: occurredOn,
          receiptDataUrl,
        });

        // In-app budget alert check (80% / 100%)
        if (type === 'expense') {
          const targetCat = categoryId || availableCategories[0]?.id;
          const overallBudget = data.budgetProgress.find((b) => b.budget.category_id === null);
          const catBudget = targetCat
            ? data.budgetProgress.find(
                (b) =>
                  b.budget.category_id === targetCat ||
                  b.budget.category_id === data.categoriesMap[targetCat]?.parent_id
              )
            : undefined;
          const checkAlert = (label: string, spent: number, cap: number) => {
            if (cap <= 0) return;
            const pct = ((spent + amountPaise) / cap) * 100;
            if (pct >= 100) toast.warning(`${label} budget exceeded (${Math.round(pct)}%)`);
            else if (pct >= 80) toast.warning(`${label} budget reached ${Math.round(pct)}%`);
          };
          if (catBudget) {
            const cName = data.categoriesMap[catBudget.budget.category_id!]?.name ?? 'Category';
            checkAlert(cName, catBudget.spentPaise, catBudget.budget.amount_paise);
          } else if (overallBudget) {
            checkAlert('Monthly', overallBudget.spentPaise, overallBudget.budget.amount_paise);
          }
        }

        toast.success(
          prefill?.editTx
            ? 'Transaction updated'
            : `${type === 'transfer' ? 'Transfer' : type === 'income' ? 'Income' : type === 'refund' ? 'Refund' : 'Expense'} ${formatINR(amountPaise)} saved`
        );
      }

      if (addAnother) {
        setAmountStr('');
        setMerchant('');
        setNote('');
        setReceiptDataUrl(null);
        setConvertToEmi(false);
      } else {
        onClose();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save transaction');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={prefill?.editTx ? 'Edit transaction' : 'Add transaction'}
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[94vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-2.5 sm:hidden" />

        {/* Header: Segmented Type + Refund overflow + Close */}
        <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-2 border-b border-slate-100 dark:border-slate-800">
          <div className="flex-1 grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            {(['expense', 'income', 'transfer'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setType(t);
                  setShowRefundMenu(false);
                }}
                className={`min-h-[38px] rounded-lg text-xs font-semibold capitalize transition whitespace-nowrap ${
                  type === t
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="relative flex items-center gap-1">
            <button
              type="button"
              aria-label="More transaction types"
              onClick={() => setShowRefundMenu((v) => !v)}
              className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl transition ${
                type === 'refund'
                  ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                  : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <MoreHorizontal className="h-5 w-5" />
            </button>
            {showRefundMenu && (
              <div className="absolute right-10 top-11 z-20 w-44 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-lg p-1">
                <button
                  type="button"
                  onClick={() => {
                    setType('refund');
                    setShowRefundMenu(false);
                  }}
                  className="w-full text-left px-3 py-2 text-xs font-medium rounded-lg text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  Refund / Cashback
                </button>
              </div>
            )}
            <button
              type="button"
              aria-label="Close add transaction"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto px-4 py-3 space-y-3.5">
          {/* Hero Amount Display */}
          <div className="flex items-center justify-between gap-2 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-4 py-2.5">
            <div className="flex items-baseline gap-1.5 min-w-0 flex-1">
              <span className="text-2xl font-semibold text-slate-400">₹</span>
              <input
                type="text"
                inputMode="decimal"
                aria-label="Amount in rupees"
                placeholder="0"
                value={amountStr}
                onChange={(e) => {
                  const v = e.target.value.replace(/[^0-9.]/g, '');
                  setAmountStr(v);
                }}
                className="w-full bg-transparent text-3xl font-bold font-money text-slate-900 dark:text-white focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowKeypad((k) => !k)}
              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 px-2.5 py-1.5 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-950/50 whitespace-nowrap shrink-0"
            >
              {showKeypad ? 'Hide pad' : 'Keypad'}
            </button>
          </div>

          {/* Built-in Compact Numeric Keypad placed immediately below Amount for one-handed Android entry */}
          {showKeypad && (
            <div className="grid grid-cols-4 gap-1.5" aria-label="Numeric keypad">
              {['1', '2', '3', 'del', '4', '5', '6', '00', '7', '8', '9', '.', '0'].map((k) => {
                if (k === 'del') {
                  return (
                    <button
                      key={k}
                      type="button"
                      aria-label="Backspace digit"
                      onClick={() => handleKey('del')}
                      className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center active:scale-95 transition"
                    >
                      <Delete className="h-4 w-4" />
                    </button>
                  );
                }
                if (k === '00') {
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => {
                        handleKey('0');
                        handleKey('0');
                      }}
                      className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-semibold font-money text-slate-700 dark:text-slate-200 active:scale-95 transition"
                    >
                      00
                    </button>
                  );
                }
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => handleKey(k)}
                    className={`min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 text-base font-semibold font-money text-slate-900 dark:text-white active:scale-95 transition ${
                      k === '0' ? 'col-span-4' : ''
                    }`}
                  >
                    {k}
                  </button>
                );
              })}
            </div>
          )}

          {/* Account & Transfer Destination */}
          <div className={`grid gap-2.5 ${type === 'transfer' ? 'grid-cols-2' : 'grid-cols-1'}`}>
            <div>
              <label
                htmlFor="tx-account"
                className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1"
              >
                {type === 'income' || type === 'refund' ? 'To Account' : 'From Account'}
              </label>
              <select
                id="tx-account"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white"
              >
                {activeAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({acc.type.replace('_', ' ')})
                  </option>
                ))}
              </select>
            </div>

            {type === 'transfer' && (
              <div>
                <label
                  htmlFor="tx-to-account"
                  className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1"
                >
                  To Account
                </label>
                <select
                  id="tx-to-account"
                  value={toAccountId}
                  onChange={(e) => setToAccountId(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white"
                >
                  {activeAccounts
                    .filter((a) => a.id !== accountId)
                    .map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({acc.type.replace('_', ' ')})
                      </option>
                    ))}
                </select>
              </div>
            )}
          </div>

          {/* Inline Convert to EMI Toggle for Credit Cards & Pay-Later */}
          {supportsEmi && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3 space-y-3 bg-slate-50/70 dark:bg-slate-800/40">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    Convert to EMI
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Split into monthly installments on {selectedAccount.name}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={convertToEmi}
                  onClick={() => setConvertToEmi((v) => !v)}
                  className={`h-7 w-12 rounded-full p-1 transition-colors ${
                    convertToEmi ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      convertToEmi ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {convertToEmi && (
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Installments</label>
                    <input
                      type="number"
                      min={2}
                      max={36}
                      value={emiMonths}
                      onChange={(e) => setEmiMonths(e.target.value)}
                      className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-money"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Extra Fees / Interest (₹)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="0"
                      value={emiFeeStr}
                      onChange={(e) => setEmiFeeStr(e.target.value)}
                      className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-money"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Down Payment (₹)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="0"
                      value={emiDownStr}
                      onChange={(e) => setEmiDownStr(e.target.value)}
                      className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-money"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">First Due Date</label>
                    <input
                      type="date"
                      value={emiFirstDue}
                      onChange={(e) => setEmiFirstDue(e.target.value)}
                      className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Category Selector Chips (Frequent First) */}
          {type !== 'transfer' && (
            <div>
              <span className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                Category
              </span>
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
                {availableCategories.slice(0, 12).map((cat) => {
                  const selected = (categoryId || availableCategories[0]?.id) === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategoryId(cat.id)}
                      className={`min-h-[38px] px-3 rounded-xl text-xs font-medium transition whitespace-nowrap shrink-0 border ${
                        selected
                          ? 'bg-slate-900 dark:bg-emerald-600 text-white border-transparent'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {cat.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Merchant + Date Quick Chips */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="tx-merchant"
                className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1"
              >
                Merchant / Payee
              </label>
              <input
                id="tx-merchant"
                type="text"
                placeholder="e.g. Swiggy, Amazon, Rent"
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label
                htmlFor="tx-date"
                className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1"
              >
                Date
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setOccurredOn(todayIST())}
                  className={`min-h-[44px] px-2.5 rounded-xl text-xs font-medium border whitespace-nowrap ${
                    occurredOn === today
                      ? 'bg-slate-900 dark:bg-slate-700 text-white border-transparent'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setOccurredOn(addDaysYMD(today, -1))}
                  className={`min-h-[44px] px-2.5 rounded-xl text-xs font-medium border whitespace-nowrap ${
                    occurredOn === addDaysYMD(today, -1)
                      ? 'bg-slate-900 dark:bg-slate-700 text-white border-transparent'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Yest.
                </button>
                <input
                  id="tx-date"
                  type="date"
                  value={occurredOn}
                  onChange={(e) => setOccurredOn(e.target.value)}
                  className="flex-1 min-w-0 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>
          </div>

          {/* Note + Payment Method + Receipt */}
          <div className="flex items-center gap-2">
            <input
              type="text"
              aria-label="Note"
              placeholder="Note (optional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="flex-1 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white"
            />
            <select
              aria-label="Payment method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
              className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs text-slate-700 dark:text-slate-200"
            >
              <option value="upi">UPI</option>
              <option value="card">Card</option>
              <option value="netbanking">Bank</option>
              <option value="cash">Cash</option>
              <option value="other">Other</option>
            </select>
            <label
              className={`min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border cursor-pointer ${
                receiptDataUrl
                  ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
              title="Attach receipt photo"
            >
              <Camera className="h-4 w-4" />
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => void handleFileChange(e)}
              />
            </label>
          </div>
        </div>

        {/* Sticky Action Footer */}
        <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2 pb-safe">
          {!prefill?.editTx && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave(true)}
              className="min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Save & add
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave(false)}
            className="flex-1 min-h-[48px] rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-sm font-semibold hover:bg-slate-800 dark:hover:bg-emerald-500 active:scale-[0.98] transition"
          >
            {saving ? 'Saving…' : prefill?.editTx ? 'Update' : convertToEmi ? 'Create EMI Plan' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
