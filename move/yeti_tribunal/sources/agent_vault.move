/// YETI TRIBUNAL — Restricted Agent Execution Vault, Nonce Replay Guard & Receipt Ledger.
module yeti_tribunal::agent_vault;

use sui::clock::Clock;
use sui::event;
use sui::table::{Self, Table};

const MAX_SLIPPAGE_BPS: u64 = 500;

const ENotOwner: u64 = 1;
const EVaultPaused: u64 = 2;
const ESpendCapExceeded: u64 = 3;
const ESlippageExceeded: u64 = 4;
const EPolicyExpired: u64 = 5;
const ENonceReplayed: u64 = 6;
const EInvalidRecipient: u64 = 7;
const EInvalidHashLength: u64 = 8;
const EInvalidCap: u64 = 9;
const EEnclaveRevoked: u64 = 10;

public struct AgentVault has key, store {
    id: UID,
    owner: address,
    guardian: address,
    approved_recipient: address,
    max_spend_per_day_mist: u64,
    spent_today_mist: u64,
    last_reset_ms: u64,
    max_slippage_bps: u64,
    paused: bool,
    revoked: bool,
    used_nonces: Table<vector<u8>, bool>,
    last_receipt_sha256: vector<u8>,
    last_tx_policy_hash: vector<u8>,
    execution_count: u64,
}

public struct ExecutionAuthorizedEvent has copy, drop {
    vault_id: ID,
    recipient: address,
    amount_mist: u64,
    policy_hash: vector<u8>,
    receipt_sha256: vector<u8>,
    nonce: vector<u8>,
}

public struct VaultStateEvent has copy, drop {
    vault_id: ID,
    paused: bool,
    revoked: bool,
    actor: address,
}

public fun create_agent_vault(
    guardian: address,
    approved_recipient: address,
    max_spend_per_day_mist: u64,
    max_slippage_bps: u64,
    clock: &Clock,
    ctx: &mut TxContext,
): AgentVault {
    assert!(max_spend_per_day_mist > 0, EInvalidCap);
    assert!(max_slippage_bps > 0 && max_slippage_bps <= MAX_SLIPPAGE_BPS, ESlippageExceeded);
    assert!(approved_recipient != @0x0, EInvalidRecipient);
    assert!(guardian != @0x0, ENotOwner);
    AgentVault {
        id: object::new(ctx),
        owner: ctx.sender(),
        guardian,
        approved_recipient,
        max_spend_per_day_mist,
        spent_today_mist: 0,
        last_reset_ms: clock.timestamp_ms(),
        max_slippage_bps,
        paused: false,
        revoked: false,
        used_nonces: table::new(ctx),
        last_receipt_sha256: vector[],
        last_tx_policy_hash: vector[],
        execution_count: 0,
    }
}

/// Authorize & record a policy-compliant autonomous agent execution.
/// Enforces: non-revoked, non-paused, TTL active, single-use nonce, approved recipient,
/// slippage ceiling, rolling 24h spend cap, and 32-byte SHA-256 receipt anchoring.
public fun authorize_execution(
    vault: &mut AgentVault,
    recipient: address,
    amount_mist: u64,
    slippage_bps: u64,
    expires_at_ms: u64,
    nonce: vector<u8>,
    policy_hash: vector<u8>,
    receipt_sha256: vector<u8>,
    clock: &Clock,
    ctx: &TxContext,
) {
    assert!(ctx.sender() == vault.owner, ENotOwner);
    assert!(!vault.revoked, EEnclaveRevoked);
    assert!(!vault.paused, EVaultPaused);
    let now = clock.timestamp_ms();
    assert!(now <= expires_at_ms, EPolicyExpired);
    assert!(!vault.used_nonces.contains(nonce), ENonceReplayed);
    assert!(recipient == vault.approved_recipient, EInvalidRecipient);
    assert!(slippage_bps <= vault.max_slippage_bps, ESlippageExceeded);
    assert!(policy_hash.length() == 32 && receipt_sha256.length() == 32, EInvalidHashLength);

    if ((now as u128) >= (vault.last_reset_ms as u128) + 86_400_000) {
        vault.spent_today_mist = 0;
        vault.last_reset_ms = now;
    };
    let next_total = (vault.spent_today_mist as u128) + (amount_mist as u128);
    assert!(next_total <= (vault.max_spend_per_day_mist as u128), ESpendCapExceeded);

    vault.used_nonces.add(nonce, true);
    vault.spent_today_mist = next_total as u64;
    vault.last_tx_policy_hash = policy_hash;
    vault.last_receipt_sha256 = receipt_sha256;
    vault.execution_count = vault.execution_count + 1;

    event::emit(ExecutionAuthorizedEvent {
        vault_id: object::id(vault),
        recipient,
        amount_mist,
        policy_hash,
        receipt_sha256,
        nonce,
    });
}

public fun set_paused(vault: &mut AgentVault, paused: bool, ctx: &TxContext) {
    let sender = ctx.sender();
    if (paused) {
        assert!(sender == vault.owner || sender == vault.guardian, ENotOwner);
    } else {
        assert!(sender == vault.owner, ENotOwner);
    };
    vault.paused = paused;
    event::emit(VaultStateEvent {
        vault_id: object::id(vault),
        paused,
        revoked: vault.revoked,
        actor: sender,
    });
}

/// Permanently revoke autonomous agent authority for this vault.
public fun revoke_vault(vault: &mut AgentVault, ctx: &TxContext) {
    let sender = ctx.sender();
    assert!(sender == vault.owner || sender == vault.guardian, ENotOwner);
    vault.revoked = true;
    vault.paused = true;
    event::emit(VaultStateEvent {
        vault_id: object::id(vault),
        paused: true,
        revoked: true,
        actor: sender,
    });
}

public fun execution_count(vault: &AgentVault): u64 { vault.execution_count }
public fun spent_today_mist(vault: &AgentVault): u64 { vault.spent_today_mist }
public fun is_revoked(vault: &AgentVault): bool { vault.revoked }
public fun is_paused(vault: &AgentVault): bool { vault.paused }
