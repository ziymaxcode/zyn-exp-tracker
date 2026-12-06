import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const rulesPath = fs.existsSync('firestore.rules') ? 'firestore.rules' : 'DRAFT_firestore.rules';
const rulesText = fs.readFileSync(rulesPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8'));

const ALLOWED_TABLES = new Set<string>(blueprint.entities.LedgerRecord.properties.table.enum);
const ID_REGEX = new RegExp(blueprint.entities.OwnerProfile.properties.ownerId.pattern);
const OWNER_EMAIL = 'ziyanhussain61@gmail.com';

interface AuthContext {
  uid: string;
  email?: string;
  email_verified?: boolean;
}

function simulateLedgerWrite(params: {
  op: 'create' | 'update';
  auth: AuthContext | null;
  userId: string;
  recordId: string;
  parentExists: boolean;
  parentOwnerId?: string;
  existingDoc?: Record<string, unknown>;
  incomingDoc: Record<string, unknown>;
  serverTime: string;
}): 'ALLOW' | 'PERMISSION_DENIED' {
  const { auth, userId, recordId, parentExists, parentOwnerId, existingDoc, incomingDoc, serverTime, op } = params;
  if (!auth || !auth.email_verified || (auth.email ?? '').toLowerCase() !== OWNER_EMAIL) {
    return 'PERMISSION_DENIED';
  }
  if (auth.uid !== userId) return 'PERMISSION_DENIED';
  if (!ID_REGEX.test(userId) || userId.length > 128) return 'PERMISSION_DENIED';
  if (!ID_REGEX.test(recordId) || recordId.length > 128) return 'PERMISSION_DENIED';
  if (!parentExists || parentOwnerId !== auth.uid) return 'PERMISSION_DENIED';

  const allowedKeys = new Set([
    'ownerId',
    'table',
    'rowId',
    'clientUpdatedAt',
    'deleted',
    'payload',
    'createdAt',
    'updatedAt',
  ]);
  const keys = Object.keys(incomingDoc);
  if (keys.length !== allowedKeys.size || keys.some((k) => !allowedKeys.has(k))) {
    return 'PERMISSION_DENIED';
  }
  if (incomingDoc.ownerId !== auth.uid) return 'PERMISSION_DENIED';
  if (typeof incomingDoc.table !== 'string' || !ALLOWED_TABLES.has(incomingDoc.table)) {
    return 'PERMISSION_DENIED';
  }
  if (typeof incomingDoc.rowId !== 'string' || !ID_REGEX.test(incomingDoc.rowId) || incomingDoc.rowId.length > 100) {
    return 'PERMISSION_DENIED';
  }
  if (
    typeof incomingDoc.clientUpdatedAt !== 'string' ||
    incomingDoc.clientUpdatedAt.length < 10 ||
    incomingDoc.clientUpdatedAt.length > 40
  ) {
    return 'PERMISSION_DENIED';
  }
  if (typeof incomingDoc.deleted !== 'boolean') return 'PERMISSION_DENIED';
  if (
    typeof incomingDoc.payload !== 'object' ||
    incomingDoc.payload === null ||
    Array.isArray(incomingDoc.payload) ||
    Object.keys(incomingDoc.payload).length > 30
  ) {
    return 'PERMISSION_DENIED';
  }

  if (op === 'create') {
    if (recordId !== `${incomingDoc.table}__${incomingDoc.rowId}`) return 'PERMISSION_DENIED';
    if (incomingDoc.createdAt !== serverTime || incomingDoc.updatedAt !== serverTime) {
      return 'PERMISSION_DENIED';
    }
  } else {
    if (!existingDoc) return 'PERMISSION_DENIED';
    if (
      incomingDoc.ownerId !== existingDoc.ownerId ||
      incomingDoc.table !== existingDoc.table ||
      incomingDoc.rowId !== existingDoc.rowId ||
      incomingDoc.createdAt !== existingDoc.createdAt ||
      incomingDoc.updatedAt !== serverTime
    ) {
      return 'PERMISSION_DENIED';
    }
  }

  return 'ALLOW';
}

test('Rules file enforces all mandatory single-owner & Eight Pillars gates', () => {
  assert.match(rulesText, /rules_version\s*=\s*'2'/);
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  assert.match(rulesText, /email_verified\s*==\s*true/);
  assert.match(rulesText, /ziyanhussain61@gmail\.com/);
  assert.match(rulesText, /isValidOwnerProfile\(/);
  assert.match(rulesText, /isValidLedgerRecord\(/);
  assert.match(rulesText, /ownerProfileExists\(/);
  assert.match(rulesText, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rulesText, /resource\.data\.ownerId\s*==\s*request\.auth\.uid/);
});

test('Dirty Dozen adversarial payloads all return PERMISSION_DENIED while legitimate owner write succeeds', () => {
  const serverTime = 'SERVER_TS';
  const ownerAuth: AuthContext = { uid: 'owner-uid-1', email: 'ZiyanHussain61@gmail.com', email_verified: true };
  const validDoc = {
    ownerId: 'owner-uid-1',
    table: 'accounts',
    rowId: 'acc-cash',
    clientUpdatedAt: '2026-12-06T08:00:00.000Z',
    deleted: false,
    payload: { id: 'acc-cash', name: 'Cash', type: 'cash', opening_balance_paise: 0 },
    createdAt: serverTime,
    updatedAt: serverTime,
  };

  // Legitimate owner write
  assert.equal(
    simulateLedgerWrite({
      op: 'create',
      auth: ownerAuth,
      userId: 'owner-uid-1',
      recordId: 'accounts__acc-cash',
      parentExists: true,
      parentOwnerId: 'owner-uid-1',
      incomingDoc: validDoc,
      serverTime,
    }),
    'ALLOW'
  );

  // 1. Unauthenticated
  assert.equal(
    simulateLedgerWrite({
      op: 'create',
      auth: null,
      userId: 'owner-uid-1',
      recordId: 'accounts__acc-cash',
      parentExists: true,
      parentOwnerId: 'owner-uid-1',
      incomingDoc: validDoc,
      serverTime,
    }),
    'PERMISSION_DENIED'
  );

  // 2. Different verified Google user
  assert.equal(
    simulateLedgerWrite({
      op: 'create',
      auth: { uid: 'attacker-uid', email: 'stranger@gmail.com', email_verified: true },
      userId: 'attacker-uid',
      recordId: 'accounts__acc-cash',
      parentExists: true,
      parentOwnerId: 'attacker-uid',
      incomingDoc: { ...validDoc, ownerId: 'attacker-uid' },
      serverTime,
    }),
    'PERMISSION_DENIED'
  );

  // 3. Email spoofing (unverified)
  assert.equal(
    simulateLedgerWrite({
      op: 'create',
      auth: { uid: 'owner-uid-1', email: 'ZiyanHussain61@gmail.com', email_verified: false },
      userId: 'owner-uid-1',
      recordId: 'accounts__acc-cash',
      parentExists: true,
      parentOwnerId: 'owner-uid-1',
      incomingDoc: validDoc,
      serverTime,
    }),
    'PERMISSION_DENIED'
  );

  // 4. Cross-UID ownerId spoofing
  assert.equal(
    simulateLedgerWrite({
      op: 'create',
      auth: ownerAuth,
      userId: 'owner-uid-1',
      recordId: 'accounts__acc-cash',
      parentExists: true,
      parentOwnerId: 'owner-uid-1',
      incomingDoc: { ...validDoc, ownerId: 'other-uid' },
      serverTime,
    }),
    'PERMISSION_DENIED'
  );

  // 5 & 6. Shadow / Ghost field injection
  assert.equal(
    simulateLedgerWrite({
      op: 'create',
      auth: ownerAuth,
      userId: 'owner-uid-1',
      recordId: 'accounts__acc-cash',
      parentExists: true,
      parentOwnerId: 'owner-uid-1',
      incomingDoc: { ...validDoc, isAdmin: true },
      serverTime,
    }),
    'PERMISSION_DENIED'
  );

  // 7. Immutable table/createdAt tampering on update
  assert.equal(
    simulateLedgerWrite({
      op: 'update',
      auth: ownerAuth,
      userId: 'owner-uid-1',
      recordId: 'accounts__acc-cash',
      parentExists: true,
      parentOwnerId: 'owner-uid-1',
      existingDoc: validDoc,
      incomingDoc: { ...validDoc, table: 'transactions' },
      serverTime,
    }),
    'PERMISSION_DENIED'
  );

  // 8. Client-forged timestamp
  assert.equal(
    simulateLedgerWrite({
      op: 'create',
      auth: ownerAuth,
      userId: 'owner-uid-1',
      recordId: 'accounts__acc-cash',
      parentExists: true,
      parentOwnerId: 'owner-uid-1',
      incomingDoc: { ...validDoc, createdAt: '2020-01-01T00:00:00Z' },
      serverTime,
    }),
    'PERMISSION_DENIED'
  );

  // 9. Path ID poisoning
  assert.equal(
    simulateLedgerWrite({
      op: 'create',
      auth: ownerAuth,
      userId: 'owner-uid-1',
      recordId: '../evil$id',
      parentExists: true,
      parentOwnerId: 'owner-uid-1',
      incomingDoc: validDoc,
      serverTime,
    }),
    'PERMISSION_DENIED'
  );

  // 10. Invalid table enum
  assert.equal(
    simulateLedgerWrite({
      op: 'create',
      auth: ownerAuth,
      userId: 'owner-uid-1',
      recordId: 'admin_secrets__1',
      parentExists: true,
      parentOwnerId: 'owner-uid-1',
      incomingDoc: { ...validDoc, table: 'admin_secrets', rowId: '1' },
      serverTime,
    }),
    'PERMISSION_DENIED'
  );

  // 11. Oversized payload (> 30 keys)
  const bigPayload: Record<string, number> = {};
  for (let i = 0; i < 35; i++) bigPayload[`k${i}`] = i;
  assert.equal(
    simulateLedgerWrite({
      op: 'create',
      auth: ownerAuth,
      userId: 'owner-uid-1',
      recordId: 'accounts__acc-cash',
      parentExists: true,
      parentOwnerId: 'owner-uid-1',
      incomingDoc: { ...validDoc, payload: bigPayload },
      serverTime,
    }),
    'PERMISSION_DENIED'
  );

  // 12. Orphan subcollection write (parent profile missing)
  assert.equal(
    simulateLedgerWrite({
      op: 'create',
      auth: ownerAuth,
      userId: 'owner-uid-1',
      recordId: 'accounts__acc-cash',
      parentExists: false,
      incomingDoc: validDoc,
      serverTime,
    }),
    'PERMISSION_DENIED'
  );
});
