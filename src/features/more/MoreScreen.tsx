import {
  ArrowLeft,
  BarChart3,
  CalendarClock,
  ChevronRight,
  MessageSquareText,
  Settings,
  Target,
} from 'lucide-react';
import type { TransactionFilterPreset } from '../../App';
import type { AddTransactionPrefill } from '../../components/AddTransactionSheet';
import { PWAInstallButton } from '../../components/PWAInstallButton';
import type { LedgerData } from '../../hooks/useLedgerData';
import type { CloudSyncStatus } from '../../lib/cloudSync';
import { BudgetsRecurringScreen } from './BudgetsRecurringScreen';
import { ReportsScreen } from './ReportsScreen';
import { SettingsScreen } from './SettingsScreen';
import { SmsInboxScreen } from './SmsInboxScreen';
import { UpcomingScreen } from './UpcomingScreen';

export type MoreView = 'menu' | 'upcoming' | 'budgets' | 'reports' | 'sms' | 'settings';

interface MoreScreenProps {
  data: LedgerData;
  hidden: boolean;
  view: MoreView;
  onChangeView: (view: MoreView) => void;
  onOpenAdd: (prefill?: AddTransactionPrefill) => void;
  onDrillToTransactions: (preset: TransactionFilterPreset) => void;
  dark: boolean;
  onToggleTheme: () => void;
  ownerEmail: string;
  syncStatus: CloudSyncStatus;
  onSyncNow: () => void;
  onSignOut: () => void;
}

export function MoreScreen({
  data,
  hidden,
  view,
  onChangeView,
  onOpenAdd,
  onDrillToTransactions,
  dark,
  onToggleTheme,
  ownerEmail,
  syncStatus,
  onSyncNow,
  onSignOut,
}: MoreScreenProps) {
  if (view === 'menu') {
    const items: Array<{
      id: MoreView;
      title: string;
      desc: string;
      icon: typeof CalendarClock;
      meta?: string;
    }> = [
      {
        id: 'upcoming',
        title: 'Upcoming Dues',
        desc: 'Merged timeline & calendar for bills, EMIs, SIPs, and cards',
        icon: CalendarClock,
      },
      {
        id: 'budgets',
        title: 'Budgets & Recurring',
        desc: 'Monthly spending caps, salary cycle day, and repeating bills',
        icon: Target,
      },
      {
        id: 'reports',
        title: 'Reports & Analytics',
        desc: 'Category donut, income vs spending, top merchants, Indian FY',
        icon: BarChart3,
      },
      {
        id: 'sms',
        title: 'SMS Review Inbox',
        desc: 'Parse Indian bank/UPI alerts into drafts without storing raw SMS',
        icon: MessageSquareText,
        meta: data.pendingSmsCount > 0 ? `${data.pendingSmsCount} to review` : undefined,
      },
      {
        id: 'settings',
        title: 'Settings, Security & Backup',
        desc: 'PIN lock, CSV/Excel export, JSON backup, theme, and Android install',
        icon: Settings,
      },
    ];

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">More</h1>
            <p className="text-xs text-slate-500">Planning, analytics, SMS capture, and data tools</p>
          </div>
          <PWAInstallButton compact />
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeView(item.id)}
                className="w-full px-4 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="h-10 w-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      {item.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {item.desc}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {item.meta && (
                    <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      {item.meta}
                    </span>
                  )}
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={() => onChangeView('menu')}
        className="lg:hidden min-h-[40px] inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>All tools</span>
      </button>

      {view === 'upcoming' && (
        <UpcomingScreen data={data} hidden={hidden} onOpenAdd={onOpenAdd} />
      )}
      {view === 'budgets' && <BudgetsRecurringScreen data={data} hidden={hidden} />}
      {view === 'reports' && (
        <ReportsScreen
          data={data}
          hidden={hidden}
          onDrillToTransactions={onDrillToTransactions}
        />
      )}
      {view === 'sms' && <SmsInboxScreen data={data} />}
      {view === 'settings' && (
        <SettingsScreen
          data={data}
          dark={dark}
          onToggleTheme={onToggleTheme}
          ownerEmail={ownerEmail}
          syncStatus={syncStatus}
          onSyncNow={onSyncNow}
          onSignOut={onSignOut}
        />
      )}
    </div>
  );
}
