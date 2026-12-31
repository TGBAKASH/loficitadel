//! PROTOTYPE ONLY — NOT AN ATTESTED PRODUCTION ENCLAVE.
//!
//! Restricted Policy-Gated Enclave Signer prototype for YETI TRIBUNAL (AWS Nitro / Nautilus Model).
//! Status: `PROTOTYPE_ONLY_NOT_ATTESTED` until paired with an enclave HTTP/vsock server and live
//! `/dev/nsm` CBOR/COSE attestation verification via `0x2::nitro_attestation` on Sui.
//!
//! Security invariants:
//!   1. Signing keypair is generated strictly inside enclave memory and zeroized on drop.
//!   2. The LLM / parent host NEVER receives the private key or an unrestricted sign oracle.
//!   3. Every signing request must pass deterministic policy hash, expiry, unused nonce,
//!      allowed Move target, recipient allowlist, gas ceiling, slippage cap, and spend cap checks.
//!   4. Unexpired nonces are NEVER evicted FIFO (prevents unexpired replay under flooding).
//!      Expired entries are pruned first; if the cache remains full with unexpired nonces,
//!      new requests fail closed with `RejectReason::NonceCacheFull`.
//!   5. `payload_sha256_hex` domain-separates and length-prefixes ALL security-critical fields:
//!      `policy_hash_hex`, `tx_digest_hex`, `nonce`, `target_package`, `target_function`,
//!      `recipient`, `amount_mist`, `slippage_bps`, and `gas_budget_mist`.

//!   6. Host-clock boundary: `req.now_ms` comes from the caller in this prototype library;
//!      a monotonic floor (`last_seen_ms`) prevents backward clock rollback attacks that could
//!      resurrect expired policies, but production MUST source time from an attested/trusted clock.

use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};
use rand_core::OsRng;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use zeroize::Zeroizing;

const MAX_USED_NONCES: usize = 10_000;
const MIN_NONCE_LEN: usize = 8;
const MAX_NONCE_LEN: usize = 64;
const DEFAULT_MAX_CLOCK_JUMP_MS: u64 = 3_600_000;

