/**
 * Complete Move abort code catalog across all 7 LOFI CITADEL packages,
 * plus HTTP/WS API error descriptors with Simple (plain-English) and Pro views.
 */

export interface CitadelErrorDescriptor {
  readonly code: number;
  readonly symbol: string;
  readonly module: string;
  readonly httpStatus: number;
  readonly simpleMessage: string;
  readonly proMessage: string;
  readonly retryable: boolean;
}

export const MOVE_ABORT_CODES: Record<string, CitadelErrorDescriptor> = {
  // citadel_core (1000-1099)
  E_CORE_NOT_ADMIN: {
    code: 1001,
    symbol: 'ENotAdmin',
    module: 'citadel_core::config',
    httpStatus: 403,
    simpleMessage: 'Only protocol stewards can change Glacier settings.',
    proMessage: 'Caller lacks citadel_core::config::AdminCap capability.',
    retryable: false,
  },
  E_CORE_PAUSED: {
    code: 1002,
    symbol: 'ECircuitBreakerActive',
    module: 'citadel_core::config',
    httpStatus: 503,
    simpleMessage: 'This action is briefly paused for safety checks.',
    proMessage: 'ProtocolConfig.paused == true; circuit breaker blocks mutating entrypoints.',
    retryable: true,
  },
  E_CORE_TIMELOCK_PENDING: {
    code: 1003,
    symbol: 'ETimelockNotReady',
    module: 'citadel_core::config',
    httpStatus: 409,
    simpleMessage: 'This config update is still inside its 24-hour safety waiting period.',
    proMessage: 'clock.timestamp_ms() < pending_update.execute_after_ms (86_400_000 ms timelock).',
    retryable: true,
  },
  E_CORE_BPS_OUT_OF_RANGE: {
    code: 1004,
    symbol: 'EInvalidSplitBps',
    module: 'citadel_core::config',
    httpStatus: 400,
    simpleMessage: 'Clean-water split must stay between 1% and 5%.',
    proMessage: 'split_bps outside inclusive invariant [100, 500].',
    retryable: false,
  },
  E_CORE_VERSION_MISMATCH: {
    code: 1005,
    symbol: 'EVersionMismatch',
    module: 'citadel_core::config',
    httpStatus: 409,
    simpleMessage: 'Please refresh — a newer version of the Glacier contract is active.',
    proMessage: 'config.version != CURRENT_PACKAGE_VERSION; migration gate aborted execution.',
    retryable: false,
  },
  E_CORE_UNAUTHORIZED_MODULE: {
    code: 1006,
    symbol: 'EUnauthorizedModule',
    module: 'citadel_core::registry',
    httpStatus: 403,
    simpleMessage: 'This module is not approved to write to the Glacier registry.',
    proMessage: 'Module witness/address absent from ModuleRegistry allowlist.',
    retryable: false,
  },

  // walrus_oracle (2000-2099)
  E_WALRUS_INVALID_KIND: {
    code: 2001,
    symbol: 'EInvalidContentKind',
    module: 'walrus_oracle::blob_proof',
    httpStatus: 400,
    simpleMessage: 'Unrecognized Walrus artifact type.',
    proMessage: 'content_kind must be in [0..4] (audit|capsule|flurry_card|replay|certificate).',
    retryable: false,
  },
  E_WALRUS_DUPLICATE_BLOB: {
    code: 2002,
    symbol: 'EDuplicateBlobId',
    module: 'walrus_oracle::blob_proof',
    httpStatus: 409,
    simpleMessage: 'This Walrus crystal is already anchored on-chain.',
    proMessage: 'OracleRegistry.indexed_blobs already contains blob_id key.',
    retryable: false,
  },
  E_WALRUS_EMPTY_BLOB_ID: {
    code: 2003,
    symbol: 'EEmptyBlobId',
    module: 'walrus_oracle::blob_proof',
    httpStatus: 400,
    simpleMessage: 'Please provide a valid Walrus Blob ID.',
    proMessage: 'blob_id byte vector length must be between 16 and 128.',
    retryable: false,
  },
  E_WALRUS_QUORUM_NOT_MET: {
    code: 2004,
    symbol: 'EQuorumNotMet',
    module: 'walrus_oracle::attestation',
    httpStatus: 409,
    simpleMessage: 'Not enough validators have signed off on this dossier yet.',
    proMessage: 'attestation_count < required_quorum threshold.',
    retryable: true,
  },

  // yeti_legends (3000-3099)
  E_YETI_XP_CAP_EXCEEDED: {
    code: 3001,
    symbol: 'EXpCapExceeded',
    module: 'yeti_legends::yeti_pass',
    httpStatus: 429,
    simpleMessage: 'You reached today’s XP earning limit. Come back next epoch!',
    proMessage: 'epoch_xp_awarded + delta > MAX_XP_PER_EPOCH cap.',
    retryable: true,
  },
  E_YETI_QUEST_ALREADY_CLAIMED: {
    code: 3002,
    symbol: 'EQuestAlreadyClaimed',
    module: 'yeti_legends::quests',
    httpStatus: 409,
    simpleMessage: 'You already claimed this quest reward.',
    proMessage: 'Quest receipt key already present in YetiPass claimed_quests table.',
    retryable: false,
  },
  E_YETI_SELF_REFERRAL: {
    code: 3003,
    symbol: 'ESelfReferral',
    module: 'yeti_legends::yeti_pass',
    httpStatus: 400,
    simpleMessage: 'You cannot refer your own YetiPass.',
    proMessage: 'referrer_address == tx_context::sender(ctx).',
    retryable: false,
  },
  E_YETI_UNAUTHORIZED_SOURCE: {
    code: 3004,
    symbol: 'EUnauthorizedXpSource',
    module: 'yeti_legends::yeti_pass',
    httpStatus: 403,
    simpleMessage: 'XP can only come from verified Glacier modules.',
    proMessage: 'Missing authorized XP source witness in YetiLegendsRegistry.',
    retryable: false,
  },

  // deepbook_forge (4000-4099)
  E_FORGE_SPLIT_OUT_OF_RANGE: {
    code: 4001,
    symbol: 'ESplitBpsOutOfRange',
    module: 'deepbook_forge::forge_router',
    httpStatus: 400,
    simpleMessage: 'Water donation split must be between 1% and 5%.',
    proMessage: 'impact_split_bps invariant [100, 500] violated.',
    retryable: false,
  },
  E_FORGE_SLIPPAGE_EXCEEDED: {
    code: 4002,
    symbol: 'ESlippageExceeded',
    module: 'deepbook_forge::forge_router',
    httpStatus: 409,
    simpleMessage: 'Price moved past your safety limit — transaction cancelled cleanly.',
    proMessage: 'net_output_amount < min_output_floor assertion failed.',
    retryable: true,
  },
  E_FORGE_INTENT_EXPIRED: {
    code: 4003,
    symbol: 'EIntentExpired',
    module: 'deepbook_forge::intent_vault',
    httpStatus: 410,
    simpleMessage: 'This automated order expired and can be refunded.',
    proMessage: 'clock.timestamp_ms() > intent.expiry_ms.',
    retryable: false,
  },

  // water_steward (5000-5099)
  E_WATER_ZERO_DONATION: {
    code: 5001,
    symbol: 'EZeroDonation',
    module: 'water_steward::steward_badge',
    httpStatus: 400,
    simpleMessage: 'Donation amount must be greater than zero.',
    proMessage: 'coin::value(&payment) == 0 rejected.',
    retryable: false,
  },
  E_WATER_SITE_NOT_FOUND: {
    code: 5002,
    symbol: 'ESiteNotFound',
    module: 'water_steward::milestone',
    httpStatus: 404,
    simpleMessage: 'Clean-water well facility ID was not found.',
    proMessage: 'Table lookup missed requested facility site_id.',
    retryable: false,
  },

  // glacial_trials (6000-6099)
  E_TRIAL_SELF_MATCH: {
    code: 6001,
    symbol: 'ESelfMatchNotAllowed',
    module: 'glacial_trials::arena',
    httpStatus: 400,
    simpleMessage: 'You cannot challenge yourself to a PvP duel.',
    proMessage: 'challenger == creator address rejected in join_trial.',
    retryable: false,
  },
  E_TRIAL_BAD_PREIMAGE: {
    code: 6002,
    symbol: 'EInvalidCommitPreimage',
    module: 'glacial_trials::arena',
    httpStatus: 400,
    simpleMessage: 'Your revealed stance did not match your sealed commitment.',
    proMessage: 'blake2b256(stance || salt) != stored commitment digest.',
    retryable: false,
  },
  E_TRIAL_TIMEOUT_NOT_REACHED: {
    code: 6003,
    symbol: 'ETimeoutNotReached',
    module: 'glacial_trials::arena',
    httpStatus: 409,
    simpleMessage: 'Wait for the 3-minute reveal timer to finish before claiming victory.',
    proMessage: 'clock.timestamp_ms() < reveal_deadline_ms (180_000 ms).',
    retryable: true,
  },
  E_TRIAL_INVALID_STANCE: {
    code: 6004,
    symbol: 'EInvalidStance',
    module: 'glacial_trials::arena',
    httpStatus: 400,
    simpleMessage: 'Pick Cryo, Gale, Tectonic, or Aurora.',
    proMessage: 'stance value must be in 0..=3.',
    retryable: false,
  },

  // kiosk_bridge (7000-7099)
  E_KIOSK_NOT_OWNER: {
    code: 7001,
    symbol: 'ENotKioskOwner',
    module: 'kiosk_bridge::mystic_verifier',
    httpStatus: 403,
    simpleMessage: 'Only the Kiosk owner can verify these Mystic Yeti perks.',
    proMessage: 'KioskOwnerCap does not match target kiosk object ID.',
    retryable: false,
  },
  E_KIOSK_ITEM_MISSING: {
    code: 7002,
    symbol: 'EItemNotInKiosk',
    module: 'kiosk_bridge::mystic_verifier',
    httpStatus: 404,
    simpleMessage: 'Mystic Yeti NFT was not found inside that Kiosk.',
    proMessage: 'kiosk::has_item(kiosk, item_id) returned false.',
    retryable: false,
  },
};

