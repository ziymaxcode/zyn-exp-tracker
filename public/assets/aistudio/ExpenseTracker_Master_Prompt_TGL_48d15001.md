# ExpenseTracker — Master Prompt (TGL)

> Paste this whole document into your AI builder. Build **milestone by milestone** (Section 17). After each milestone, stop, summarize what was built, and wait for confirmation. Do not skip ahead. Do not invent features that are not listed here.

---

## 1. Product Summary

A **private, single-user, offline-first personal finance tracker** for one person in India (currency INR). Installable PWA on Android (Phase 1), later wrapped as an Android APK with automatic SMS capture (Phase 2).

It tracks:
- Everyday income and expenses
- Several accounts: cash, bank, UPI/wallet, **savings-only account(s)**
- **Credit cards**, with billing cycle, dues, utilization and safe spending
- **Small EMIs / pay-later** (Snapmint, Simpl, LazyPay, ZestMoney, Kissht, Amazon Pay Later, Flipkart Pay Later, card EMIs, any custom provider)
- **SIPs** (money put in; the SIP app shows market value, this app shows contributions)
- Budgets, goals, recurring payments, upcoming dues, reports

Core promise: **nothing slips past you** (dues, EMIs, SIP debits) and **balances are always correct** (no double-counting of card bills, EMIs, transfers).

### Non-goals (do NOT build)
- Multi-user, sharing, teams, roles, social features
- Bank login scraping or account aggregator integration
- Large loan features (foreclosure simulators, amortization for home loans)
- Stock/mutual-fund live price feeds
- Payments of any kind

---

## 2. Tech Stack (fixed)

| Layer | Choice |
|---|---|
| App | React 18 + Vite + TypeScript (strict) |
| Styling | Tailwind CSS + shadcn/ui, lucide-react icons |
| Routing | react-router-dom v6 |
| UI state | zustand (UI only; data comes from Dexie live queries) |
| Forms | react-hook-form + zod |
| Local DB (offline) | **Dexie** (IndexedDB) + dexie-react-hooks (`useLiveQuery`) |
| Cloud DB | **Supabase** (Postgres + Auth + Storage + Edge Functions + pg_cron) |
| PWA | vite-plugin-pwa (`injectManifest` strategy) + Workbox, custom service worker |
| Charts | recharts |
| Dates | date-fns (timezone: Asia/Kolkata) |
| CSV / Excel | papaparse, xlsx (SheetJS) |
| Toasts | sonner |
| Tests | vitest (unit), Playwright (smoke, optional) |
| Hosting | Vercel or Cloudflare Pages |

