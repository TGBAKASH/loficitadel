/// YETI TRIBUNAL — Native Sui `0x2::nitro_attestation` Enclave Registry.
///
/// Follows the official MystenLabs Nautilus verification model:
///   1. Admin pins exact 48-byte SHA-384 `PCR0` (EIF image), `PCR1` (kernel),
///      and `PCR2` (application container) inside `EnclaveConfig`.
///   2. `register_enclave` consumes a REAL `sui::nitro_attestation::NitroAttestationDocument`
///      parsed & AWS-Root-CA-verified by `0x2::nitro_attestation::load_nitro_attestation`.
///      No arbitrary unverified PCR strings or self-claimed keys are ever accepted!
///   3. `verify_enclave_signature` checks that the enclave is active (non-revoked)
///      and validates an Ed25519 signature from the hardware-bound key.
module yeti_tribunal::enclave_registry;

use sui::ed25519;
use sui::event;
use sui::nitro_attestation::{Self, NitroAttestationDocument};

const PCR_LEN_SHA384: u64 = 48;

const EInvalidPcrLength: u64 = 2;
const EPcrMismatch: u64 = 3;
const EMissingPublicKey: u64 = 4;
const EEnclaveRevoked: u64 = 5;
const EInvalidSignature: u64 = 6;
const EEnclaveAlreadyRevoked: u64 = 7;

public struct RegistryAdminCap has key, store {
    id: UID,
}

public struct EnclaveConfig has key {
    id: UID,
    admin: address,
    expected_pcr0: vector<u8>,
    expected_pcr1: vector<u8>,
    expected_pcr2: vector<u8>,
    version: u64,
}

public struct RegisteredEnclave has key, store {
    id: UID,
    config_id: ID,
    enclave_pk: vector<u8>,
    pcr0: vector<u8>,
    pcr1: vector<u8>,
    pcr2: vector<u8>,
    attested_at_ms: u64,
    config_version: u64,
    active: bool,
}

public struct PcRsUpdatedEvent has copy, drop {
    config_id: ID,
    version: u64,
}

public struct EnclaveRegisteredEvent has copy, drop {
    enclave_id: ID,
    config_id: ID,
    config_version: u64,
    attested_at_ms: u64,
}

public struct EnclaveRevokedEvent has copy, drop {
    enclave_id: ID,
    actor: address,
}

#[allow(lint(share_owned))]
fun init(ctx: &mut TxContext) {
    let admin = ctx.sender();
    transfer::public_transfer(RegistryAdminCap { id: object::new(ctx) }, admin);
    // Initial zeroed PCR placeholders prevent ANY enclave from registering until
    // the admin pins real SHA-384 measurements from a reproducible `.eif` build!
    transfer::share_object(EnclaveConfig {
        id: object::new(ctx),
        admin,
        expected_pcr0: vector[],
        expected_pcr1: vector[],
        expected_pcr2: vector[],
        version: 0,
    });
}

/// Pin or rotate expected AWS Nitro SHA-384 PCR0/PCR1/PCR2 measurements.
/// Authorization is governed by holding `RegistryAdminCap` (safe for multisig / hardware custody).
public fun update_pcrs(
    config: &mut EnclaveConfig,
    _admin: &RegistryAdminCap,
    pcr0: vector<u8>,
    pcr1: vector<u8>,
    pcr2: vector<u8>,
    _ctx: &TxContext,
) {
    assert!(pcr0.length() == PCR_LEN_SHA384, EInvalidPcrLength);
    assert!(pcr1.length() == PCR_LEN_SHA384, EInvalidPcrLength);
    assert!(pcr2.length() == PCR_LEN_SHA384, EInvalidPcrLength);
    config.expected_pcr0 = pcr0;
    config.expected_pcr1 = pcr1;
    config.expected_pcr2 = pcr2;
    config.version = config.version + 1;
    event::emit(PcRsUpdatedEvent {
        config_id: object::id(config),
        version: config.version,
    });
}

