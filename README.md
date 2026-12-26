# ShieldLeash

**Private payments for AI agents, with human-set limits.**

Built for the **BNB Chain Privacy Hackathon — AnomaPay track** ($10,000 track;
submission deadline 15 January 2027, 23:59 UTC).

> **Honest status, up front:** ShieldLeash's policy layer and its AnomaPay SDK
> address tools (keyring creation, Pay Address validation and decoding) work
> today. Actual shielded sending — mint / balance / transfer — plugs in once
> Heliax-issued backend/indexer credentials are issued. **Transfers and
> balances are not live yet, and this README never claims otherwise.** The demo
> keyring is session-only: never store real funds in it.

---

## The problem

AI agents are starting to pay for things: API credits, data, compute, other
agents' services. That creates two problems at once:

1. **Privacy.** If an agent pays from a normal public wallet, anyone can see
   who it paid, how much, and how often — leaking the owner's business,
   suppliers, and spending patterns on-chain forever.
2. **Control.** Handing an agent a wallet with unlimited spending power is
   reckless. A buggy prompt, a compromised tool, or a malicious counterparty
   can drain it. Owners need hard limits, not trust.

Shielded payments (AnomaPay) solve the first problem. Nothing yet solves the
second one for shielded payments. ShieldLeash is that missing layer.

## The solution

ShieldLeash gives an AI agent a **leash** for AnomaPay shielded payments. The
human owner sets the rules once; a deterministic policy engine enforces them on
every payment the agent proposes.

**Owner-set policy:**

- **Per-transaction limit** — no single payment above this amount.
- **Daily limit** — total spending per day is capped.
- **Recipient allowlist** — the agent may only pay approved AnomaPay
  **Pay Addresses**, each with a friendly name ("API credits", "Data vendor").
- **Approval threshold** — payments above this amount need explicit owner
  approval before they can proceed.
- **Expiry** — the leash stops working after a date the owner chooses.
- **Instant revoke / pause** — one click freezes the agent immediately.

**How a payment flows:**

1. The agent proposes a **payment intent** (recipient Pay Address, amount,
   memo).
2. The **deterministic policy engine** evaluates it against the owner's rules
   and returns one of three decisions, with a plain-language reason in English
   or Indonesian (EN/ID):
   - ✅ **Allow** — within every limit and on the allowlist.
   - 🟡 **Needs approval** — valid, but above the approval threshold.
   - ⛔ **Blocked** — violates a rule (over limit, unknown recipient, expired
     or revoked leash, …). The reason says exactly which rule and why.
3. Intents that need approval land in the owner's **approval queue** to
   approve or reject.
4. Every decision is written to a **private audit log**. The owner can export
   a **selective-disclosure receipt** — choosing exactly which fields to reveal
   (e.g. amount and date, but not recipient) for accounting or dispute
   purposes, without exposing the full history.

The policy engine is deterministic and rule-based — no LLM in the decision
loop. The agent can be as clever as it likes; the leash does not negotiate.

## How AnomaPay privacy works (context)

AnomaPay shields ERC-20 tokens into an encrypted resource pool on BNB Smart
Chain mainnet:

- **Shield (mint):** deposit via Permit2 into the pool.
- **Shielded transfer:** sender, amount, and recipient are hidden inside the
  pool.
- **Unshield (burn):** withdraw back to a regular EVM wallet.

The deposit and withdrawal edges are public (as with any shielded pool); the
interior — who paid whom, and how much — is private. ShieldLeash sits on top
of this: it governs *whether* an agent may make a shielded payment, while
AnomaPay governs *how privately* that payment happens.

## Track fit

Track brief: *"Use AnomaPay and/or the Anoma App SDK for a project that makes
onchain privacy easier for users. LLM-assisted projects welcome."* The brief's
ideal examples explicitly include **AI agents/bots that send and receive
private payments** — that is exactly ShieldLeash.

Where generic payment-link or address-checker apps make a single private
payment easier, ShieldLeash makes **delegated** private payments safe: it is
the policy and permission layer that lets a human hand an AI agent shielded
spending power without handing over the keys to the vault. That combination —
privacy *plus* control — is what real agent-payment adoption needs.

## What is real vs. pending

| Capability | Status |
|---|---|
| Policy engine (limits, allowlist, threshold, expiry, revoke/pause) | ✅ Working today, unit-tested |
| Agent payment intents → Allow / Needs approval / Blocked with EN/ID reasons | ✅ Working today |
| Owner approval queue (approve / reject) | ✅ Working today |
| Private audit log + selective-disclosure receipt export | ✅ Working today (local, in-browser) |
| AnomaPay keyring creation via SDK (`createUserKeyring`) | ✅ Wired via `@anomaorg/anoma-app-sdk@2.0.1` |
| Pay Address derivation (`getPayAddressFromKeyring`) | ✅ Wired via SDK |
| Pay Address validation / decoding (`isValidPayAddress`, `decodePayAddress`) | ✅ Wired via SDK |
| Shielded balance lookup | ⏳ Pending Heliax backend/indexer credentials |
| Shielded send (mint / transfer / burn) | ⏳ Pending Heliax backend/indexer credentials |
| Telegram bot interface for owner approvals | 🗺️ Roadmap |
| Recurring / scheduled payouts | 🗺️ Roadmap |

