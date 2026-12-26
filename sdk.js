// ShieldLeash AnomaPay SDK bridge.
//
// Real integration: lazily loads the official @anomaorg/anoma-app-sdk
// (pinned 2.0.1) from esm.sh in the browser and uses its published
// keyring / Pay Address surface:
//   createUserKeyring()            -> UserKeyring
//   getPayAddressFromKeyring(kr)   -> PayAddress (string)
//   isValidPayAddress(addr)        -> boolean
//   decodePayAddress(addr)         -> UserPublicKeys (4 public keys)
// Signatures verified against the published 2.0.1 type definitions.
//
// Honest limits: mint / balance / shielded send need Heliax-issued
// backend + indexer credentials, so this app never fakes a transfer.
// If the CDN load fails, we fall back to a clearly-labeled local
// format check only (length/charset) — it does NOT prove validity.

(function () {
  'use strict';
  const SDK_URL = 'https://esm.sh/@anomaorg/anoma-app-sdk@2.0.1';
  let sdkPromise = null;
  let sdkModule = null;
  let loadError = null;

  function loadSdk() {
    if (sdkModule) return Promise.resolve(sdkModule);
    if (!sdkPromise) {
      sdkPromise = import(/* @vite-ignore */ SDK_URL)
        .then((mod) => { sdkModule = mod; return mod; })
        .catch((err) => { loadError = err; sdkPromise = null; throw err; });
    }
    return sdkPromise;
  }

  function sdkStatus() {
    if (sdkModule) return 'loaded';
    if (loadError) return 'failed';
    return 'not-loaded';
  }

  // Local fallback format check. A real Pay Address encodes 135 raw bytes
  // (33+33+33+32 key bytes + 4 CRC32) — see PAY_ADDRESS_BYTE_LENGTH in the
  // SDK. Without the SDK we can only sanity-check shape, never validity.
  function localFormatCheck(address) {
    if (typeof address !== 'string') return { ok: false, check: 'local-format', why: 'not-a-string' };
    const a = address.trim();
    if (a.length < 40) return { ok: false, check: 'local-format', why: 'too-short' };
    if (/\s/.test(a)) return { ok: false, check: 'local-format', why: 'contains-space' };
    if (!/^[A-Za-z0-9+/=_-]+$/.test(a)) return { ok: false, check: 'local-format', why: 'bad-charset' };
    return { ok: true, check: 'local-format', why: 'shape-ok-validity-unproven' };
  }

  // Validate an address: real SDK check when available, labeled fallback otherwise.
  async function validatePayAddress(address) {
    try {
      const sdk = await loadSdk();
      const valid = sdk.isValidPayAddress(String(address || '').trim());
      return { ok: valid, check: 'sdk', why: valid ? 'sdk-valid' : 'sdk-invalid' };
    } catch (e) {
      return localFormatCheck(address);
    }
  }

  // Decode into the four public keys (hex prefixes only, for display).
  async function decodePayAddress(address) {
    const sdk = await loadSdk(); // throws if unavailable — caller shows honest message
    const keys = sdk.decodePayAddress(String(address || '').trim());
    const hexPrefix = (bytes) => Array.from(bytes.slice(0, 8))
      .map((b) => b.toString(16).padStart(2, '0')).join('') + '…';
    return {
      authorityPublicKey: hexPrefix(keys.authorityPublicKey),
      nullifierKeyCommitment: hexPrefix(keys.nullifierKeyCommitment),
      discoveryPublicKey: hexPrefix(keys.discoveryPublicKey),
      encryptionPublicKey: hexPrefix(keys.encryptionPublicKey),
    };
  }

  // Create a demo keyring in memory and return ONLY its Pay Address.
  // Private key material never leaves this function, is never displayed,
  // and is never persisted. Session-only demo — never fund it.
  async function createDemoPayAddress() {
    const sdk = await loadSdk();
    const keyring = sdk.createUserKeyring();
    return sdk.getPayAddressFromKeyring(keyring);
  }

  window.ShieldLeashSdk = {
    loadSdk, sdkStatus, validatePayAddress, decodePayAddress,
    createDemoPayAddress, localFormatCheck, SDK_URL,
  };
})();