fn is_valid_hex64(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

fn normalize_sui_addr_64(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let hex_part = trimmed.strip_prefix("0x").or_else(|| trimmed.strip_prefix("0X"))?;
    if hex_part.is_empty() || hex_part.len() > 64 || !hex_part.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let normalized = format!("0x{:0>64}", hex_part.to_ascii_lowercase());
    if normalized.bytes().skip(2).all(|b| b == b'0') {
        return None;
    }
    Some(normalized)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnclavePolicy {
    pub policy_id: String,
    pub policy_hash_hex: String,
    pub allowed_package: String,
    pub allowed_function: String,
    pub allowed_recipient: String,
    pub max_amount_mist: u64,
    pub max_slippage_bps: u64,
    pub max_gas_mist: u64,
    pub expires_at_ms: u64,
    pub revoked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SigningRequest {
    pub nonce: String,
    pub policy_hash_hex: String,
    pub target_package: String,
    pub target_function: String,
    pub recipient: String,
    pub amount_mist: u64,
    pub slippage_bps: u64,
    pub gas_budget_mist: u64,
    pub tx_digest_hex: String,
    pub now_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SignedAuthorization {
    pub tx_digest_hex: String,
    pub policy_hash_hex: String,
    pub nonce: String,
    pub signature_hex: String,
    pub enclave_pubkey_hex: String,
    pub payload_sha256_hex: String,
}

#[derive(Debug, PartialEq, Eq)]
pub enum RejectReason {
    PolicyRevoked,
    PolicyHashMismatch,
    PolicyExpired,
    InvalidClock,
    InvalidNonce,
    NonceReplayed,
    NonceCacheFull,
    PackageNotAllowed,
    FunctionNotAllowed,
    RecipientNotAllowed,
    AmountExceedsCap,
    SlippageExceedsCap,
    GasExceedsCap,
    InvalidDigestHex,
    InvalidPolicyHashHex,
    InvalidAddress,
}

pub struct TribunalEnclaveSigner {
    signing_key: Zeroizing<[u8; 32]>,
    verifying_key: VerifyingKey,
    /// Maps consumed nonce -> `expires_at_ms` of its governing policy.
    used_nonces: HashMap<String, u64>,
    max_nonces: usize,
    /// Monotonic floor preventing an untrusted caller from rolling `now_ms` backward.
    last_seen_ms: u64,
    /// Upper bound preventing a malicious caller from jumping `now_ms` far into the future to DoS-expire policies.
    max_clock_jump_ms: u64,
}

impl TribunalEnclaveSigner {
    pub fn generate_ephemeral() -> Self {
        Self::generate_ephemeral_with_capacity(MAX_USED_NONCES)
    }

    pub fn generate_ephemeral_with_capacity(max_nonces: usize) -> Self {
        let key = SigningKey::generate(&mut OsRng);
        let secret = Zeroizing::new(key.to_bytes());
        let verifying_key = key.verifying_key();
        Self {
            signing_key: secret,
            verifying_key,
            used_nonces: HashMap::new(),
            max_nonces,
            last_seen_ms: 0,
            max_clock_jump_ms: DEFAULT_MAX_CLOCK_JUMP_MS,
        }
    }

    pub fn public_key_hex(&self) -> String {
        hex::encode(self.verifying_key.to_bytes())
    }

    pub fn compute_payload_hash(req: &SigningRequest) -> [u8; 32] {
        // Canonical domain-separated length-prefixed binding (V3 includes target pkg/fn, slippage & gas).
        let norm_pkg = normalize_sui_addr_64(&req.target_package)
            .unwrap_or_else(|| req.target_package.to_ascii_lowercase());
        let norm_recip = normalize_sui_addr_64(&req.recipient)
            .unwrap_or_else(|| req.recipient.to_ascii_lowercase());
        let mut hasher = Sha256::new();
        hasher.update(b"YETI_TRIBUNAL_ENCLAVE_V3");
        for field in [
            req.policy_hash_hex.to_ascii_lowercase().as_bytes(),
            req.tx_digest_hex.to_ascii_lowercase().as_bytes(),
            req.nonce.as_bytes(),
            norm_pkg.as_bytes(),
            req.target_function.as_bytes(),
            norm_recip.as_bytes(),
        ] {
            hasher.update((field.len() as u32).to_le_bytes());
            hasher.update(field);
        }
        hasher.update(req.amount_mist.to_le_bytes());
        hasher.update(req.slippage_bps.to_le_bytes());
        hasher.update(req.gas_budget_mist.to_le_bytes());
        hasher.finalize().into()
    }

    /// Strict fail-closed policy evaluation before touching the ephemeral Ed25519 key.
    pub fn evaluate_and_sign(
        &mut self,
        policy: &EnclavePolicy,
        req: &SigningRequest,
    ) -> Result<SignedAuthorization, RejectReason> {
        if policy.revoked {
            return Err(RejectReason::PolicyRevoked);
        }
        if !is_valid_hex64(&policy.policy_hash_hex) || !is_valid_hex64(&req.policy_hash_hex) {
            return Err(RejectReason::InvalidPolicyHashHex);
        }
        if !req.policy_hash_hex.eq_ignore_ascii_case(&policy.policy_hash_hex) {
            return Err(RejectReason::PolicyHashMismatch);
        }
        if req.now_ms == 0 || req.now_ms < self.last_seen_ms {
            return Err(RejectReason::InvalidClock);
        }
        if self.last_seen_ms > 0 && req.now_ms.saturating_sub(self.last_seen_ms) > self.max_clock_jump_ms {
            return Err(RejectReason::InvalidClock);
        }
        if req.now_ms > policy.expires_at_ms {
            return Err(RejectReason::PolicyExpired);
        }

        // Validate BEFORE mutating `used_nonces` or `last_seen_ms` so rejected requests
        // can never poison the monotonic clock floor or prematurely prune nonces.
        if req.nonce.len() < MIN_NONCE_LEN || req.nonce.len() > MAX_NONCE_LEN {
            return Err(RejectReason::InvalidNonce);
        }
        if self.used_nonces.get(&req.nonce).is_some_and(|exp_ms| *exp_ms >= req.now_ms) {
            return Err(RejectReason::NonceReplayed);
        }
        let active_nonce_count = self.used_nonces.values().filter(|exp_ms| **exp_ms >= req.now_ms).count();
        if active_nonce_count >= self.max_nonces {
            return Err(RejectReason::NonceCacheFull);
        }
        let allowed_pkg = normalize_sui_addr_64(&policy.allowed_package)
            .ok_or(RejectReason::InvalidAddress)?;
        let req_pkg = normalize_sui_addr_64(&req.target_package)
            .ok_or(RejectReason::InvalidAddress)?;
        if req_pkg != allowed_pkg {
            return Err(RejectReason::PackageNotAllowed);
        }
        if req.target_function != policy.allowed_function {
            return Err(RejectReason::FunctionNotAllowed);
        }
        let allowed_recip = normalize_sui_addr_64(&policy.allowed_recipient)
            .ok_or(RejectReason::InvalidAddress)?;
        let req_recip = normalize_sui_addr_64(&req.recipient)
            .ok_or(RejectReason::InvalidAddress)?;
        if req_recip != allowed_recip {
            return Err(RejectReason::RecipientNotAllowed);
        }
        if req.amount_mist > policy.max_amount_mist {
            return Err(RejectReason::AmountExceedsCap);
        }
        if req.slippage_bps > policy.max_slippage_bps {
            return Err(RejectReason::SlippageExceedsCap);
        }
        if req.gas_budget_mist > policy.max_gas_mist {
            return Err(RejectReason::GasExceedsCap);
        }
        if !is_valid_hex64(&req.tx_digest_hex) {
            return Err(RejectReason::InvalidDigestHex);
        }

        let payload_hash = Self::compute_payload_hash(req);
        let signing = SigningKey::from_bytes(&self.signing_key);
        let sig: Signature = signing.sign(&payload_hash);

        // Prune strictly expired nonces, record new nonce & advance monotonic clock floor
        // strictly after EVERY validation check and signing succeed.
        self.used_nonces.retain(|_, exp_ms| *exp_ms >= req.now_ms);
        self.last_seen_ms = req.now_ms;
        self.used_nonces.insert(req.nonce.clone(), policy.expires_at_ms);

        Ok(SignedAuthorization {
            tx_digest_hex: req.tx_digest_hex.clone(),
            policy_hash_hex: req.policy_hash_hex.clone(),
            nonce: req.nonce.clone(),
            signature_hex: hex::encode(sig.to_bytes()),
            enclave_pubkey_hex: self.public_key_hex(),
            payload_sha256_hex: hex::encode(payload_hash),
        })
    }
}

fn main() {
    let signer = TribunalEnclaveSigner::generate_ephemeral();
    println!(
        "{}",
        serde_json::json!({
            "service": "yeti-tribunal-enclave",
            "status": "PROTOTYPE_ONLY_NOT_ATTESTED",
            "http_server_implemented": false,
            "nitro_nsm_feature": cfg!(feature = "nitro-nsm"),
            "ephemeral_pubkey": signer.public_key_hex(),
            "note": "Prototype signer library only. Do not use in production until HTTP/vsock server and live /dev/nsm CBOR/COSE attestation are implemented and audited."
        })
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_policy() -> EnclavePolicy {
        EnclavePolicy {
            policy_id: "pol_demo".into(),
            policy_hash_hex: "aa".repeat(32),
            allowed_package: "0x3d275c08ebc2536688222d801c9cae73a54a0cef1644e34d037a63e035f6d770".into(),
            allowed_function: "check_and_consume_budget".into(),
            allowed_recipient: "0xb1a99b2135e594ed62506352a79362a146dda11398cacb187cb42533b66ce69c".into(),
            max_amount_mist: 500_000_000,
            max_slippage_bps: 150,
            max_gas_mist: 50_000_000,
            expires_at_ms: 2_000_000,
            revoked: false,
        }
    }

    fn sample_req() -> SigningRequest {
        SigningRequest {
            nonce: "nonce-0001".into(),
            policy_hash_hex: "aa".repeat(32),
            target_package: "0x3d275c08ebc2536688222d801c9cae73a54a0cef1644e34d037a63e035f6d770".into(),
            target_function: "check_and_consume_budget".into(),
            recipient: "0xb1a99b2135e594ed62506352a79362a146dda11398cacb187cb42533b66ce69c".into(),
            amount_mist: 100_000_000,
            slippage_bps: 50,
            gas_budget_mist: 10_000_000,
            tx_digest_hex: "bb".repeat(32),
            now_ms: 1_500_000,
        }
    }

    #[test]
    fn signs_valid_request_and_blocks_replay_and_mutations() {
        let mut s = TribunalEnclaveSigner::generate_ephemeral();
        let p = sample_policy();
        let r = sample_req();
        assert!(s.evaluate_and_sign(&p, &r).is_ok());
        assert_eq!(s.evaluate_and_sign(&p, &r).unwrap_err(), RejectReason::NonceReplayed);

        let mut bad_recip = r.clone();
        bad_recip.nonce = "nonce-0002".into();
        bad_recip.recipient = "0xdead".into();
        assert_eq!(s.evaluate_and_sign(&p, &bad_recip).unwrap_err(), RejectReason::RecipientNotAllowed);

        let mut bad_amt = r.clone();
        bad_amt.nonce = "nonce-0003".into();
        bad_amt.amount_mist = 900_000_000;
        assert_eq!(s.evaluate_and_sign(&p, &bad_amt).unwrap_err(), RejectReason::AmountExceedsCap);
    }

    #[test]
    fn refuses_to_evict_unexpired_nonces_and_prunes_expired_entries() {
        let mut s = TribunalEnclaveSigner::generate_ephemeral_with_capacity(2);
        let p = sample_policy();
        let mut r1 = sample_req();
        r1.nonce = "nonce-keep-1".into();
        assert!(s.evaluate_and_sign(&p, &r1).is_ok());

        let mut r2 = sample_req();
        r2.nonce = "nonce-keep-2".into();
        assert!(s.evaluate_and_sign(&p, &r2).is_ok());

        // Cache full with unexpired nonces -> MUST fail closed instead of evicting r1!
        let mut r3 = sample_req();
        r3.nonce = "nonce-new-03".into();
        assert_eq!(s.evaluate_and_sign(&p, &r3).unwrap_err(), RejectReason::NonceCacheFull);
        assert_eq!(s.evaluate_and_sign(&p, &r1).unwrap_err(), RejectReason::NonceReplayed);

        // Once time advances past r1/r2 expiry under a newer policy, expired entries are pruned.
        let mut p_later = p.clone();
        p_later.expires_at_ms = 5_000_000;
        r3.now_ms = 2_500_000;
        assert!(s.evaluate_and_sign(&p_later, &r3).is_ok());
    }

    #[test]
    fn payload_hash_binds_package_function_slippage_and_gas() {
        let base = TribunalEnclaveSigner::compute_payload_hash(&sample_req());

        let mut d_pkg = sample_req();
        d_pkg.target_package = "0x1111111111111111111111111111111111111111111111111111111111111111".into();
        assert_ne!(base, TribunalEnclaveSigner::compute_payload_hash(&d_pkg));

        let mut d_fn = sample_req();
        d_fn.target_function = "other_fn".into();
        assert_ne!(base, TribunalEnclaveSigner::compute_payload_hash(&d_fn));

        let mut d_slip = sample_req();
        d_slip.slippage_bps = 51;
        assert_ne!(base, TribunalEnclaveSigner::compute_payload_hash(&d_slip));

        let mut d_gas = sample_req();
        d_gas.gas_budget_mist = 10_000_001;
        assert_ne!(base, TribunalEnclaveSigner::compute_payload_hash(&d_gas));
    }

    #[test]
    fn validates_hex_nonce_length_clock_monotonicity_and_unpadded_addresses() {
        let mut s = TribunalEnclaveSigner::generate_ephemeral();
        let p = sample_policy();
        let base = sample_req();

        let mut bad_hex = base.clone();
        bad_hex.policy_hash_hex = "zz".repeat(32);
        assert_eq!(s.evaluate_and_sign(&p, &bad_hex).unwrap_err(), RejectReason::InvalidPolicyHashHex);

        let mut long_nonce = base.clone();
        long_nonce.nonce = "n".repeat(MAX_NONCE_LEN + 1);
        assert_eq!(s.evaluate_and_sign(&p, &long_nonce).unwrap_err(), RejectReason::InvalidNonce);

        let mut zero_clk = base.clone();
        zero_clk.now_ms = 0;
        assert_eq!(s.evaluate_and_sign(&p, &zero_clk).unwrap_err(), RejectReason::InvalidClock);

        // Short unpadded address normalizes identically to 64-hex canonical form
        let mut p_short = p.clone();
        p_short.allowed_recipient = "0x00ab".into();
        let mut r_padded = base.clone();
        r_padded.recipient = format!("0x{:0>64}", "ab");
        assert!(s.evaluate_and_sign(&p_short, &r_padded).is_ok());

        // Clock rollback rejected after signing at 1_500_000
        let mut rollback = base.clone();
        rollback.nonce = "nonce-rollback-1".into();
        rollback.now_ms = 1_499_999;
        assert_eq!(s.evaluate_and_sign(&p, &rollback).unwrap_err(), RejectReason::InvalidClock);

        // Rejected request with future now_ms must NOT poison monotonic floor
        let mut bad_future = base.clone();
        bad_future.nonce = "nonce-bad-future".into();
        bad_future.amount_mist = u64::MAX;
        bad_future.now_ms = 1_900_000;
        assert_eq!(s.evaluate_and_sign(&p, &bad_future).unwrap_err(), RejectReason::AmountExceedsCap);

        let mut ok_next = base.clone();
        ok_next.nonce = "nonce-ok-next".into();
        ok_next.now_ms = 1_600_000;
        assert!(s.evaluate_and_sign(&p, &ok_next).is_ok());

        // Excessive forward clock jump (> max_clock_jump_ms) rejected cleanly
        let mut far_jump = base.clone();
        far_jump.nonce = "nonce-far-jump".into();
        far_jump.now_ms = 1_600_000 + DEFAULT_MAX_CLOCK_JUMP_MS + 1;
        let mut p_far = p.clone();
        p_far.expires_at_ms = far_jump.now_ms + 60_000;
        assert_eq!(s.evaluate_and_sign(&p_far, &far_jump).unwrap_err(), RejectReason::InvalidClock);
    }
}
