# Security Specification — Single-Owner Expense Tracker

## 1. Data Invariants
1. **Single-Owner Exclusivity**: Only an authenticated user with `email_verified == true` and `email.lower() == 'ziyanhussain61@gmail.com'` whose `request.auth.uid == userId` may read or write `/users/{userId}` or `/users/{userId}/ledger_records/{recordId}`.
2. **Master Gate Parent Coupling**: Every subcollection operation under `/users/{userId}/ledger_records/{recordId}` verifies the parent `/users/{userId}` document exists and has `ownerId == request.auth.uid`.
3. **Immutable Identity & Structural Keys**: `ownerId`, `createdAt`, `table`, and `rowId` are immutable after creation.
4. **Temporal Integrity**: `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
5. **No Shadow Fields & Bounded Sizes**: All documents enforce strict `hasAll` + `hasOnly` key allowlists, `affectedKeys().hasOnly(...)` on update, bounded string lengths, regex-validated IDs (`^[a-zA-Z0-9_\-]+$`), and bounded payload map size (`<= 30` keys).
6. **Default Deny**: Every unmatched path is explicitly denied (`allow read, write: if false;`).

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: `auth = null` attempting `get` or `create` on `/users/uid1/ledger_records/accounts__acc-cash`.
2. **Other Verified Google User**: `auth = { uid: 'attacker', email: 'other@gmail.com', email_verified: true }` reading or writing `/users/attacker`.
3. **Email Spoofing (Unverified Owner Email)**: `auth = { uid: 'spoof', email: 'ZiyanHussain61@gmail.com', email_verified: false }` attempting access.
4. **Cross-UID Owner Spoofing**: Owner UID `owner1` attempting to create `/users/owner1/ledger_records/tx__1` with `ownerId: 'owner2'`.
5. **Shadow / Ghost Field Injection (Create)**: Owner creating `/users/owner1` with an extra field `{ isAdmin: true }`.
6. **Shadow / Ghost Field Injection (Update)**: Owner updating a `LedgerRecord` with an extra field `{ role: 'superuser' }`.
7. **Immutable Field Tampering (`table` / `rowId` / `createdAt`)**: Owner updating `table` from `'accounts'` to `'transactions'` or modifying `createdAt`.
8. **Client-Forged Timestamp**: Owner creating a `LedgerRecord` with a hardcoded past timestamp instead of `request.time`.
9. **Path ID Poisoning**: Owner attempting `create` with a 200-character or special-character document ID (`../evil$id`).
10. **Invalid Table Enum**: Owner creating a `LedgerRecord` with `table: 'admin_secrets'`.
11. **Oversized Payload / Denial-of-Wallet**: Owner writing a `payload` map with > 30 keys or `clientUpdatedAt` string > 40 chars.
12. **Orphan Subcollection Write**: Owner attempting to create `/users/owner1/ledger_records/accounts__acc-cash` before parent `/users/owner1` exists.
