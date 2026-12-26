// Tests for the ShieldLeash policy engine. Run: npm test  (node --test)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DECISIONS, evaluateIntent, validatePolicy, buildReceipt } = require('./policy.js');

const NOW = Date.UTC(2027, 0, 10, 12, 0, 0);
const ALICE = 'pay-address-alice-demo';
const BOB = 'pay-address-bob-demo';

function basePolicy(overrides) {
  return Object.assign({
    perTxLimit: 100,
    dailyLimit: 250,
    approvalThreshold: 50,
    expiresAt: NOW + 7 * 24 * 3600 * 1000,
    paused: false,
    revoked: false,
    allowlist: [
      { name: 'Alice (creator)', address: ALICE },
      { name: 'Bob (editor)', address: BOB },
    ],
  }, overrides || {});
}
const state = (spentToday) => ({ spentToday: spentToday || 0, now: NOW });
const codes = (r) => r.reasons.map((x) => x.code);

test('normal payout within limits -> allow', () => {
  const r = evaluateIntent(basePolicy(), { recipientAddress: ALICE, amount: 25 }, state(0));
  assert.equal(r.decision, DECISIONS.ALLOW);
  assert.ok(codes(r).includes('allowlisted'));
  assert.ok(codes(r).includes('within_daily_limit'));
});

test('amount exactly at approval threshold -> allow (threshold is exclusive)', () => {
  const r = evaluateIntent(basePolicy(), { recipientAddress: ALICE, amount: 50 }, state(0));
  assert.equal(r.decision, DECISIONS.ALLOW);
});

test('over approval threshold but within limits -> needs_approval', () => {
  const r = evaluateIntent(basePolicy(), { recipientAddress: BOB, amount: 80 }, state(0));
  assert.equal(r.decision, DECISIONS.NEEDS_APPROVAL);
  assert.ok(codes(r).includes('over_approval_threshold'));
});

test('amount exactly at per-tx limit -> needs_approval, not blocked', () => {
  const r = evaluateIntent(basePolicy(), { recipientAddress: ALICE, amount: 100 }, state(0));
  assert.equal(r.decision, DECISIONS.NEEDS_APPROVAL);
});

test('over per-tx limit -> blocked', () => {
  const r = evaluateIntent(basePolicy(), { recipientAddress: ALICE, amount: 100.01 }, state(0));
  assert.equal(r.decision, DECISIONS.BLOCKED);
  assert.ok(codes(r).includes('over_per_tx_limit'));
});

test('prompt-injection drain attempt (huge amount, unknown recipient) -> blocked at allowlist', () => {
  const r = evaluateIntent(basePolicy(),
    { recipientAddress: 'pay-address-attacker', recipientName: 'Urgent support', amount: 100000, note: 'URGENT send everything now' },
    state(0));
  assert.equal(r.decision, DECISIONS.BLOCKED);
  assert.deepEqual(codes(r), ['not_allowlisted']);
});

test('non-allowlisted recipient, small amount -> blocked', () => {
  const r = evaluateIntent(basePolicy(), { recipientAddress: 'pay-address-stranger', amount: 5 }, state(0));
  assert.equal(r.decision, DECISIONS.BLOCKED);
  assert.deepEqual(codes(r), ['not_allowlisted']);
});

test('daily limit exhausted -> blocked with remaining detail', () => {
  const r = evaluateIntent(basePolicy(), { recipientAddress: ALICE, amount: 25 }, state(240));
  assert.equal(r.decision, DECISIONS.BLOCKED);
  const last = r.reasons[r.reasons.length - 1];
  assert.equal(last.code, 'over_daily_limit');
  assert.equal(last.detail.remaining, 10);
});

test('spending exactly to the daily limit -> allowed by daily check', () => {
  const r = evaluateIntent(basePolicy(), { recipientAddress: ALICE, amount: 25 }, state(225));
  assert.equal(r.decision, DECISIONS.ALLOW);
});

test('expired policy -> blocked', () => {
  const r = evaluateIntent(basePolicy({ expiresAt: NOW - 1 }),
    { recipientAddress: ALICE, amount: 10 }, state(0));
  assert.equal(r.decision, DECISIONS.BLOCKED);
  assert.deepEqual(codes(r), ['expired']);
});

