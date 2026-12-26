import {
  DualNetworkSuiClient,
  auditNormalizedMovePackage,
  buildPresetLofiAudit,
  type NormalizedMoveInput,
  type SuiNetwork,
} from '@lofi-citadel/sui-engine';
import { LOFI_PACKAGE_ID, type MoveCapabilityAudit } from '@lofi-citadel/shared-types';

/**
 * Headless embeddable Yeti Shield audit utility (`@lofi-citadel/sui-shield`).
 */

export async function auditCoinPackage(
  packageId: string,
  options: { network?: SuiNetwork } = {},
): Promise<MoveCapabilityAudit> {
  if (packageId.toLowerCase() === LOFI_PACKAGE_ID.toLowerCase()) {
    return buildPresetLofiAudit();
  }
  const client = new DualNetworkSuiClient();
  const modules = await client.getNormalizedModules(packageId, options.network ?? 'mainnet');
  return auditNormalizedMovePackage({
    packageId,
    modules: modules as NormalizedMoveInput['modules'],
  });
}

function escapeHtmlAttr(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderShieldBadgeHtml(audit: MoveCapabilityAudit): string {
  const score = Number.isFinite(audit.overallScore)
    ? Math.max(0, Math.min(100, Math.round(audit.overallScore)))
    : 0;
  const safeGrade = escapeHtmlAttr(String(audit.grade ?? 'N/A').slice(0, 4));
  const color =
    score >= 85
      ? '#2DD4BF'
      : score >= 60
        ? '#F59E0B'
        : '#F43F5E';
  return `<span data-yeti-shield-grade="${safeGrade}" style="display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:#0B121D;border:1px solid ${color}55;color:${color};font-family:JetBrains Mono,monospace;font-size:12px;">YETI SHIELD ${safeGrade} · ${score}/100</span>`;
}
