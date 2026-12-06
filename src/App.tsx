import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  ArrowLeftRight,
  BarChart3,
  CalendarClock,
  CreditCard,
  Eye,
  EyeOff,
  Home,
  LayoutGrid,
  LogOut,
  MessageSquareText,
  Moon,
  PiggyBank,
  Plus,
  ReceiptIndianRupee,
  Settings,
  Sun,
  Target,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { AddTransactionSheet, type AddTransactionPrefill } from './components/AddTransactionSheet';
import { AuthGateScreen } from './components/AuthGateScreen';
import { PinLockScreen } from './components/PinLockScreen';
import { OfflineBanner, PWAInstallButton } from './components/PWAInstallButton';
import { SafeToSpendSheet } from './components/SafeToSpendSheet';
import { updateSettings } from './data/repos';
import { ensureSeeded } from './data/seed';
import { DashboardScreen } from './features/dashboard/DashboardScreen';
import { MoneyScreen, type MoneySegment } from './features/money/MoneyScreen';
import { MoreScreen, type MoreView } from './features/more/MoreScreen';
import { TransactionsScreen } from './features/transactions/TransactionsScreen';
import { useLedgerData } from './hooks/useLedgerData';
import { pushOutboxToCloud, startCloudSync, type CloudSyncStatus } from './lib/cloudSync';
import { auth, isAuthorizedOwner } from './lib/firebase';
import { hasLocalPin } from './lib/security';

export type PrimaryTab = 'home' | 'transactions' | 'money' | 'more';

export interface TransactionFilterPreset {
  categoryId?: string;
  accountId?: string;
  search?: string;
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus>({
    state: 'idle',
    lastSyncedAt: null,
  });