export const API_ERROR_CODES = {
  INVALID_REQUEST: { code: 'INVALID_REQUEST', status: 400, simple: 'Please check your input and try again.' },
  UNAUTHORIZED: { code: 'UNAUTHORIZED', status: 401, simple: 'Authentication is required for this console.' },
  FORBIDDEN_HOST: { code: 'FORBIDDEN_HOST', status: 403, simple: 'Only verified Sui and Walrus addresses are allowed.' },
  NOT_FOUND: { code: 'NOT_FOUND', status: 404, simple: 'Requested resource was not found.' },
  RATE_LIMITED: { code: 'RATE_LIMITED', status: 429, simple: 'Too many requests — pause a moment and retry.' },
  UPSTREAM_UNAVAILABLE: { code: 'UPSTREAM_UNAVAILABLE', status: 502, simple: 'Sui or Walrus node is temporarily busy.' },
  INTERNAL_ERROR: { code: 'INTERNAL_ERROR', status: 500, simple: 'Something went wrong inside Glacier.' },
  PROMPT_INJECTION_BLOCKED: { code: 'PROMPT_INJECTION_BLOCKED', status: 400, simple: 'Unsafe instruction detected and quarantined.' },
  SIGNATURE_REPLAY: { code: 'SIGNATURE_REPLAY', status: 401, simple: 'Expired or replayed signature rejected.' },
  GAS_RELAY_CAP_REACHED: { code: 'GAS_RELAY_CAP_REACHED', status: 429, simple: 'Daily testnet gas relay limit reached.' },
} as const;

