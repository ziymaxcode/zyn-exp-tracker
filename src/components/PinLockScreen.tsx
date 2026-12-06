import { Delete, Lock } from 'lucide-react';
import { useState } from 'react';
import { verifyLocalPin } from '../lib/security';

export function PinLockScreen({ onUnlock }: { onUnlock: () => void }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);

  const handleDigit = (d: string) => {
    if (pin.length >= 6 || checking) return;
    setError('');
    setPin((prev) => prev + d);
  };

  const handleBackspace = () => {
    if (checking) return;
    setError('');
    setPin((prev) => prev.slice(0, -1));
  };

  const handleSubmit = async () => {
    if (pin.length < 4 || checking) return;
    setChecking(true);
    const ok = await verifyLocalPin(pin);
    setChecking(false);
    if (ok) {
      setPin('');
      onUnlock();
    } else {
      setError('Incorrect PIN. Please try again.');
      setPin('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950 text-white px-6">
      <div className="w-full max-w-xs flex flex-col items-center">
        <div className="h-14 w-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="mt-5 text-xl font-semibold tracking-tight">Expense Tracker Locked</h1>
        <p className="mt-1.5 text-sm text-slate-400 text-center">
          Enter your 4–6 digit PIN to view your balances
        </p>

        <div className="mt-6 flex items-center gap-3" aria-label="PIN progress">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <span
              key={idx}
              className={`h-3 w-3 rounded-full transition-colors ${
                idx < pin.length ? 'bg-emerald-400' : 'bg-slate-700'
              }`}
            />
          ))}
        </div>

        {error && (
          <p className="mt-3 text-xs font-medium text-rose-400" role="alert">
            {error}
          </p>
        )}

        <div className="mt-8 grid grid-cols-3 gap-3 w-full">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleDigit(digit)}
              className="min-h-[56px] rounded-2xl bg-slate-900 border border-slate-800 text-xl font-semibold font-money hover:bg-slate-800 active:scale-95 transition"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            aria-label="Backspace"
            onClick={handleBackspace}
            className="min-h-[56px] rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-300 hover:bg-slate-800 active:scale-95 transition"
          >
            <Delete className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => handleDigit('0')}
            className="min-h-[56px] rounded-2xl bg-slate-900 border border-slate-800 text-xl font-semibold font-money hover:bg-slate-800 active:scale-95 transition"
          >
            0
          </button>
          <button
            type="button"
            disabled={pin.length < 4 || checking}
            onClick={() => void handleSubmit()}
            className="min-h-[56px] rounded-2xl bg-emerald-600 disabled:bg-slate-800 disabled:text-slate-500 text-sm font-semibold hover:bg-emerald-500 active:scale-95 transition"
          >
            Unlock
          </button>
        </div>
      </div>
    </div>
  );
}