Environment variables (`.env`, never commit):
```
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
VITE_VAPID_PUBLIC_KEY=
```
Edge function secrets (Supabase dashboard): `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, optional `GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_SHEET_ID`.

---

## 3. Architecture Rules (follow strictly)

1. **Local-first.** The UI reads and writes ONLY to Dexie. Components never call Supabase directly. A sync engine mirrors Dexie ↔ Supabase.
2. **Repository layer.** All writes go through `src/data/repos/*` functions that (a) write to Dexie and (b) append to the `outbox` in the **same Dexie transaction**.
3. **Money = integer paise** (`bigint` in Postgres, `number` in JS, safe up to ₹9 × 10^13). NEVER use floats for money. Format with `Intl.NumberFormat('en-IN', {style:'currency', currency:'INR'})`. Parse user input with a dedicated `toPaise()` util that handles `1,234.50`.
4. **IDs are client-generated UUIDv4** (`crypto.randomUUID()`), so offline creates never collide.
5. **Soft delete** only (`deleted_at`). All queries filter `deleted_at IS NULL`.
6. **Balances are derived, never stored.** Compute from opening balance + transactions (Section 6).
7. **Dates:** `occurred_on` is a plain `date` (local IST day). Timestamps are `timestamptz` UTC. Never mix.
8. **One pure-function core** in `src/domain/` (no React, no Dexie imports): balances, card cycles, EMI schedules, SIP schedules, safe-to-spend, budgets, SMS parser. All unit-tested.
9. Every feature must work **fully offline**, except: login, receipt upload to cloud, push delivery.
10. Strict TS, no `any`, zod-validate all form input and all data pulled from Supabase.

---

## 4. Folder Structure

```
src/
  app/            routes.tsx, App.tsx, providers
  components/     ui/ (shadcn), layout/, charts/, forms/, common/
  features/
    dashboard/  transactions/  accounts/  cards/  emi/  sip/
    savings/    budgets/  recurring/  upcoming/  reports/  settings/  lock/
  data/
    db.ts            (Dexie schema)
    repos/           (accounts, transactions, ... each exports CRUD + live queries)
    sync/            (engine.ts, push.ts, pull.ts, outbox.ts, triggers.ts)
    supabase.ts
  domain/            (pure logic + *.test.ts)
    money.ts balances.ts cardCycle.ts emi.ts sip.ts recurring.ts
    safeToSpend.ts budgets.ts quickAdd.ts smsParser.ts dedupe.ts
  lib/               format.ts, dates.ts, csv.ts, sheets.ts
  sw.ts              (service worker: precache, push, notificationclick)
supabase/
  migrations/ 0001_schema.sql 0002_rls.sql 0003_cron.sql
  functions/ send-reminders/ generate-schedule/ backup/ export-sheets/
```

---

## 5. Database Schema (Supabase Postgres)

Common columns on **every synced table**:
```sql
id uuid primary key,
user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
created_at timestamptz not null default now(),
updated_at timestamptz not null default now(),        -- SERVER time, used as pull cursor
client_updated_at timestamptz not null default now(), -- CLIENT time, used for conflict resolution
deleted_at timestamptz
```

### Tables
```sql
create table accounts (
  -- common columns,
  name text not null,
  type text not null check (type in ('cash','bank','wallet','savings','credit_card','pay_later','investment')),
  opening_balance_paise bigint not null default 0,   -- for credit_card/pay_later: 0 or negative (amount already owed)
  include_in_spendable boolean not null default true, -- false for savings/investment/credit_card/pay_later
  hidden_balance boolean not null default false,
  archived boolean not null default false,
  color text, icon text, sort_order int default 0,
  -- credit card only
  credit_limit_paise bigint, statement_day int check (statement_day between 1 and 31),
  due_day int check (due_day between 1 and 31), last4 text, network text,
  min_due_pct numeric default 5, annual_fee_paise bigint, fee_waiver_spend_paise bigint,
  -- pay_later only
  provider text
);

create table categories (
  -- common columns,
  name text not null, kind text not null check (kind in ('expense','income')),
  parent_id uuid references categories(id), icon text, color text, sort_order int default 0,
  is_system boolean default false
);

create table tags (-- common columns, name text not null);
create table transaction_tags (-- common columns, transaction_id uuid references transactions(id), tag_id uuid references tags(id));

create table transactions (
  -- common columns,
  type text not null check (type in ('expense','income','transfer','refund')),
  amount_paise bigint not null check (amount_paise > 0),
  account_id uuid not null references accounts(id),        -- source (expense/transfer) or destination (income/refund)
  to_account_id uuid references accounts(id),              -- transfer destination
  category_id uuid references categories(id),
  merchant text, note text,
  payment_method text check (payment_method in ('upi','card','cash','netbanking','other')),
  occurred_on date not null,
  status text not null default 'posted' check (status in ('posted','draft')),
  source text not null default 'manual' check (source in ('manual','sms','import','recurring','emi','sip','quickadd')),
  refund_of uuid references transactions(id),
  scheduled_item_id uuid, emi_installment_id uuid, sip_plan_id uuid,
  external_ref text,                -- UPI ref / bank ref for dedupe
  receipt_path text                 -- Supabase Storage path
);
create index on transactions (user_id, occurred_on desc);
create index on transactions (account_id);
create index on transactions (user_id, updated_at);

create table merchant_rules (-- common columns, pattern text not null, category_id uuid, account_id uuid, hits int default 0);

create table recurring_rules (
  -- common columns,
  title text not null, type text not null check (type in ('expense','income','transfer')),
  amount_paise bigint not null, account_id uuid not null references accounts(id), to_account_id uuid,
  category_id uuid, frequency text not null check (frequency in ('daily','weekly','monthly','yearly')),
  interval int not null default 1, day_of_month int, weekday int,
  start_on date not null, end_on date, auto_post boolean default false, active boolean default true
);

create table scheduled_items (  -- materialized upcoming occurrences for recurring + SIP
  -- common columns,
  kind text not null check (kind in ('recurring','sip')),
  ref_id uuid not null, due_on date not null, amount_paise bigint not null,
  status text not null default 'pending' check (status in ('pending','done','skipped')),
  transaction_id uuid,
  unique (user_id, kind, ref_id, due_on)
);

create table budgets (
  -- common columns,
  category_id uuid references categories(id),   -- null = overall monthly budget
  month date not null,                           -- first day of month
  amount_paise bigint not null, rollover boolean default false,
  unique (user_id, category_id, month)
);

create table goals (
  -- common columns,
  name text not null, target_paise bigint not null, target_date date,
  linked_account_id uuid references accounts(id),   -- a savings account
  allocated_paise bigint not null default 0, icon text, achieved boolean default false
);

create table emi_plans (   -- small EMIs / pay-later / card EMIs
  -- common columns,
  kind text not null check (kind in ('pay_later','card_emi')),
  provider_account_id uuid not null references accounts(id), -- pay_later account OR the credit card
  item_name text not null, category_id uuid,
  item_price_paise bigint not null,          -- sticker price
  down_payment_paise bigint not null default 0,
  financed_paise bigint not null,            -- item_price - down_payment
  fee_paise bigint not null default 0,       -- processing/convenience/GST/interest (total extra)
  installments_count int not null check (installments_count > 0),
  first_due_on date not null,
  pay_from_account_id uuid references accounts(id),  -- default account for installments (pay_later)
  purchase_on date not null,
  purchase_transaction_id uuid,
  status text not null default 'active' check (status in ('active','completed','cancelled')),
  notes text
);

create table emi_installments (
  -- common columns,
  plan_id uuid not null references emi_plans(id), seq int not null, due_on date not null,
  amount_paise bigint not null,
  status text not null default 'pending' check (status in ('pending','paid','skipped')),
  paid_on date, paid_transaction_id uuid, late_fee_paise bigint default 0,
  unique (user_id, plan_id, seq)
);

create table sip_plans (
  -- common columns,
  name text not null, platform text, from_account_id uuid not null references accounts(id),
  investment_account_id uuid not null references accounts(id),   -- type='investment'
  amount_paise bigint not null, debit_day int not null check (debit_day between 1 and 31),
  start_on date not null, end_on date,
  status text not null default 'active' check (status in ('active','paused','stopped'))
);
create table sip_amount_history (-- common columns, sip_plan_id uuid references sip_plans(id), effective_from date not null, amount_paise bigint not null);
create table investment_valuations (-- common columns, account_id uuid references accounts(id), as_of date not null, value_paise bigint not null);

create table settings (
  -- common columns,
  currency text default 'INR', month_start_day int default 1, fy_start_month int default 4,
  safe_to_spend_horizon text default 'month_end' check (safe_to_spend_horizon in ('month_end','next_income','7_days')),
  card_due_basis text default 'full' check (card_due_basis in ('full','billed')),
  reminders jsonb default '{"card_days_before":[3,0],"emi_days_before":[2,0],"sip_days_before":[1],"budget_alerts":[80,100]}',
  default_account_id uuid
);

-- NOT synced to Dexie (server-only):
create table push_subscriptions (id uuid primary key default gen_random_uuid(), user_id uuid default auth.uid(), endpoint text unique, p256dh text, auth text, created_at timestamptz default now());
create table notification_log (user_id uuid, dedupe_key text, sent_at timestamptz default now(), primary key (user_id, dedupe_key));

-- Phase 2 (SMS):
create table sms_drafts (
  -- common columns,
  parsed_amount_paise bigint, direction text check (direction in ('debit','credit')),
  account_last4 text, merchant text, ref_no text, balance_paise bigint, sms_received_at timestamptz,
  template_id text, suggested_category_id uuid, suggested_account_id uuid, duplicate_of uuid,
  status text default 'pending' check (status in ('pending','accepted','rejected'))
  -- NEVER store the raw SMS text
);
```

### Sync guard trigger (apply to every synced table)
```sql
create or replace function public.sync_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;                       -- immutable
    if new.client_updated_at < old.client_updated_at then
      return null;                                    -- stale write: silently ignore (last-write-wins)
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
-- for each synced table t:  create trigger t_sync_guard before insert or update on t for each row execute function sync_guard();
```

### RLS (every table incl. push_subscriptions, notification_log)
```sql
alter table <t> enable row level security;
create policy "own rows" on <t> for all
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
```
Storage bucket `receipts` (private): policy allows access only where `(storage.foldername(name))[1] = auth.uid()::text`. Path format: `{user_id}/{transaction_id}.jpg`.

**Single-user lock-down:** after creating your account, disable sign-ups in Supabase Auth settings. Auth method: email + password (plus optional magic link).

### Seed defaults (on first run, client-side, idempotent)
- **Expense categories:** Food & Dining (Groceries, Eating Out, Snacks/Tea), Transport (Fuel, Auto/Cab, Bus/Train), Bills & Utilities (Mobile, Internet, Electricity, Rent), Shopping, Health, Education, Entertainment, Subscriptions, Travel, Personal Care, Gifts & Donations, Family, **Fees & Charges** (system), **EMI Interest & Fees** (system), Others.
- **Income categories:** Salary, Business/Freelance, Interest, Refund/Cashback, Gift, Others.
- Settings row with defaults. One `cash` account named "Cash".

---

## 6. Core Accounting Rules (THE most important section)

Every account has a balance:

```
balance(account) = opening_balance
  + Σ income     where account_id = account
  + Σ refund     where account_id = account
  − Σ expense    where account_id = account
  − Σ transfer   where account_id = account        (money leaving)
  + Σ transfer   where to_account_id = account     (money arriving)
```
Only `status='posted'` and `deleted_at is null` transactions count. Drafts never count.

### Account type semantics
| Type | Balance meaning |
|---|---|
| cash / bank / wallet | Money you have. Positive. |
| savings | Money you have but **excluded from spendable**. |
| investment | Total **contributed** (SIP + lump sums). If a valuation exists, show latest valuation as "current value" and gain/loss. |
| credit_card | **Negative = amount owed.** A card expense makes it more negative. |
| pay_later | **Negative = amount owed to provider** (Snapmint, Simpl, etc.). |

### Transaction rules
1. **Expense on a credit card** → a normal expense (counts in reports on the purchase date) with `account_id = card`. Bank balance unchanged; card owes more.
2. **Credit card bill payment** → **transfer** `bank → card`. NEVER an expense (otherwise double-counted).
3. **Transfers** (bank↔bank, bank→savings, savings→bank, bank→card, bank→pay_later, bank→investment) are **never** income or expense. Excluded from all spending/income reports.
4. **Refund/cashback** → type `refund` credited to the original account; reduces that category's spend in reports (`refund_of` links the original).
5. **Interest, late fees, processing fees** → real expenses in categories "Fees & Charges" / "EMI Interest & Fees".
6. **SIP contribution** → transfer `from_account → investment account`, source `sip`. Counts toward "Invested", not spending.
7. **Savings deposit/withdrawal** → transfer to/from a savings account.

### Reports/aggregation filters
- Spending = type `expense` minus type `refund` (by category). Income = type `income`.
- `savings_rate = (income − spending) / income` for the period (SIP/savings transfers are implicitly "kept").

---

## 7. Credit Cards (module spec)

Per card: `credit_limit_paise`, `statement_day` (S), `due_day` (D), `last4`, `min_due_pct`.

**Cycle calculation (`domain/cardCycle.ts`, pure + tested):**
- `lastStatementDate`: most recent date ≤ today whose day-of-month = S (clamp to month length).
- `nextStatementDate`: next one after that.
- `dueDate` for a statement: first date after the statement date with day = D (if D < S it falls in the next month).
- **Unbilled** = card spend (expenses − refunds) with `occurred_on` in (lastStatementDate, today].
- **Statement balance (billed)** = −(card balance as of `lastStatementDate`) minus payments (transfers into the card) made after that date, floored at 0.
- **Minimum due** = `max(min_due_pct% × statement_balance, ₹0)`; show both **Full due** and **Minimum due**; warn that paying only the minimum triggers interest.
- **Utilization** = `outstanding / credit_limit` (outstanding = −balance). Color: green <30%, amber 30–60%, red >60%.
- **Interest-free days if swiped today** = days until next statement date + days from statement to due date. Provide a **"Best card to use today"** ranking (longest interest-free days; ties broken by lowest utilization).
- **Annual fee waiver progress:** spend this card-year vs `fee_waiver_spend_paise` (card-year = rolling 12 months from the card's `created_at` or user-set start).
- **Rewards/cashback:** optional per-card field logged as `refund` with category "Refund/Cashback".

**Card detail screen:** header (limit, outstanding, available), cycle bar (days to statement / due), billed vs unbilled, due date countdown, transactions this cycle, "Record payment" button (opens transfer form prefilled bank → card, amount quick-picks: Full / Minimum / Custom), EMIs running on this card.

**Dashboard "Card dues":** total outstanding across cards, nearest due date.

---

## 8. Small EMIs / Pay-Later (module spec)

Two kinds (`emi_plans.kind`):
- **pay_later** (Snapmint, Simpl, LazyPay, ZestMoney, Kissht, Amazon/Flipkart Pay Later, custom). Each provider is an `account` of type `pay_later` (created on first use by typing the name; autocomplete from existing providers).
- **card_emi** (a purchase converted to installments on a credit card; provider account = the card).

### Create-plan form (≤ 10 seconds)
Item name, provider (autocomplete), item price, down payment (optional), total extra charges (processing + convenience + GST + interest, optional), number of installments, first due date, pay-from account (default account), category, purchase date.

### What creating a plan does (single Dexie transaction + outbox)
1. `financed = item_price − down_payment`.
2. Record **purchase expense** of `item_price` in the chosen category on `purchase_on`, split as:
   - `down_payment` expense from `pay_from_account` (if > 0)
   - `financed` expense on the **provider account** (pay_later) — provider balance goes negative by `financed + fee`… see rule below.
3. **Fees/interest:** `fee_paise` is recorded as an expense in "EMI Interest & Fees" on the provider account on `purchase_on`, so the provider's owed amount = `financed + fee` = Σ installments.
4. Generate installments: `base = floor((financed + fee) / n)`; installments 1..n−1 = `base`, last = remainder (fixes rounding). Due dates monthly from `first_due_on` (clamp day to month length).
5. For **card_emi**, the same logic applies with the card as provider account (the card's outstanding already includes the purchase).

### Installment actions
- **Mark paid (one tap):**
  - pay_later → create **transfer** `pay_from_account → provider account` for the installment amount (source `emi`), set installment `paid`, `paid_on`.
  - card_emi → no new money movement (it is settled via the card bill); just mark `paid` when billed. (Optional toggle to auto-mark on the card's due date.)
- **Late fee:** "Add late fee" → expense in "Fees & Charges" on the pay-from account; stored in `late_fee_paise`.
- **Skip / reschedule due date** supported. Plan auto-`completed` when all installments are `paid`.
- **Overdue** is derived: `pending and due_on < today` (red).

### "Real cost" insight
`total_paid = down_payment + Σ installments`; `extra_cost = total_paid − item_price`. If `extra_cost > 0` show a badge **"Not actually no-cost: +₹X"**; if 0 show "No-cost ✓".

### Screens
- **EMI list:** active plans grouped by provider; each shows item, next due, remaining installments, remaining amount.
- **Provider summary:** per-provider pending total (e.g., "Snapmint ₹3,200 · Simpl ₹1,100").
- **Plan detail:** schedule table with paid/pending/overdue chips, real-cost card, notes.
- **Monthly EMI load:** Σ installments due this month, shown on dashboard.
- **Done list:** completed plans (history).

---

## 9. SIP Tracking (module spec)

- **Create SIP:** name/fund, platform (Groww, Zerodha Coin, etc.), monthly amount, debit day, from-account, start date, optional end date. Creates (or picks) an `investment` account.
- **Auto-entries:** `generate-schedule` creates `scheduled_items(kind='sip')` for the next 60 days. On/after the debit date, the item appears in "Upcoming" with **Confirm / Skip / Edit amount** (or auto-post if the user enabled it per SIP). Confirm → transfer `from_account → investment account` (source `sip`).
- **Amount changes:** `sip_amount_history` (step-up). Future schedule uses the amount effective on each due date.
- **Pause / resume / stop.** History is preserved.
- **Lump-sum top-up:** a manual transfer to the investment account.
- **Totals:** invested per SIP and overall; count of installments; first-contribution date.
- **Optional current value:** user types the value from their SIP app (`investment_valuations`); show **gain/loss = current − invested** (manual only; no scraping).
- **Reminder:** 1 day before debit, warning if the from-account balance < SIP amount.

---

## 10. Savings Accounts and Goals

- Mark an account type `savings` → `include_in_spendable = false` automatically.
- Deposits/withdrawals are transfers (withdrawal asks an optional reason tag: emergency / planned).
- **Savings card:** total saved, added this month, 6-month trend sparkline.
- **Interest credited:** log as income in category "Interest".
- **Goals:** name, target amount, optional date, linked savings account, `allocated_paise` (manually allocated from savings). Progress bar = allocated/target; show "needs ₹X/month to hit date".
- **Hide balance toggle:** per-account `hidden_balance`; shows `••••` until tap (tap = reveal 5 seconds).

---

## 11. Budgets, Recurring, Upcoming

**Budgets**
- Overall monthly budget + per-category monthly budgets (copy last month button). Optional rollover.
- Progress = spending (net of refunds) in that month's range (respect `month_start_day` for salary cycles).
- Alerts at 80% and 100%: in-app banner immediately after saving a transaction; push via reminders function.

**Recurring rules** (rent, subscriptions, salary, utility bills)
- Fields per table above. `generate-schedule` (edge function **and** a client-side idempotent run at app start) materializes `scheduled_items` for the next 60 days using `unique(user_id, kind, ref_id, due_on)`.
- Each item: **Confirm** (creates the transaction), **Skip**, or **Edit amount then confirm**. `auto_post=true` rules post themselves on the due date when the app opens (and via backend job if online).

**Upcoming (one timeline)** — merges, sorted by date:
recurring items, SIP debits, pay-later installments (pending), **card due dates** (computed), card statement dates (info only).
Views: list (This week / Next 30 days) and month calendar with dots. Overdue items pinned on top in red.

---

## 12. Dashboard and Reports

### Dashboard (home screen, top to bottom)
1. **Safe to spend** (big number) with a breakdown sheet on tap.
2. Four tiles: **Spendable**, **Card dues**, **Saved**, **Invested**.
3. **Net worth** line + small 6-month sparkline.
4. **EMI load this month** (pending installments due this month).
5. **Budget** progress (overall) + top 3 categories near limit.
6. **Upcoming (next 7 days)** list, max 5 items, with "See all".
7. This month: income / spending / savings rate; mini spending trend.
8. Recent transactions (5).

### Formulas (`domain/safeToSpend.ts`, tested)
```
spendable      = Σ balance(accounts where type in cash,bank,wallet AND include_in_spendable)
card_dues      = Σ max(0, −balance(card))          // 'full' basis (default); 'billed' basis uses statement balances only
horizon_end    = settings.safe_to_spend_horizon → month_end | next_income (from recurring income rule) | today+7
outflows       = Σ pending pay_later installments due ≤ horizon_end
               + Σ pending SIP items due ≤ horizon_end
               + Σ pending recurring expense items due ≤ horizon_end
               (card_emi installments are EXCLUDED: already inside card_dues)
safe_to_spend  = spendable − card_dues − outflows
net_worth      = Σ balance(all accounts)  // cards & pay_later are negative; investments use latest valuation if present
```
Show an explanation sheet listing each component so the number is never a mystery.

### Reports
- Category pie/donut (drill into transactions), monthly bar (income vs spending, 12 months), daily trend line, month-over-month comparison per category, top merchants, payment-method split, net worth over time, savings rate trend, card-wise spend, EMI provider outstanding, SIP invested over time.
- Period selector: this month, last month, 3/6/12 months, FY (April–March), custom.
- Every chart point is tappable → filtered transaction list.

---

## 13. Screens and UX

**Mobile-first (360–430 px), dark mode + light mode, INR en-IN formatting (lakh grouping).**

Bottom tab bar: **Home · Transactions · (+ Add) · Money · More**
- **Money** tab: segmented Accounts / Cards / EMIs / SIPs / Savings.
- **More:** Budgets, Recurring, Upcoming, Reports, Import/Export, Settings.

**Add transaction (bottom sheet, the most-used screen — must be fast):**
- Big amount with built-in numeric keypad (autofocus).
- Segmented type: Expense / Income / Transfer (refund via "⋯").
- Category chips (recent + frequent first), account selector (defaults to last used), date (default today, quick chips Today/Yesterday), merchant, note, optional tags, optional receipt photo.
- If the selected account is a card or pay_later → show "**Convert to EMI**" toggle that opens the EMI form inline.
- "Save" and "Save & add another". Haptic/toast feedback. Whole flow ≤ 3 taps for repeat entries.

**Quick-add text line** (offline, deterministic, `domain/quickAdd.ts`): `450 swiggy food hdfc` → amount 450, merchant "swiggy", category via `merchant_rules` or fuzzy match, account by name/last4 match. Shows a preview chip row to confirm.

**Transactions list:** grouped by date with daily totals; search (merchant, note, amount), filters (type, account, category, tag, date range, amount range), swipe left = delete (with undo toast), tap = edit. Infinite scroll via Dexie index range.

**Empty states, skeleton loaders, and a persistent sync-status pill** (Synced / Syncing… / Offline – N pending / Error – tap for details).

**Settings:** accounts manager, categories/tags manager, merchant rules, budgets defaults, notifications toggle (subscribe push), security (PIN, biometric, auto-lock), data (export CSV / Excel / Google Sheet, import CSV, backup now, restore), sync (force full resync, view outbox), appearance (theme), danger zone (clear local cache — never deletes server data).

---

## 14. Offline Sync Engine (`src/data/sync/`)

**Dexie schema:** one store per synced table mirroring Supabase (index on `id`, `updated_at`, `client_updated_at`, `deleted_at`, plus key FKs and `occurred_on` for transactions), plus:
- `outbox` `{++seq, table, row_id, op:'upsert'|'delete', payload, client_updated_at}`
- `sync_meta` `{table, last_pulled_at, last_pushed_at}`
- `receipt_blobs` `{transaction_id, blob, uploaded}`

**Write path (repos):** in one Dexie transaction: set `client_updated_at = now`, write the row, append to outbox. (Delete = set `deleted_at`.)

**Push:** coalesce outbox by `(table,row_id)` keeping the latest; push tables in dependency order (accounts → categories → tags → transactions → transaction_tags → recurring_rules → scheduled_items → budgets → goals → emi_plans → emi_installments → sip_plans → sip_amount_history → investment_valuations → settings → sms_drafts) using `upsert` in chunks of 200; on success remove outbox rows; on FK error retry later; on 4xx validation error move the row to a `dead_letter` view in Settings (never loop forever).

**Pull:** per table `select * where updated_at > last_pulled_at order by updated_at limit 1000` (paginate). Apply remote row only if `remote.client_updated_at >= local.client_updated_at` AND there is no pending outbox entry for that row. Advance `last_pulled_at` to the max `updated_at` seen.

**Triggers:** app start, `online` event, `visibilitychange` (to visible), 2 s after any write (debounced), every 60 s while visible, manual pull-to-refresh. Optional: Supabase Realtime channel only to *trigger* a pull.

**Initial sync on a new device:** full pull of all tables with a progress screen.
**Receipts:** compress client-side to ≤ 300 KB JPEG, keep blob in Dexie, upload when online, then set `receipt_path`.
**Conflict policy:** last-write-wins by `client_updated_at` (enforced client-side AND by the DB trigger). Acceptable because there is a single user.

---

## 15. PWA, Notifications, Security, Data

### PWA
- Manifest: name "Expense Tracker", short_name "Money", `display: standalone`, theme color, maskable icons 192/512, `shortcuts`: "Add expense", "Upcoming".
- Service worker (`sw.ts`, Workbox `injectManifest`): precache app shell, stale-while-revalidate for static assets, **never cache Supabase API responses** (data lives in Dexie), handle `push` and `notificationclick` (open `/upcoming` or the relevant screen). Auto-update with a "New version – Reload" toast.
- Request persistent storage: `navigator.storage.persist()` on first run.

### Notifications (Android Chrome web push)
- `push_subscriptions` saved after user opt-in. Edge function `send-reminders` runs daily at **08:00 IST** via pg_cron + pg_net, computes and sends (deduped through `notification_log.dedupe_key`):
  - Card due: `settings.reminders.card_days_before` (default 3 and 0 days), include amount due
  - EMI installments: 2 days before and on due date; overdue daily until paid
  - SIP: 1 day before, with low-balance warning
  - Recurring items due today
  - Budget thresholds (80/100%) and weekly summary (Sunday 20:00)
- Also fire local in-app banners for budget thresholds right after a transaction is saved.

### Security
- Supabase Auth single account, sign-ups disabled, RLS on all tables (Section 5).
- **App lock:** 4–6 digit PIN (PBKDF2 via WebCrypto, salt stored locally, PIN never sent to the server), optional **biometric via WebAuthn platform authenticator** (Android fingerprint), auto-lock after 60 s in background, lock on cold start. "Hide balances" global toggle.
- Local IndexedDB is not encrypted by the app (relies on Android device encryption) — mention this in Settings > Security.
- No third-party analytics or trackers. No console logging of financial data in production.

### Import / Export / Backup
- **CSV export** of any filtered list; **Excel export** (sheets: Transactions, Accounts, EMIs, SIPs, Budgets).
- **CSV import** with column-mapping UI (date, amount, description, debit/credit, account), duplicate detection by `(account, date, amount, normalized description)` or `external_ref`, preview before commit, imported rows marked `source='import'`.
- **Google Sheets export (optional):** Edge function `export-sheets` using a service account writes Transactions/Accounts tabs to one private sheet (overwrite mode). It is export only; the app never reads from Sheets.
- **Backup:** Edge function `backup` runs weekly (pg_cron), dumps all the user's rows to JSON in a private Storage bucket `backups/` keeping the last 8. "Backup now" and "Restore from JSON" (restore merges by id using the same last-write-wins rule) in Settings.

---

## 16. Phase 2 — Android wrapper with SMS auto-capture (build ONLY after Phase 1 is accepted)

**Wrap the same React build with Capacitor** (`@capacitor/core`, `@capacitor/android`). Sideloaded APK for personal use (no Play Store policy concerns).

- **Custom Capacitor plugin `SmsReader` (Kotlin):** permissions `READ_SMS`, `RECEIVE_SMS`; `BroadcastReceiver` for new SMS (`SMS_RECEIVED`), a `ContentResolver` query for one-time inbox import (last 90 days, only senders matching bank/UPI sender-ID patterns). Pass only `{sender, body, timestamp}` to JS in memory.
- **Parser `domain/smsParser.ts`** (pure, template-based, heavily unit-tested with sample messages): extract amount, direction (debit/credit), account/card last4, merchant/payee, UPI/bank ref number, balance, date. Include templates for common Indian banks (HDFC, SBI, ICICI, Axis, Kotak, Canara, BoB, IDFC, Federal, PNB), UPI apps, and card-spend alerts; unknown formats are ignored (never guess).
- **Output = `sms_drafts` + draft transactions (`status='draft'`)** shown in a **"To review" inbox** with Accept / Edit / Reject. Accept converts the draft to `posted`. **Raw SMS text is never saved to disk or the cloud.**
- **Auto-mapping:** account by `last4` ↔ `accounts.last4` (card/bank), category by `merchant_rules`; every manual correction increments rule hits and creates/updates a rule.
- **Duplicate detection (`domain/dedupe.ts`):** match on `external_ref`, else same account + same amount + date within ±1 day + similar merchant; offer "Merge with existing" instead of creating a second entry. A card bill-payment SMS suggests a **transfer** to the card rather than an expense.
- **Native reliability extras:** `@capacitor/local-notifications` to schedule due/EMI/SIP reminders locally (works without internet), biometric via `@aparajita/capacitor-biometric-auth`, quick-add notification action and home-screen shortcut.
- Build/sign steps documented in `README` (`npx cap sync android`, build in Android Studio, sign with your own keystore, install APK).

### Phase 3 (optional, later): AI chat ("how much did I spend on food last month?") via an Edge Function calling the Claude API with aggregated summaries only (never raw SMS); PDF statement parser; auto-categorization suggestions.

---

## 17. Build Order (milestones — confirm after each)

1. **Scaffold + Auth:** Vite/TS/Tailwind/shadcn, routing, Supabase client, login screen, migrations `0001–0002` (schema + RLS + sync_guard), seed defaults.
2. **Data + sync engine:** Dexie schema, repos, outbox, push/pull, sync status pill, unit tests for conflict handling.
3. **Accounts, categories, transactions:** CRUD, add-transaction sheet, transfers, list/search/filter, balance engine (`domain/balances.ts` + tests).
4. **Dashboard (basic):** spendable, spending, income, recent; formatting utils (₹ en-IN).
5. **Credit cards:** card fields, cycle engine + tests, card detail, bill payment transfer, best-card ranking, utilization.
6. **Pay-later / EMI:** plans, schedule generator + tests, installments actions, real-cost badge, provider summaries.
7. **SIPs, savings, goals, investment valuations.**
8. **Budgets + recurring + scheduled items + Upcoming timeline.**
9. **Safe-to-spend + full dashboard + reports/charts.**
10. **PWA + push reminders:** service worker, manifest, VAPID, `send-reminders` + pg_cron, `generate-schedule`.
11. **Import/export/backup/Sheets export**, receipts upload, quick-add parser.
12. **Security + polish:** PIN/biometric lock, hide balances, empty/error states, accessibility pass, performance (10k transactions smooth), README.
13. **Phase 2** (separate go-ahead): Capacitor + SMS plugin + parser + review inbox.

---

## 18. Testing and Acceptance Criteria

**Unit tests (vitest) must cover:** `toPaise`/formatting; balance math for all transaction types; card cycle dates (statement day 31 in February, due day < statement day); statement vs unbilled; EMI schedule rounding (last installment remainder); real-cost detection; SIP schedule with step-up; recurring generation idempotency; safe-to-spend with and without card EMIs; budget ranges with `month_start_day`; sync conflict resolution (stale write ignored); dedupe; SMS parser samples (Phase 2).

**Acceptance checklist:**
- [ ] Airplane mode: add/edit/delete everything; relaunch app; data intact; reconnect → syncs with no duplicates.
- [ ] Spend ₹2,000 on a card → bank balance unchanged, card outstanding +₹2,000, expense appears in reports once.
- [ ] Pay card bill ₹2,000 from bank → card outstanding 0, bank −₹2,000, **spending report unchanged**.
- [ ] Create a 4-installment Snapmint plan → provider outstanding equals Σ installments; marking one paid reduces it and bank balance by that amount, with no new expense.
- [ ] A "no-cost" EMI with ₹150 fees shows the "+₹150" badge.
- [ ] SIP confirm creates a transfer; "Invested" rises; spending/savings-rate behave correctly.
- [ ] Savings balance never appears in Spendable or Safe-to-spend.
- [ ] Safe-to-spend breakdown sums exactly to the headline number.
- [ ] Reminders arrive on Android (card due, EMI due, SIP) once each (no duplicates).
- [ ] Locked app shows nothing until PIN/biometric; sign-ups are disabled; RLS prevents any cross-user read (tested with a second test user).
- [ ] CSV round-trip (export → import) produces zero duplicates.
- [ ] Lighthouse PWA installable; cold start < 2 s on mid-range Android; 10,000 transactions scroll smoothly.

---

## 19. Coding Conventions for the AI Builder

- Small files, feature-folder organization, named exports, no giant components.
- All business rules live in `src/domain/` and are covered by tests; components only render.
- Never write money with floating-point math; never store derived balances.
- Never bypass the repository layer; never call Supabase from components.
- Handle loading, empty, and error states on every screen; accessible labels; touch targets ≥ 44 px.
- Keep secrets out of the client bundle; only the anon key is client-side.
- After each milestone: list files changed, how to run, how to test, and known gaps.

**Start with Milestone 1 now.**