  const [ready, setReady] = useState(false);
  const [locked, setLocked] = useState(() => hasLocalPin());
  const [dark, setDark] = useState(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.classList.contains('dark');
    }
    return false;
  });

  const [tab, setTab] = useState<PrimaryTab>('home');
  const [moneySegment, setMoneySegment] = useState<MoneySegment>('accounts');
  const [moreView, setMoreView] = useState<MoreView>('menu');
  const [txFilterPreset, setTxFilterPreset] = useState<TransactionFilterPreset | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [addPrefill, setAddPrefill] = useState<AddTransactionPrefill | null>(null);
  const [stsOpen, setStsOpen] = useState(false);

  const ownerAuthorized = isAuthorizedOwner(user);
  const { loading, data } = useLedgerData();

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsubAuth;
  }, []);

  useEffect(() => {
    if (!authReady || !ownerAuthorized || !user) return;

    let cancelled = false;
    let unsubSync: (() => void) | null = null;

    ensureSeeded()
      .then(async () => {
        if (cancelled) return;
        setReady(true);
        unsubSync = await startCloudSync(user, (st) => {
          if (!cancelled) setSyncStatus(st);
        });
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) setReady(true);
      });

    // Handle Android PWA shortcut query parameters (?action=add or ?tab=upcoming)
    const params = new URLSearchParams(window.location.search);
    if (params.get('action') === 'add') {
      setAddOpen(true);
    } else if (params.get('tab') === 'upcoming') {
      setTab('more');
      setMoreView('upcoming');
    }

    const onPwaUpdate = () => {
      toast('New version ready', {
        action: {
          label: 'Reload',
          onClick: () => window.location.reload(),
        },
      });
    };
    window.addEventListener('pwa-update-available', onPwaUpdate);

    return () => {
      cancelled = true;
      window.removeEventListener('pwa-update-available', onPwaUpdate);
      if (unsubSync) unsubSync();
    };
  }, [authReady, ownerAuthorized, user]);

  // Debounced cloud outbox flush whenever local writes are queued
  useEffect(() => {
    if (!authReady || !ownerAuthorized || !user || !data || data.outboxCount === 0) return;
    const timer = window.setTimeout(() => {
      void pushOutboxToCloud(user.uid)
        .then((pushed) => {
          if (pushed > 0) {
            setSyncStatus({ state: 'synced', lastSyncedAt: new Date().toISOString() });
          }
        })
        .catch((err) => {
          setSyncStatus({
            state: 'error',
            lastSyncedAt: null,
            errorMessage: err instanceof Error ? err.message : 'Sync error',
          });
        });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [authReady, ownerAuthorized, user, data?.outboxCount]);

  // Flush queued changes automatically when reconnecting online
  useEffect(() => {
    if (!authReady || !ownerAuthorized || !user) return;
    const onOnline = () => {
      void pushOutboxToCloud(user.uid).then(() => {
        setSyncStatus({ state: 'synced', lastSyncedAt: new Date().toISOString() });
      });
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [authReady, ownerAuthorized, user]);

  // Auto-lock after 60s in background when PIN is enabled
  useEffect(() => {
    let hiddenAt: number | null = null;
    const onVis = () => {
      if (!hasLocalPin()) return;
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
      } else if (document.visibilityState === 'visible' && hiddenAt) {
        const elapsed = (Date.now() - hiddenAt) / 1000;
        const threshold = data?.settings.auto_lock_seconds ?? 60;
        if (elapsed >= threshold) {
          setLocked(true);
        }
        hiddenAt = null;
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [data?.settings.auto_lock_seconds]);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem('et_theme', next ? 'dark' : 'light');
    } catch {
      // ignore storage failure
    }
  };

  const toggleHideBalances = () => {
    if (!data) return;
    void updateSettings({ hide_all_balances: !data.settings.hide_all_balances });
  };

  const openAddSheet = (prefill?: AddTransactionPrefill) => {
    setAddPrefill(prefill ?? null);
    setAddOpen(true);
  };

  const navigateToFilteredTransactions = (preset: TransactionFilterPreset) => {
    setTxFilterPreset(preset);
    setTab('transactions');
  };

  const handleSyncNow = async () => {
    if (!user) return;
    setSyncStatus((prev) => ({ ...prev, state: 'syncing' }));
    try {
      const pushed = await pushOutboxToCloud(user.uid);
      setSyncStatus({ state: 'synced', lastSyncedAt: new Date().toISOString() });
      toast.success(pushed > 0 ? `Synced ${pushed} changes to cloud` : 'Ledger is up to date');
    } catch {
      setSyncStatus((prev) => ({ ...prev, state: 'error', errorMessage: 'Could not sync' }));
      toast.error('Cloud sync failed');
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    toast('Signed out');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <div className="h-8 w-8 rounded-full border-2 border-slate-300 dark:border-slate-700 border-t-slate-900 dark:border-t-emerald-500 animate-spin" />
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <Toaster position="top-center" richColors />
        <AuthGateScreen mode="signin" />
      </>
    );
  }

  if (!ownerAuthorized) {
    return (
      <>
        <Toaster position="top-center" richColors />
        <AuthGateScreen mode="unauthorized" user={user} />
      </>
    );
  }

  if (locked) {
    return (
      <>
        <Toaster position="top-center" richColors />
        <PinLockScreen onUnlock={() => setLocked(false)} />
      </>
    );
  }

  const hideBalances = Boolean(data?.settings.hide_all_balances);

  const pageTitle =
    tab === 'home'
      ? 'Expense Tracker'
      : tab === 'transactions'
      ? 'Transactions'
      : tab === 'money'
      ? moneySegment === 'accounts'
        ? 'Accounts'
        : moneySegment === 'cards'
        ? 'Credit Cards'
        : moneySegment === 'emis'
        ? 'EMIs & Pay-Later'
        : moneySegment === 'sips'
        ? 'SIPs & Investments'
        : 'Savings & Goals'
      : moreView === 'menu'
      ? 'More'
      : moreView === 'upcoming'
      ? 'Upcoming Dues'
      : moreView === 'budgets'
      ? 'Budgets & Recurring'
      : moreView === 'reports'
      ? 'Reports & Analytics'
      : moreView === 'sms'
      ? 'SMS Review Inbox'
      : 'Settings';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      <Toaster position="top-center" richColors />

      {/* Desktop Left Sidebar (256px) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 px-4 py-5">
        <div className="flex items-center justify-between px-2 mb-6">
          <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
            Expense Tracker
          </span>
        </div>

        <button
          type="button"
          onClick={() => openAddSheet()}
          className="mb-5 w-full min-h-[44px] rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-slate-800 dark:hover:bg-emerald-500 transition"
        >
          <Plus className="h-4 w-4" />
          <span>Add Entry</span>
        </button>

        <nav className="flex-1 overflow-y-auto space-y-1" aria-label="Primary navigation">
          {[
            { id: 'home', label: 'Dashboard', icon: Home, active: tab === 'home', onClick: () => setTab('home') },
            { id: 'tx', label: 'Transactions', icon: ArrowLeftRight, active: tab === 'transactions', onClick: () => setTab('transactions') },
            { id: 'acc', label: 'Accounts', icon: Wallet, active: tab === 'money' && moneySegment === 'accounts', onClick: () => { setTab('money'); setMoneySegment('accounts'); } },
            { id: 'cards', label: 'Credit Cards', icon: CreditCard, active: tab === 'money' && moneySegment === 'cards', onClick: () => { setTab('money'); setMoneySegment('cards'); } },
            { id: 'emis', label: 'EMIs & Pay-Later', icon: ReceiptIndianRupee, active: tab === 'money' && moneySegment === 'emis', onClick: () => { setTab('money'); setMoneySegment('emis'); } },
            { id: 'sips', label: 'SIPs', icon: TrendingUp, active: tab === 'money' && moneySegment === 'sips', onClick: () => { setTab('money'); setMoneySegment('sips'); } },
            { id: 'savings', label: 'Savings & Goals', icon: PiggyBank, active: tab === 'money' && moneySegment === 'savings', onClick: () => { setTab('money'); setMoneySegment('savings'); } },
            { id: 'upcoming', label: 'Upcoming Dues', icon: CalendarClock, active: tab === 'more' && moreView === 'upcoming', onClick: () => { setTab('more'); setMoreView('upcoming'); } },
            { id: 'budgets', label: 'Budgets & Recurring', icon: Target, active: tab === 'more' && moreView === 'budgets', onClick: () => { setTab('more'); setMoreView('budgets'); } },
            { id: 'reports', label: 'Reports', icon: BarChart3, active: tab === 'more' && moreView === 'reports', onClick: () => { setTab('more'); setMoreView('reports'); } },
            { id: 'sms', label: 'SMS Inbox', icon: MessageSquareText, active: tab === 'more' && moreView === 'sms', onClick: () => { setTab('more'); setMoreView('sms'); }, count: data?.pendingSmsCount ?? 0 },
            { id: 'settings', label: 'Settings', icon: Settings, active: tab === 'more' && moreView === 'settings', onClick: () => { setTab('more'); setMoreView('settings'); } },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className={`w-full min-h-[40px] px-3 rounded-xl text-sm font-medium flex items-center justify-between transition whitespace-nowrap ${
                  item.active
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className={`h-4 w-4 ${item.active ? 'text-emerald-600 dark:text-emerald-400' : ''}`} />
                  <span>{item.label}</span>
                </span>
                {item.count ? (
                  <span className="text-xs font-money font-semibold text-emerald-600 dark:text-emerald-400">
                    {item.count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="pt-4 mt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleHideBalances}
              aria-label={hideBalances ? 'Show balances' : 'Hide balances'}
              className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {hideBalances ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              <span>{hideBalances ? 'Show' : 'Hide'}</span>
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              aria-label="Sign out"
              title="Sign out"
              className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
          <PWAInstallButton compact />
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile Top App Bar (56px height) */}
        <header className="lg:hidden sticky top-0 z-30 h-14 px-4 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <h1 className="text-base font-bold tracking-tight text-slate-900 dark:text-white truncate">
            {pageTitle}
          </h1>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              aria-label={hideBalances ? 'Show balances' : 'Hide balances'}
              onClick={toggleHideBalances}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {hideBalances ? <Eye className="h-5 w-5" /> : <EyeOff className="h-5 w-5" />}
            </button>
            <button
              type="button"
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              onClick={toggleTheme}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
            </button>
          </div>
        </header>

        {/* Scrollable Screen Viewport */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 lg:pt-7 pb-24 lg:pb-10">
          {!ready || loading || !data ? (
            <div className="space-y-4 animate-pulse" aria-busy="true">
              <div className="h-36 rounded-3xl bg-slate-200 dark:bg-slate-800" />
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-24 rounded-2xl bg-slate-200 dark:bg-slate-800" />
                ))}
              </div>
              <div className="h-48 rounded-2xl bg-slate-200 dark:bg-slate-800" />
            </div>
          ) : (
            <>
              {tab === 'home' && (
                <DashboardScreen
                  data={data}
                  hidden={hideBalances}
                  onOpenSafeToSpend={() => setStsOpen(true)}
                  onOpenAdd={openAddSheet}
                  onNavigateMoney={(seg) => {
                    setMoneySegment(seg);
                    setTab('money');
                  }}
                  onNavigateMore={(view) => {
                    setMoreView(view);
                    setTab('more');
                  }}
                  onNavigateTransactions={() => setTab('transactions')}
                />
              )}

              {tab === 'transactions' && (
                <TransactionsScreen
                  data={data}
                  hidden={hideBalances}
                  preset={txFilterPreset}
                  onClearPreset={() => setTxFilterPreset(null)}
                  onEdit={(tx) => openAddSheet({ editTx: tx })}
                  onAdd={() => openAddSheet()}
                />
              )}

              {tab === 'money' && (
                <MoneyScreen
                  data={data}
                  hidden={hideBalances}
                  segment={moneySegment}
                  onChangeSegment={setMoneySegment}
                  onOpenAdd={openAddSheet}
                  onViewAccountTransactions={(accountId) =>
                    navigateToFilteredTransactions({ accountId })
                  }
                />
              )}

              {tab === 'more' && (
                <MoreScreen
                  data={data}
                  hidden={hideBalances}
                  view={moreView}
                  onChangeView={setMoreView}
                  onOpenAdd={openAddSheet}
                  onDrillToTransactions={navigateToFilteredTransactions}
                  dark={dark}
                  onToggleTheme={toggleTheme}
                  ownerEmail={user.email ?? ''}
                  syncStatus={syncStatus}
                  onSyncNow={() => void handleSyncNow()}
                  onSignOut={() => void handleSignOut()}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Android Mobile Fixed Bottom Tab Bar (64px height; 56+64=120px <= 14.2% of 844px) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-5 items-center h-16 px-1">
          <button
            type="button"
            onClick={() => setTab('home')}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition ${
              tab === 'home'
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Home className="h-5 w-5" />
            <span>Home</span>
          </button>

          <button
            type="button"
            onClick={() => setTab('transactions')}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition ${
              tab === 'transactions'
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <ArrowLeftRight className="h-5 w-5" />
            <span>History</span>
          </button>

          <div className="flex items-center justify-center">
            <button
              type="button"
              aria-label="Add transaction"
              onClick={() => openAddSheet()}
              className="h-12 w-12 rounded-2xl bg-slate-900 dark:bg-emerald-600 text-white shadow-md flex items-center justify-center active:scale-95 transition"
            >
              <Plus className="h-6 w-6" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setTab('money')}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition ${
              tab === 'money'
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Wallet className="h-5 w-5" />
            <span>Money</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTab('more');
              setMoreView('menu');
            }}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition relative ${
              tab === 'more'
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <LayoutGrid className="h-5 w-5" />
            <span>More</span>
          </button>
        </div>
      </nav>

      <OfflineBanner />

      {data && (
        <>
          <SafeToSpendSheet
            open={stsOpen}
            onClose={() => setStsOpen(false)}
            breakdown={data.safeToSpend}
            settings={data.settings}
            hidden={hideBalances}
          />
          <AddTransactionSheet
            open={addOpen}
            onClose={() => setAddOpen(false)}
            data={data}
            prefill={addPrefill}
          />
        </>
      )}
    </div>
  );
}
