import { Download, Plus, Search, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import type { TransactionFilterPreset } from '../../App';
import { restoreTransaction, softDeleteTransaction } from '../../data/repos';
import { formatDisplayDate } from '../../domain/dates';
import { formatINR, maskAmount } from '../../domain/money';
import type { Transaction, TransactionType } from '../../domain/types';
import type { LedgerData } from '../../hooks/useLedgerData';
import { exportTransactionsCsv } from '../../lib/exportImport';

interface TransactionsScreenProps {
  data: LedgerData;
  hidden: boolean;
  preset: TransactionFilterPreset | null;
  onClearPreset: () => void;
  onEdit: (tx: Transaction) => void;
  onAdd: () => void;
}

export function TransactionsScreen({
  data,
  hidden,
  preset,
  onClearPreset,
  onEdit,
  onAdd,
}: TransactionsScreenProps) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [accountFilter, setAccountFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [visibleCount, setVisibleCount] = useState(60);

  useEffect(() => {
    if (!preset) return;
    if (preset.categoryId) setCategoryFilter(preset.categoryId);
    if (preset.accountId) setAccountFilter(preset.accountId);
    if (preset.search) setSearch(preset.search);
    onClearPreset();
  }, [preset, onClearPreset]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.transactions.filter((tx) => {
      if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
      if (
        accountFilter !== 'all' &&
        tx.account_id !== accountFilter &&
        tx.to_account_id !== accountFilter
      ) {
        return false;
      }
      if (categoryFilter !== 'all') {
        const cat = tx.category_id ? data.categoriesMap[tx.category_id] : null;
        if (tx.category_id !== categoryFilter && cat?.parent_id !== categoryFilter) {
          return false;
        }
      }
      if (q) {
        const hay = [
          tx.merchant ?? '',
          tx.note ?? '',
          String(tx.amount_paise / 100),
          data.accountsMap[tx.account_id]?.name ?? '',
          tx.category_id ? data.categoriesMap[tx.category_id]?.name ?? '' : '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.transactions, data.accountsMap, data.categoriesMap, typeFilter, accountFilter, categoryFilter, search]);

  const grouped = useMemo(() => {
    const slice = filtered.slice(0, visibleCount);
    const map = new Map<string, { date: string; netSpendPaise: number; items: Transaction[] }>();
    for (const tx of slice) {
      let bucket = map.get(tx.occurred_on);
      if (!bucket) {
        bucket = { date: tx.occurred_on, netSpendPaise: 0, items: [] };
        map.set(tx.occurred_on, bucket);
      }
      bucket.items.push(tx);
      if (tx.type === 'expense') bucket.netSpendPaise += tx.amount_paise;
      if (tx.type === 'refund') bucket.netSpendPaise -= tx.amount_paise;
    }
    return Array.from(map.values());
  }, [filtered, visibleCount]);

  const fmt = (paise: number) => maskAmount(formatINR(paise), hidden);

  const handleDelete = async (tx: Transaction) => {
    await softDeleteTransaction(tx.id);
    toast('Transaction deleted', {
      action: {
        label: 'Undo',
        onClick: () => {
          void restoreTransaction(tx.id);
        },
      },
    });
  };

  const hasFilters =
    typeFilter !== 'all' || accountFilter !== 'all' || categoryFilter !== 'all' || search.trim() !== '';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl lg:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Transactions
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {filtered.length} entries · tap to edit
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => exportTransactionsCsv(filtered, data.accountsMap, data.categoriesMap)}
            className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={onAdd}
            className="min-h-[42px] px-3.5 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add</span>
          </button>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
        <div className="relative">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            aria-label="Search transactions"
            placeholder="Search merchant, note, or amount…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full min-h-[44px] pl-10 pr-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 overflow-x-auto no-scrollbar">
            {(['all', 'expense', 'income', 'transfer', 'refund'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium capitalize whitespace-nowrap transition ${
                  typeFilter === t
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by account"
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs text-slate-700 dark:text-slate-200"
          >
            <option value="all">All accounts</option>
            {data.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs text-slate-700 dark:text-slate-200"
          >
            <option value="all">All categories</option>
            {data.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setTypeFilter('all');
                setAccountFilter('all');
                setCategoryFilter('all');
              }}
              className="min-h-[40px] px-2.5 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 inline-flex items-center gap-1 hover:bg-rose-50 dark:hover:bg-rose-950/40"
            >
              <X className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Grouped Transaction List */}
      {grouped.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">No matching entries</p>
          <p className="text-xs text-slate-500">
            Adjust your filters or add a new transaction to see it here.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {grouped.map((group) => (
            <section
              key={group.date}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden"
            >
              <div className="px-4 py-2.5 bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  {formatDisplayDate(group.date, data.today)}
                </span>
                {group.netSpendPaise > 0 && (
                  <span className="font-money text-slate-500 dark:text-slate-400">
                    Spent {fmt(group.netSpendPaise)}
                  </span>
                )}
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {group.items.map((tx) => {
                  const acc = data.accountsMap[tx.account_id];
                  const toAcc = tx.to_account_id ? data.accountsMap[tx.to_account_id] : null;
                  const cat = tx.category_id ? data.categoriesMap[tx.category_id] : null;
                  const isCredit = tx.type === 'income' || tx.type === 'refund';

                  return (
                    <div
                      key={tx.id}
                      className="px-4 py-3 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/30 transition"
                    >
                      <button
                        type="button"
                        onClick={() => onEdit(tx)}
                        className="flex-1 min-w-0 text-left"
                      >
                        <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                          {tx.merchant || cat?.name || (tx.type === 'transfer' ? 'Transfer' : 'Transaction')}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {tx.type === 'transfer'
                            ? `${acc?.name ?? ''} → ${toAcc?.name ?? ''}`
                            : `${cat?.name ?? 'Uncategorized'} · ${acc?.name ?? ''}`}
                          {tx.note ? ` · ${tx.note}` : ''}
                        </p>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-sm font-semibold font-money ${
                            isCredit
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : tx.type === 'transfer'
                              ? 'text-slate-500 dark:text-slate-400'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {tx.type === 'transfer'
                            ? fmt(tx.amount_paise)
                            : isCredit
                            ? `+${fmt(tx.amount_paise)}`
                            : `−${fmt(tx.amount_paise)}`}
                        </span>
                        <button
                          type="button"
                          aria-label={`Delete ${tx.merchant || 'transaction'}`}
                          onClick={() => void handleDelete(tx)}
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}

          {filtered.length > visibleCount && (
            <button
              type="button"
              onClick={() => setVisibleCount((n) => n + 60)}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              Load more ({filtered.length - visibleCount} remaining)
            </button>
          )}
        </div>
      )}
    </div>
  );
}
