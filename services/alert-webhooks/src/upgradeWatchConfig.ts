/**
 * GLACIER — Mainnet Protocol & Contract Event Watch Configuration.
 *
 * Covers the Sui Mainnet Production Checklist (`docs.sui.io`):
 *   - Monitor `glacier_guard` security events (`RegistryPauseEvent`, `RegistryMigratedEvent`, `VaultCreatedEvent`, `BudgetConsumedEvent`)
 *   - Monitor `UpgradeCap` / `AdminCap` ownership mutations on published Mainnet packages
 *   - Monitor bi-weekly `MystenLabs/sui` framework releases so dependencies never drift silently
 */

export interface GlacierUpgradeWatchConfig {
  readonly suiReleaseFeedUrl: string;
  readonly pinnedSuiRevision: string;
  readonly pinnedSuiReleaseTag: string;
  readonly watchedMoveEvents: readonly string[];
  readonly alertChannels: readonly ('webhook' | 'stdout')[];
  readonly pollIntervalMinutes: number;
}

export const GLACIER_MAINNET_WATCH_CONFIG: GlacierUpgradeWatchConfig = {
  suiReleaseFeedUrl: 'https://api.github.com/repos/MystenLabs/sui/releases/latest',
  pinnedSuiRevision: 'a303423c935923b65499483aaf0a6c53b376cf37',
  pinnedSuiReleaseTag: 'mainnet-v1.86.1',
  watchedMoveEvents: [
    'glacier_guard::guard_vault::RegistryMigratedEvent',
    'glacier_guard::guard_vault::RegistryPauseEvent',
    'glacier_guard::guard_vault::VaultCreatedEvent',
    'glacier_guard::guard_vault::GuardianRotatedEvent',
    'glacier_guard::guard_vault::ApprovedRecipientUpdatedEvent',
    'glacier_guard::guard_vault::AgentCapMintedEvent',
    'glacier_guard::guard_vault::AgentCapRevokedEvent',
    'glacier_guard::guard_vault::LimitsUpdatedEvent',
    'glacier_guard::guard_vault::BudgetConsumedEvent',
    'glacier_guard::guard_vault::VaultPauseEvent',
    'glacier_guard::guard_vault::CustodyEmergencyWithdrawEvent',
    'glacier_guard::guard_vault::AuditReceiptAnchoredEvent',
  ],
  alertChannels: ['stdout', 'webhook'],
  pollIntervalMinutes: 30,
};

/** Scrubs sensitive tokens/URLs before forwarding webhook alert payloads. */
export function sanitizeAlertSummary(raw: string): string {
  return raw
    .replace(/0x[0-9a-fA-F]{16,64}/g, (m) => `${m.slice(0, 8)}…${m.slice(-4)}`)
    .replace(/(indr_pat_|tide_live_|tide_test_|suiprivkey1)[A-Za-z0-9_-]+/g, '[REDACTED]')
    .slice(0, 500);
}
