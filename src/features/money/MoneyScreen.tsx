import type { AddTransactionPrefill } from '../../components/AddTransactionSheet';
import type { LedgerData } from '../../hooks/useLedgerData';
import { AccountsView } from './AccountsView';
import { CreditCardsView } from './CreditCardsView';
import { EmiView } from './EmiView';
import { SavingsView } from './SavingsView';
import { SipsView } from './SipsView';

export type MoneySegment = 'accounts' | 'cards' | 'emis' | 'sips' | 'savings';

interface MoneyScreenProps {
  data: LedgerData;
  hidden: boolean;
  segment: MoneySegment;
  onChangeSegment: (seg: MoneySegment) => void;
  onOpenAdd: (prefill?: AddTransactionPrefill) => void;
  onViewAccountTransactions: (accountId: string) => void;
}

const SEGMENTS: Array<{ id: MoneySegment; label: string }> = [
  { id: 'accounts', label: 'Accounts' },
  { id: 'cards', label: 'Cards' },
  { id: 'emis', label: 'EMIs' },
  { id: 'sips', label: 'SIPs' },
  { id: 'savings', label: 'Savings' },
];

export function MoneyScreen({
  data,
  hidden,
  segment,
  onChangeSegment,
  onOpenAdd,
  onViewAccountTransactions,
}: MoneyScreenProps) {
  return (
    <div className="space-y-5">
      {/* Segmented switcher (mobile + desktop) */}
      <div className="flex items-center gap-1 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-800/80 overflow-x-auto no-scrollbar">
        {SEGMENTS.map((seg) => (
          <button
            key={seg.id}
            type="button"
            onClick={() => onChangeSegment(seg.id)}
            className={`flex-1 min-h-[40px] px-3 rounded-xl text-xs font-semibold transition whitespace-nowrap ${
              segment === seg.id
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {seg.label}
          </button>
        ))}
      </div>

      {segment === 'accounts' && (
        <AccountsView
          data={data}
          hidden={hidden}
          onViewTransactions={onViewAccountTransactions}
        />
      )}
      {segment === 'cards' && (
        <CreditCardsView
          data={data}
          hidden={hidden}
          onOpenPayment={(prefill) => onOpenAdd(prefill)}
          onViewTransactions={onViewAccountTransactions}
        />
      )}
      {segment === 'emis' && <EmiView data={data} hidden={hidden} />}
      {segment === 'sips' && (
        <SipsView data={data} hidden={hidden} onOpenTopUp={(prefill) => onOpenAdd(prefill)} />
      )}
      {segment === 'savings' && (
        <SavingsView data={data} hidden={hidden} onOpenTransfer={(prefill) => onOpenAdd(prefill)} />
      )}
    </div>
  );
}