**To be unambiguous:** no real shielded transfer can be executed from this
demo yet, and no balance shown anywhere should be read as a live on-chain
balance. The integration point for sending is isolated in the code so that
issuing credentials is a configuration step, not a rewrite.

## AnomaPay SDK surfaces used

Package: **`@anomaorg/anoma-app-sdk@2.0.1`** (pinned).

| Function | Used for |
|---|---|
| `createUserKeyring` | Creating the demo user's keyring (session-only) |
| `getPayAddressFromKeyring` | Deriving the user's AnomaPay Pay Address |
| `isValidPayAddress` | Validating allowlist entries and intent recipients |
| `decodePayAddress` | Decoding a Pay Address to inspect its components |

Signatures were verified against the published 2.0.1 type definitions.
Runtime execution under Node is still pending verification; in the browser,
`sdk.js` lazy-loads the pinned SDK from esm.sh and falls back to a clearly
labeled local implementation if the CDN load fails, so the policy demo never
breaks — and the UI always labels which path is active. The fallback never
pretends to be the real SDK and never touches real funds.

## Architecture

Static, dependency-light, no build step, no server:

```
index.html      App shell and UI
styles.css      Dark theme styling
policy.js       Pure policy-engine module (no DOM, no I/O) — the leash itself
app.js          UI wiring: policy form, intents, approval queue, audit log
sdk.js          Lazy-loads @anomaorg/anoma-app-sdk@2.0.1 from esm.sh,
                with a labeled local fallback
policy.test.js  Unit tests for the policy engine (node:test)
logo.svg        ShieldLeash logo
privacy.html    Privacy policy page
terms.html      Terms of use page
```

Design choices:

- **`policy.js` is a pure module.** Same input, same decision, every time.
  It is independently testable and portable to a bot, a server, or an agent
  framework later.
- **No backend.** Policy, allowlist, intents, and the audit log live in the
  browser (`localStorage`); the demo keyring lives only for the session.
  Nothing is sent to a server we operate, because there isn't one.
- **EN/ID throughout.** Decision reasons and UI copy are available in English
  and Indonesian.
- **Honesty in the UI.** Pending capabilities are labeled as pending in the
  interface itself, not just in this README.

## Run it

Any static file server works:

```bash
npx serve .
# or
python3 -m http.server
```

Then open the printed local URL in your browser.

Run the policy-engine tests:

```bash
npm test
```

(Tests use Node's built-in `node:test` runner — no test dependencies to
install.)

## Security & honesty notes

- **Demo keyring is session-only.** It exists to demonstrate Pay Address
  creation. **Never send real funds to a demo Pay Address** and never reuse
  demo key material anywhere else.
- **Unaudited hackathon software.** Do not rely on ShieldLeash to protect
  real money in its current form.
- **Client-side policy is a demo boundary.** In this static demo the policy
  engine runs in the browser. A production deployment must enforce the same
  policy at a point the agent cannot bypass (e.g. a signing service or
  backend holding the spending key), so a compromised agent cannot simply
  ignore the leash. The pure-module design makes that port straightforward.
- **Privacy edges are public.** Shielding (mint) and unshielding (burn) are
  visible on-chain; only shielded transfers inside the pool are private.
  Amount/timing correlation at the edges is a known property of shielded
  pools — ShieldLeash does not claim otherwise.
- **No affiliation.** ShieldLeash is an independent hackathon project, not
  affiliated with or endorsed by Anoma, Heliax, or BNB Chain.
- **No financial advice.** Nothing here is a recommendation to buy, sell, or
  hold any asset.

## Roadmap

1. **Heliax credentials → real shielded send.** Once backend/indexer
   credentials are issued: live balance lookup, then mint / shielded transfer
   / burn executed only for intents the policy engine allows (or the owner
   approves).
2. **Telegram bot.** Owner approvals and revocation from chat — approve a
   payment from your phone while the agent works.
3. **Recurring payouts.** Scheduled intents (subscriptions, payroll, agent
   retainers) still bounded by the same leash.
4. **Multi-agent policies.** Separate leashes, limits, and audit trails per
   agent under one owner.

---

*ShieldLeash — because "the agent had my wallet" should never be the whole
security model, and privacy shouldn't require giving up control.*