export type ApiErrorCode = keyof typeof API_ERROR_CODES;

/**
 * Shared Cloudflare Edge Worker error contract imported by BOTH `apps/web/worker/index.ts`
 * and browser callers (`WalletMirrorCard.tsx`, etc.) so string drift fails TypeScript immediately.
 */
export const EDGE_ERROR_CODES = [
  'intel_source_unavailable',
  'invalid_address',
  'invalid_at_timestamp',
  'invalid_coin_type',
  'invalid_pool',
  'invalid_query',
  'not_found',
  'upstream_rate_limited',
  'upstream_timeout',
  'upstream_payload_too_large',
  'upstream_error',
  'holders_upstream_error',
  'as_of_timestamp_mismatch',
  'origin_not_allowed',
  'rate_limit_exceeded',
] as const;

export type EdgeErrorCode = (typeof EDGE_ERROR_CODES)[number];

export function lookupMoveError(code: number): CitadelErrorDescriptor | undefined {
  return Object.values(MOVE_ABORT_CODES).find((entry) => entry.code === code);
}

export function formatErrorForMode(
  descriptor: CitadelErrorDescriptor,
  mode: 'simple' | 'pro',
): string {
  return mode === 'simple'
    ? descriptor.simpleMessage
    : `[${descriptor.code}] ${descriptor.module}::${descriptor.symbol} — ${descriptor.proMessage}`;
}
