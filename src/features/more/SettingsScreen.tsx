import { Cloud, Download, FileSpreadsheet, Lock, LogOut, RefreshCw, RotateCcw, Shield, Upload } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { PWAInstallButton } from '../../components/PWAInstallButton';
import { updateSettings } from '../../data/repos';
import { resetToCleanLedger } from '../../data/seed';
import { formatINR } from '../../domain/money';
import type { LedgerData } from '../../hooks/useLedgerData';
import type { CloudSyncStatus } from '../../lib/cloudSync';
import {
  commitCsvImport,
  exportFullJsonBackup,
  exportTransactionsCsv,
  exportWorkbookExcel,
  parseCsvForImport,
  restoreFromJsonBackup,
  type CsvImportPreviewRow,
} from '../../lib/exportImport';
import { clearLocalPin, hasLocalPin, setLocalPin } from '../../lib/security';

export function SettingsScreen({
  data,
  dark,
  onToggleTheme,
  ownerEmail,
  syncStatus,
  onSyncNow,
  onSignOut,
}: {
  data: LedgerData;
  dark: boolean;
  onToggleTheme: () => void;
  ownerEmail: string;
  syncStatus: CloudSyncStatus;
  onSyncNow: () => void;
  onSignOut: () => void;
}) {
  const [pinEnabled, setPinEnabled] = useState(() => hasLocalPin());
  const [pinInput, setPinInput] = useState('');

  const [csvAccountId, setCsvAccountId] = useState(
    data.settings.default_account_id ?? data.accounts[0]?.id ?? ''
  );
  const effectiveCsvAccountId =
    data.accounts.some((a) => !a.archived && a.id === csvAccountId)
      ? csvAccountId
      : data.settings.default_account_id ?? data.accounts[0]?.id ?? '';
  const [csvPreview, setCsvPreview] = useState<CsvImportPreviewRow[] | null>(null);

  const handleSetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4,6}$/.test(pinInput)) {
      toast.error('PIN must be 4 to 6 digits');
      return;
    }
    await setLocalPin(pinInput);
    await updateSettings({ pin_enabled: true });
    setPinEnabled(true);
    setPinInput('');
    toast.success('Local PIN lock enabled');
  };

  const handleRemovePin = async () => {
    clearLocalPin();
    await updateSettings({ pin_enabled: false });
    setPinEnabled(false);
    toast('PIN lock removed');
  };

  const handleCsvFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseCsvForImport(text, effectiveCsvAccountId, data.transactions);
    setCsvPreview(parsed.preview);
    toast.info(`Parsed ${parsed.preview.length} rows — review before importing`);
    e.target.value = '';
  };

  const handleCommitCsv = async () => {
    if (!csvPreview) return;
    const { imported, skipped } = await commitCsvImport(csvPreview, effectiveCsvAccountId, true);
    toast.success(`Imported ${imported} entries (${skipped} duplicates skipped)`);
    setCsvPreview(null);
  };

  const handleJsonRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const merged = await restoreFromJsonBackup(text);
      toast.success(`Restored ${merged} records using last-write-wins merge`);
    } catch {
      toast.error('Invalid backup JSON file');
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl lg:text-2xl font-bold text-slate-900 dark:text-white">Settings</h1>
        <p className="text-xs text-slate-500">
          Private single-owner ledger · {data.outboxCount} local changes pending sync
        </p>
      </div>

      {/* Private Account & Cloud Sync */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Cloud className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Private Account & Cloud Sync
          </h2>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              {ownerEmail}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {syncStatus.state === 'syncing'
                ? 'Syncing private ledger…'
                : syncStatus.state === 'offline'
                ? 'Offline — changes stay queued on this device'
                : syncStatus.state === 'error'
                ? 'Sync paused — will retry automatically'
                : syncStatus.lastSyncedAt
                ? `Synced ${new Date(syncStatus.lastSyncedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}`
                : 'Connected to private Firestore vault'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onSyncNow}
              disabled={syncStatus.state === 'syncing'}
              className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncStatus.state === 'syncing' ? 'animate-spin' : ''}`}
              />
              <span>Sync Now</span>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[40px] px-3.5 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-600 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-rose-50 dark:hover:bg-rose-950/40"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </section>

      {/* Android PWA Install & Appearance */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
          App & Appearance
        </h2>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-white">
              Install as Android App
            </p>
            <p className="text-xs text-slate-500">
              Works fully offline with home-screen shortcuts for Add & Upcoming
            </p>
          </div>
          <PWAInstallButton />
        </div>

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-white">Dark Theme</p>
            <p className="text-xs text-slate-500">Optimized for OLED displays and night entry</p>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
          >
            {dark ? 'Switch to Light' : 'Switch to Dark'}
          </button>
        </div>
      </section>

      {/* Security & Privacy */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Security & Privacy
          </h2>
        </div>

        {pinEnabled ? (
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-white">
                PIN Lock Active (Auto-lock 60s)
              </p>
              <p className="text-xs text-slate-500">
                Hashed locally via PBKDF2 WebCrypto; PIN never leaves your device.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleRemovePin()}
              className="min-h-[40px] px-3.5 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-600 text-xs font-semibold"
            >
              Disable PIN
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSetPin(e)} className="flex flex-wrap items-center gap-2">
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              placeholder="Set 4–6 digit PIN"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
              className="w-44 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm font-money"
            />
            <button
              type="submit"
              className="min-h-[42px] px-4 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Enable PIN Lock</span>
            </button>
          </form>
        )}

        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Note: Local IndexedDB relies on your Android device storage encryption. Keep your phone
          screen lock enabled. Zero third-party analytics or trackers are included.
        </p>
      </section>

      {/* Import / Export / Backup */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
          Export, Import & Backup
        </h2>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() =>
              exportTransactionsCsv(data.transactions, data.accountsMap, data.categoriesMap)
            }
            className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() =>
              void exportWorkbookExcel(data.accountsMap, data.categoriesMap, data.balances)
            }
            className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
            <span>Export Excel (.xlsx)</span>
          </button>

          <button
            type="button"
            onClick={() => void exportFullJsonBackup()}
            className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Backup JSON</span>
          </button>

          <label className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
            <Upload className="h-3.5 w-3.5" />
            <span>Restore JSON</span>
            <input
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => void handleJsonRestore(e)}
            />
          </label>
        </div>

        {/* CSV Import with Duplicate Detection */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            Import CSV (auto-dedupes existing rows)
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Target account for CSV import"
              value={effectiveCsvAccountId}
              onChange={(e) => setCsvAccountId(e.target.value)}
              className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs"
            >
              {data.accounts
                .filter((a) => !a.archived)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
            <label className="min-h-[40px] px-3.5 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              <span>Choose CSV</span>
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => void handleCsvFile(e)}
              />
            </label>
          </div>

          {csvPreview && (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span>
                  {csvPreview.length} rows found ·{' '}
                  <strong>{csvPreview.filter((r) => r.isDuplicate).length}</strong> duplicates will be
                  skipped
                </span>
                <button
                  type="button"
                  onClick={() => void handleCommitCsv()}
                  className="min-h-[34px] px-3 rounded-lg bg-emerald-600 text-white font-semibold"
                >
                  Commit Import
                </button>
              </div>
              <div className="max-h-36 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 text-[11px]">
                {csvPreview.slice(0, 8).map((r) => (
                  <div key={r.rowIndex} className="py-1 flex items-center justify-between">
                    <span>
                      {r.date} · {r.merchant} {r.isDuplicate ? '(Duplicate)' : ''}
                    </span>
                    <span className="font-money font-semibold">{formatINR(r.amountPaise)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Ledger Data Reset */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Reset Local Ledger</h2>
        <p className="text-xs text-slate-500">
          Clear all local accounts, transactions, and rules to start fresh with default categories
          and a ₹0 Cash account.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={async () => {
              await resetToCleanLedger();
              toast.success('Local ledger cleared');
            }}
            className="min-h-[42px] px-4 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-600 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Local Data</span>
          </button>
        </div>
      </section>
    </div>
  );
}
