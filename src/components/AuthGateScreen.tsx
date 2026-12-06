import { signInWithPopup, signOut, type User } from 'firebase/auth';
import { Lock, LogOut, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { auth, googleProvider } from '../lib/firebase';

interface AuthGateScreenProps {
  mode: 'signin' | 'unauthorized';
  user?: User | null;
}

export function AuthGateScreen({ mode, user }: AuthGateScreenProps) {
  const [busy, setBusy] = useState(false);

  const handleGoogleSignIn = async () => {
    setBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled';
      if (!msg.includes('popup-closed-by-user')) {
        toast.error('Unable to sign in. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    try {
      await signOut(auth);
      toast('Signed out');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-5">
      <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-7 shadow-sm space-y-6">
        <div className="space-y-3 text-center">
          <div
            className={`mx-auto h-12 w-12 rounded-2xl flex items-center justify-center ${
              mode === 'unauthorized'
                ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400'
                : 'bg-slate-900 dark:bg-emerald-600 text-white'
            }`}
          >
            {mode === 'unauthorized' ? (
              <ShieldAlert className="h-6 w-6" />
            ) : (
              <Lock className="h-5 w-5" />
            )}
          </div>

          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              {mode === 'unauthorized' ? 'Access Restricted' : 'Expense Tracker'}
            </h1>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {mode === 'unauthorized'
                ? `Signed in as ${user?.email ?? 'an unauthorized account'}. This personal ledger is locked strictly to its owner.`
                : 'Sign in with your authorized Google account to unlock your private ledger and cloud sync.'}
            </p>
          </div>
        </div>

        {mode === 'unauthorized' ? (
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSignOut()}
              className="w-full min-h-[46px] px-4 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition"
            >
              <LogOut className="h-4 w-4" />
              <span>{busy ? 'Signing out…' : 'Sign Out & Switch Account'}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleGoogleSignIn()}
              className="w-full min-h-[48px] px-4 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2.5 transition"
            >
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.48-1.73 4.35-5.27 4.35-3.17 0-5.76-2.63-5.76-5.88s2.59-5.88 5.76-5.88c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.78 4.14 14.68 3.2 12.17 3.2 7.21 3.2 3.2 7.22 3.2 12.18s4.01 8.98 8.97 8.98c5.18 0 8.61-3.64 8.61-8.77 0-.59-.07-1.04-.15-1.29z"
                />
              </svg>
              <span>{busy ? 'Signing in…' : 'Continue with Google'}</span>
            </button>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Single-owner lock · Private Firestore sync</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
