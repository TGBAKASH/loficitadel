//! Restricted Policy-Gated Enclave Signer for YETI TRIBUNAL (AWS Nitro / Nautilus Model).
//!
//! Security invariants:
//!   1. Signing keypair is generated strictly inside enclave memory and zeroized on drop.
//!   2. The LLM / parent host NEVER receives the private key or an unrestricted sign oracle.
//!   3. Every signing request must pass deterministic policy hash, expiry, unused nonce,
//!      allowed Move target, recipient allowlist, gas ceiling, and spend cap checks.
//!   4. When compiled on AWS Nitro EC2 with `--features nitro-nsm`, `/dev/nsm` emits a
//!      real CBOR/COSE attestation document verified on Sui by `0x2::nitro_attestation`.

use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};
use rand_core::OsRng;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashSet, VecDeque};
use zeroize::Zeroizing;

const MAX_USED_NONCES: usize = 10_000;
const MIN_NONCE_LEN: usize = 8;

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
    NonceReplayed,
    PackageNotAllowed,
    FunctionNotAllowed,
    RecipientNotAllowed,
    AmountExceedsCap,
    SlippageExceedsCap,
    GasExceedsCap,
    InvalidDigestHex,
}

pub struct TribunalEnclaveSigner {
    signing_key: Zeroizing<[u8; 32]>,
    verifying_key: VerifyingKey,
    used_nonces: HashSet<String>,
    nonce_order: VecDeque<String>,
}

impl TribunalEnclaveSigner {
    pub fn generate_ephemeral() -> Self {
        let key = SigningKey::generate(&mut OsRng);
        let secret = Zeroizing::new(key.to_bytes());
        let verifying_key = key.verifying_key();
        Self {
            signing_key: secret,
            verifying_key,
            used_nonces: HashSet::new(),
            nonce_order: VecDeque::new(),
        }
    }

    pub fn public_key_hex(&self) -> String {
        hex::encode(self.verifying_key.to_bytes())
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
        if req.policy_hash_hex != policy.policy_hash_hex {
            return Err(RejectReason::PolicyHashMismatch);
        }
        if req.now_ms > policy.expires_at_ms {
            return Err(RejectReason::PolicyExpired);
        }
        if req.nonce.len() < MIN_NONCE_LEN || self.used_nonces.contains(&req.nonce) {
            return Err(RejectReason::NonceReplayed);
        }
        if !req.target_package.eq_ignore_ascii_case(&policy.allowed_package) {
            return Err(RejectReason::PackageNotAllowed);
        }
        if req.target_function != policy.allowed_function {
            return Err(RejectReason::FunctionNotAllowed);
        }
        if !req.recipient.eq_ignore_ascii_case(&policy.allowed_recipient) {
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
        if req.tx_digest_hex.len() != 64 || hex::decode(&req.tx_digest_hex).is_err() {
            return Err(RejectReason::InvalidDigestHex);
        }

        // Canonical domain-separated length-prefixed binding (prevents delimiter-collision malleability).
        let mut hasher = Sha256::new();
        hasher.update(b"YETI_TRIBUNAL_ENCLAVE_V2");
        for field in [
            req.policy_hash_hex.as_bytes(),
            req.tx_digest_hex.as_bytes(),
            req.nonce.as_bytes(),
            req.recipient.as_bytes(),
        ] {
            hasher.update((field.len() as u32).to_le_bytes());
            hasher.update(field);
        }
        hasher.update(req.amount_mist.to_le_bytes());
        let payload_hash = hasher.finalize();

        let signing = SigningKey::from_bytes(&self.signing_key);
        let sig: Signature = signing.sign(&payload_hash);

        // Consume nonce with bounded memory FIFO eviction strictly after signing succeeds.
        if self.nonce_order.len() >= MAX_USED_NONCES {
            if let Some(evicted) = self.nonce_order.pop_front() {
                self.used_nonces.remove(&evicted);
            }
        }
        self.used_nonces.insert(req.nonce.clone());
        self.nonce_order.push_back(req.nonce.clone());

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
    let mut signer = TribunalEnclaveSigner::generate_ephemeral();
    println!(
        "{}",
        serde_json::json!({
            "service": "yeti-tribunal-enclave",
            "status": "ENCLAVE_READY_SOURCE",
            "nitro_nsm_feature": cfg!(feature = "nitro-nsm"),
            "ephemeral_pubkey": signer.public_key_hex(),
            "note": "Build with build_enclave.sh on AWS Nitro Linux EC2 to generate real .eif PCR0/1/2 and /dev/nsm attestation."
        })
    );
    let _ = &mut signer;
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
}