/// Extract & verify PCR0/1/2 + public key from a real Sui-verified NitroAttestationDocument.
///
/// PTB Invocation Pattern (official MystenLabs Nautilus standard):
///   Command 0: `0x2::nitro_attestation::load_nitro_attestation(raw_attestation_bytes, &Clock)`
///   Command 1: `yeti_tribunal::enclave_registry::register_from_verified_doc(&EnclaveConfig, doc)`
/// `load_nitro_attestation` is protocol-restricted `entry fun`, guaranteeing CBOR/COSE
/// + AWS Nitro Root CA verification occurred before our Move module receives `doc`.
public fun register_from_verified_doc(
    config: &EnclaveConfig,
    doc: NitroAttestationDocument,
    ctx: &mut TxContext,
): RegisteredEnclave {
    assert!(config.expected_pcr0.length() == PCR_LEN_SHA384, EInvalidPcrLength);
    let mut got_pcr0 = vector[];
    let mut got_pcr1 = vector[];
    let mut got_pcr2 = vector[];
    let entries = nitro_attestation::pcrs(&doc);
    let mut i = 0u64;
    let n = entries.length();
    while (i < n) {
        let entry = entries.borrow(i);
        let idx = nitro_attestation::index(entry);
        let val = *nitro_attestation::value(entry);
        if (idx == 0) got_pcr0 = val;
        if (idx == 1) got_pcr1 = val;
        if (idx == 2) got_pcr2 = val;
        i = i + 1;
    };
    assert!(got_pcr0 == config.expected_pcr0, EPcrMismatch);
    assert!(got_pcr1 == config.expected_pcr1, EPcrMismatch);
    assert!(got_pcr2 == config.expected_pcr2, EPcrMismatch);

    let pk_opt = nitro_attestation::public_key(&doc);
    assert!(pk_opt.is_some(), EMissingPublicKey);
    let enclave_pk = *pk_opt.borrow();
    assert!(enclave_pk.length() == 32, EMissingPublicKey);

    let uid = object::new(ctx);
    let enclave_id = object::uid_to_inner(&uid);
    let attested_at_ms = *nitro_attestation::timestamp(&doc);
    event::emit(EnclaveRegisteredEvent {
        enclave_id,
        config_id: object::id(config),
        config_version: config.version,
        attested_at_ms,
    });
    RegisteredEnclave {
        id: uid,
        config_id: object::id(config),
        enclave_pk,
        pcr0: got_pcr0,
        pcr1: got_pcr1,
        pcr2: got_pcr2,
        attested_at_ms,
        config_version: config.version,
        active: true,
    }
}

/// Immediately revoke a compromised or outdated enclave registration.
public fun revoke_enclave(
    enclave: &mut RegisteredEnclave,
    _admin: &RegistryAdminCap,
    ctx: &TxContext,
) {
    assert!(enclave.active, EEnclaveAlreadyRevoked);
    enclave.active = false;
    event::emit(EnclaveRevokedEvent {
        enclave_id: object::id(enclave),
        actor: ctx.sender(),
    });
}

/// Verify an Ed25519 signature over `payload` against a non-revoked registered enclave key.
public fun verify_enclave_signature(
    enclave: &RegisteredEnclave,
    config: &EnclaveConfig,
    signature: &vector<u8>,
    payload: &vector<u8>,
): bool {
    assert!(enclave.active, EEnclaveRevoked);
    assert!(enclave.config_id == object::id(config), EPcrMismatch);
    assert!(enclave.config_version == config.version, EPcrMismatch);
    assert!(
        ed25519::ed25519_verify(signature, &enclave.enclave_pk, payload),
        EInvalidSignature,
    );
    true
}

/// Pure helper usable by unit tests and off-chain checks.
public fun verify_raw_ed25519(sig: &vector<u8>, pk: &vector<u8>, msg: &vector<u8>): bool {
    ed25519::ed25519_verify(sig, pk, msg)
}

#[test_only]
public fun create_config_for_testing(ctx: &mut TxContext): (RegistryAdminCap, EnclaveConfig) {
    (
        RegistryAdminCap { id: object::new(ctx) },
        EnclaveConfig {
            id: object::new(ctx),
            admin: ctx.sender(),
            expected_pcr0: vector[],
            expected_pcr1: vector[],
            expected_pcr2: vector[],
            version: 0,
        },
    )
}

#[test_only]
public fun share_config_for_testing(cfg: EnclaveConfig) {
    transfer::share_object(cfg);
}

#[test_only]
public fun create_enclave_for_testing(
    config: &EnclaveConfig,
    pk: vector<u8>,
    ctx: &mut TxContext,
): RegisteredEnclave {
    RegisteredEnclave {
        id: object::new(ctx),
        config_id: object::id(config),
        enclave_pk: pk,
        pcr0: config.expected_pcr0,
        pcr1: config.expected_pcr1,
        pcr2: config.expected_pcr2,
        attested_at_ms: 1,
        config_version: config.version,
        active: true,
    }
}

public fun is_active(enclave: &RegisteredEnclave): bool { enclave.active }
public fun config_version(config: &EnclaveConfig): u64 { config.version }
public fun enclave_pk(enclave: &RegisteredEnclave): &vector<u8> { &enclave.enclave_pk }
