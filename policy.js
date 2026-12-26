// ShieldLeash policy engine — pure, deterministic, no I/O.
// Works in browser (window.ShieldLeashPolicy) and Node (module.exports).
// Amounts are plain numbers in the payment token's display units (e.g. USDT).

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ShieldLeashPolicy = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DECISIONS = { ALLOW: 'allow', NEEDS_APPROVAL: 'needs_approval', BLOCKED: 'blocked' };

  // Reason codes are stable; UI translates them. `detail` carries numbers/names.
  function reason(code, detail) { return { code, detail: detail || {} }; }

  function normalizeAddress(a) {
    return typeof a === 'string' ? a.trim() : '';
  }

  // Policy shape:
  // { perTxLimit, dailyLimit, approvalThreshold, expiresAt (ms epoch|null),
  //   paused (bool), revoked (bool), allowlist: [{name, address}] }
  // Intent shape: { recipientAddress, recipientName?, amount, note?, token? }
  // State shape: { spentToday, now (ms epoch) }
  function evaluateIntent(policy, intent, state) {
    const reasons = [];
    const now = state && typeof state.now === 'number' ? state.now : Date.now();
    const spentToday = state && typeof state.spentToday === 'number' ? state.spentToday : 0;
    const amount = Number(intent && intent.amount);
    const recipient = normalizeAddress(intent && intent.recipientAddress);

    // --- Hard blocks, checked in a fixed order so reasons are predictable ---
    if (!policy) return { decision: DECISIONS.BLOCKED, reasons: [reason('no_policy')] };
    if (policy.revoked) return { decision: DECISIONS.BLOCKED, reasons: [reason('revoked')] };
    if (policy.paused) return { decision: DECISIONS.BLOCKED, reasons: [reason('paused')] };
    if (policy.expiresAt && now > policy.expiresAt) {
      return { decision: DECISIONS.BLOCKED, reasons: [reason('expired', { expiresAt: policy.expiresAt })] };
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return { decision: DECISIONS.BLOCKED, reasons: [reason('invalid_amount')] };
    }
    if (!recipient) {
      return { decision: DECISIONS.BLOCKED, reasons: [reason('missing_recipient')] };
    }

    const allowlist = Array.isArray(policy.allowlist) ? policy.allowlist : [];
    const entry = allowlist.find((e) => normalizeAddress(e.address) === recipient);
    if (!entry) {
      return {
        decision: DECISIONS.BLOCKED,
        reasons: [reason('not_allowlisted', { recipientName: (intent && intent.recipientName) || null })],
      };
    }
    reasons.push(reason('allowlisted', { name: entry.name || null }));

    if (typeof policy.perTxLimit === 'number' && amount > policy.perTxLimit) {
      return {
        decision: DECISIONS.BLOCKED,
        reasons: reasons.concat(reason('over_per_tx_limit', { amount, limit: policy.perTxLimit })),
      };
    }
    reasons.push(reason('within_per_tx_limit', { amount, limit: policy.perTxLimit }));

    if (typeof policy.dailyLimit === 'number' && spentToday + amount > policy.dailyLimit) {
      return {
        decision: DECISIONS.BLOCKED,
        reasons: reasons.concat(reason('over_daily_limit', {
          amount, spentToday, limit: policy.dailyLimit,
          remaining: Math.max(0, policy.dailyLimit - spentToday),
        })),
      };
    }
    reasons.push(reason('within_daily_limit', {
      spentToday, amount, limit: policy.dailyLimit,
      remainingAfter: typeof policy.dailyLimit === 'number' ? policy.dailyLimit - spentToday - amount : null,
    }));

    // --- Approval gate: allowed by limits, but a human must say yes ---
    if (typeof policy.approvalThreshold === 'number' && amount > policy.approvalThreshold) {
      return {
        decision: DECISIONS.NEEDS_APPROVAL,
        reasons: reasons.concat(reason('over_approval_threshold', { amount, threshold: policy.approvalThreshold })),
      };
    }

    return { decision: DECISIONS.ALLOW, reasons };
  }

  // Validate a policy object; returns list of problem codes ([] = ok).
  function validatePolicy(policy) {
    const problems = [];
    if (!policy) return ['no_policy'];
    for (const key of ['perTxLimit', 'dailyLimit', 'approvalThreshold']) {
      const v = policy[key];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) problems.push('invalid_' + key);
    }
    if (problems.length) return problems;
    if (policy.approvalThreshold > policy.perTxLimit) problems.push('threshold_above_per_tx');
    if (policy.perTxLimit > policy.dailyLimit) problems.push('per_tx_above_daily');
    if (policy.expiresAt !== null && policy.expiresAt !== undefined &&
        (typeof policy.expiresAt !== 'number' || !Number.isFinite(policy.expiresAt))) {
      problems.push('invalid_expiresAt');
    }
    if (!Array.isArray(policy.allowlist)) problems.push('invalid_allowlist');
    return problems;
  }

  // Selective-disclosure receipt: owner chooses which fields to reveal.
  // record: {id, timestamp, decision, amount, token, recipientName,
  //          recipientAddress, note, reasons:[{code}]}
  // fields: {amount, recipient, reason, timestamp, note, decision}
  function buildReceipt(record, fields) {
    const f = fields || {};
    const receipt = { type: 'shieldleash-receipt', version: 1, id: record.id };
    if (f.decision) receipt.decision = record.decision;
    if (f.amount) { receipt.amount = record.amount; receipt.token = record.token || 'USDT'; }
    if (f.recipient) {
      receipt.recipientName = record.recipientName || null;
      receipt.recipientAddress = record.recipientAddress || null;
    }
    if (f.reason) receipt.reasons = (record.reasons || []).map((r) => r.code);
    if (f.note) receipt.note = record.note || null;
    if (f.timestamp) receipt.timestamp = record.timestamp;
    receipt.disclosedFields = Object.keys(f).filter((k) => f[k]);
    return receipt;
  }

  return { DECISIONS, evaluateIntent, validatePolicy, buildReceipt, normalizeAddress };
});
