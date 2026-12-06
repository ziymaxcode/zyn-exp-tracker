import { Check, ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { acceptSmsDraft, ingestSmsTextToDraft, rejectSmsDraft } from '../../data/repos';
import { formatINR } from '../../domain/money';
import type { LedgerData } from '../../hooks/useLedgerData';

export function SmsInboxScreen({ data }: { data: LedgerData }) {
  const [rawInput, setRawInput] = useState('');
  const [accountOverride, setAccountOverride] = useState<Record<string, string>>({});
  const [categoryOverride, setCategoryOverride] = useState<Record<string, string>>({});

  const pendingDrafts = data.smsDrafts.filter((d) => d.status === 'pending');

  const handleParse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawInput.trim()) return;
    const draft = await ingestSmsTextToDraft(rawInput);
    // Discard raw SMS immediately from memory/state
    setRawInput('');
    if (!draft) {
      toast.info('Ignored — not a recognized bank/UPI alert (OTPs & promos are skipped)');
      return;
    }
    toast.success(`Parsed ${formatINR(draft.parsed_amount_paise)} into Review Inbox`);
  };

  const cards = data.accounts.filter((a) => !a.archived && a.type === 'credit_card');
  const bankAcc = data.accounts.find((a) => !a.archived && a.type === 'bank');

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl lg:text-2xl font-bold text-slate-900 dark:text-white">
          SMS Review Inbox
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>Raw SMS text is parsed in memory and immediately discarded — never stored.</span>
        </p>
      </div>

      {/* Paste / Test Bank SMS Parser */}
      <form
        onSubmit={(e) => void handleParse(e)}
        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3"
      >
        <label htmlFor="sms-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
          Paste Indian Bank / UPI / Card SMS
        </label>
        <textarea
          id="sms-input"
          rows={3}
          value={rawInput}
          onChange={(e) => setRawInput(e.target.value)}
          placeholder="Paste a bank debit, UPI, or credit card spend SMS…"
          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-sm text-slate-900 dark:text-white"
        />
        <div className="flex items-center justify-end">
          <button
            type="submit"
            disabled={!rawInput.trim()}
            className="min-h-[42px] px-4 rounded-xl bg-slate-900 dark:bg-emerald-600 disabled:opacity-40 text-white text-xs font-semibold"
          >
            Parse into Draft
          </button>
        </div>
      </form>

      {/* Pending Drafts to Review */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
          To Review ({pendingDrafts.length})
        </h2>

        {pendingDrafts.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">Inbox is clear</p>
            <p className="text-xs text-slate-500 mt-1">
              Parsed SMS alerts appear here for 1-tap approval before posting to your ledger.
            </p>
          </div>
        ) : (
          pendingDrafts.map((draft) => {
            const chosenAccount =
              accountOverride[draft.id] ??
              (draft.is_card_bill_payment ? bankAcc?.id : draft.suggested_account_id) ??
              data.settings.default_account_id ??
              data.accounts[0]?.id ??
              '';
            const chosenCategory =
              categoryOverride[draft.id] ?? draft.suggested_category_id ?? 'cat-others';

            const matchedCard = cards.find((c) => c.last4 && c.last4 === draft.account_last4) ?? cards[0];

            return (
              <article
                key={draft.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {draft.merchant ?? 'Bank Alert'}
                    </p>
                    <p className="text-xs text-slate-500">
                      {draft.is_card_bill_payment
                        ? 'Suggested Transfer (Card Bill Payment)'
                        : draft.direction === 'credit'
                        ? 'Credit'
                        : 'Debit'}
                      {draft.account_last4 ? ` · •••• ${draft.account_last4}` : ''}
                      {draft.ref_no ? ` · Ref ${draft.ref_no}` : ''}
                    </p>
                    {draft.duplicate_of && (
                      <p className="mt-1 text-xs font-semibold text-amber-600">
                        Possible duplicate of an existing transaction
                      </p>
                    )}
                  </div>
                  <span className="text-base font-bold font-money text-slate-900 dark:text-white">
                    {formatINR(draft.parsed_amount_paise)}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    aria-label="Draft account"
                    value={chosenAccount}
                    onChange={(e) =>
                      setAccountOverride((prev) => ({ ...prev, [draft.id]: e.target.value }))
                    }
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

                  {!draft.is_card_bill_payment && (
                    <select
                      aria-label="Draft category"
                      value={chosenCategory}
                      onChange={(e) =>
                        setCategoryOverride((prev) => ({ ...prev, [draft.id]: e.target.value }))
                      }
                      className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs"
                    >
                      {data.categories
                        .filter((c) => c.kind === (draft.direction === 'credit' ? 'income' : 'expense'))
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                    </select>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await rejectSmsDraft(draft.id);
                      toast('Draft dismissed');
                    }}
                    className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 inline-flex items-center gap-1"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Reject</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await acceptSmsDraft(draft.id, {
                        accountId: chosenAccount,
                        toAccountId: draft.is_card_bill_payment ? matchedCard?.id : null,
                        categoryId: draft.is_card_bill_payment ? null : chosenCategory,
                        merchant: draft.merchant ?? 'SMS Transaction',
                        asTransfer: Boolean(draft.is_card_bill_payment),
                      });
                      toast.success('Posted draft to ledger');
                    }}
                    className="min-h-[40px] px-4 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Accept & Post</span>
                  </button>
                </div>
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}