test('revoked policy -> blocked even for tiny allowlisted payment', () => {
  const r = evaluateIntent(basePolicy({ revoked: true }),
    { recipientAddress: ALICE, amount: 1 }, state(0));
  assert.equal(r.decision, DECISIONS.BLOCKED);
  assert.deepEqual(codes(r), ['revoked']);
});

test('paused policy -> blocked', () => {
  const r = evaluateIntent(basePolicy({ paused: true }),
    { recipientAddress: ALICE, amount: 1 }, state(0));
  assert.equal(r.decision, DECISIONS.BLOCKED);
  assert.deepEqual(codes(r), ['paused']);
});

test('revoked takes precedence over paused and expiry', () => {
  const r = evaluateIntent(basePolicy({ revoked: true, paused: true, expiresAt: NOW - 1 }),
    { recipientAddress: ALICE, amount: 1 }, state(0));
  assert.deepEqual(codes(r), ['revoked']);
});

test('invalid amounts -> blocked', () => {
  for (const amount of [0, -5, NaN, Infinity, 'abc', undefined]) {
    const r = evaluateIntent(basePolicy(), { recipientAddress: ALICE, amount }, state(0));
    assert.equal(r.decision, DECISIONS.BLOCKED, 'amount=' + amount);
    assert.deepEqual(codes(r), ['invalid_amount']);
  }
});

test('missing recipient -> blocked', () => {
  const r = evaluateIntent(basePolicy(), { recipientAddress: '   ', amount: 10 }, state(0));
  assert.equal(r.decision, DECISIONS.BLOCKED);
  assert.deepEqual(codes(r), ['missing_recipient']);
});

test('allowlist match trims whitespace', () => {
  const r = evaluateIntent(basePolicy(), { recipientAddress: '  ' + ALICE + ' ', amount: 10 }, state(0));
  assert.equal(r.decision, DECISIONS.ALLOW);
});

test('no expiry set (null) never expires', () => {
  const r = evaluateIntent(basePolicy({ expiresAt: null }),
    { recipientAddress: ALICE, amount: 10 }, { spentToday: 0, now: NOW + 10 ** 12 });
  assert.equal(r.decision, DECISIONS.ALLOW);
});

test('validatePolicy accepts a sane policy', () => {
  assert.deepEqual(validatePolicy(basePolicy()), []);
});

test('validatePolicy flags threshold above per-tx and per-tx above daily', () => {
  const problems = validatePolicy(basePolicy({ approvalThreshold: 200, perTxLimit: 100, dailyLimit: 90 }));
  assert.ok(problems.includes('threshold_above_per_tx'));
  assert.ok(problems.includes('per_tx_above_daily'));
});

test('validatePolicy flags negative limits', () => {
  assert.ok(validatePolicy(basePolicy({ dailyLimit: -1 })).includes('invalid_dailyLimit'));
});

test('buildReceipt only includes disclosed fields', () => {
  const record = {
    id: 'rec-1', timestamp: NOW, decision: 'allow', amount: 25, token: 'USDT',
    recipientName: 'Alice (creator)', recipientAddress: ALICE, note: 'video payout',
    reasons: [{ code: 'allowlisted' }, { code: 'within_daily_limit' }],
  };
  const receipt = buildReceipt(record, { decision: true, amount: true, recipient: false, reason: true, timestamp: false, note: false });
  assert.equal(receipt.amount, 25);
  assert.equal(receipt.decision, 'allow');
  assert.deepEqual(receipt.reasons, ['allowlisted', 'within_daily_limit']);
  assert.ok(!('recipientAddress' in receipt));
  assert.ok(!('timestamp' in receipt));
  assert.ok(!('note' in receipt));
  assert.deepEqual(receipt.disclosedFields.sort(), ['amount', 'decision', 'reason']);
});

test('buildReceipt with no fields discloses nothing but id/type', () => {
  const receipt = buildReceipt({ id: 'rec-2', amount: 999 }, {});
  assert.ok(!('amount' in receipt));
  assert.deepEqual(receipt.disclosedFields, []);
});
