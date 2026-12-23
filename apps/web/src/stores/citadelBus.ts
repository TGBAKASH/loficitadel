/**
 * Citadel Nervous System — Typed Cross-District Event Bus (`citadelBus.ts`).
 * Every district action publishes here so VFX bursts, Spatial Audio foley,
 * YetiPass XP, Ops Console logs, and the Live Activity Ticker stay 100% synced.
 */
import type { CitadelDistrictId, SquadAgentId, YetiStance } from '@lofi-citadel/shared-types';

export type CitadelEvent =
  | { type: 'district.changed'; district: CitadelDistrictId }
  | { type: 'walrus.crystal_pinned'; blobId: string; title: string; kind: 'audit' | 'certificate' | 'replay' | 'flurry' | 'mission' | 'capsule' | 'quilt'; parentBlobId?: string }
  | { type: 'walrus.node_toggled'; nodeIndex: number; offline: boolean; recoverable: boolean }
  | { type: 'walrus.reconstructed'; repairedCount: number; durationMs: number }
  | { type: 'shield.audit_completed'; packageId: string; grade: string; score: number }
  | { type: 'shield.homoglyph_tested'; suspicious: boolean; kind: 'homoglyph' | 'address_poisoning' }
  | { type: 'shield.pqc_signed'; algorithm: string }
  | { type: 'deepbook.swap_simulated'; poolKey: string; waterDonationSui: number; litersFunded: number; siteId: string }
  | { type: 'deepbook.laser_tick'; heightNorm: number; isWhaleWall: boolean }
  | { type: 'wellspring.donation_fired'; siteId: string; amountSui: number; litersFunded: number; source: string }
  | { type: 'vault.prop_equipped'; prop: string; equipped: boolean }
  | { type: 'vault.xp_earned'; amount: number; reason: string }
  | { type: 'flurry.exported'; format: 'png' | 'webm' | 'strip'; stage: string }
  | { type: 'trials.clash'; stance: YetiStance; outcome: -1 | 0 | 1; aiStance: YetiStance }
  | { type: 'trials.finished'; winner: 'player' | 'opponent' | 'draw'; replayBlobId: string }
  | { type: 'squad.mission_started'; missionId: string; preset: string; title: string }
  | { type: 'squad.post_emitted'; missionId: string; from: SquadAgentId; to: string; kind: string; headline: string }
  | { type: 'squad.veto_triggered'; missionId: string; reason: string }
  | { type: 'squad.mission_completed'; missionId: string; verdict: string; walrusBlobId: string }
  | { type: 'ui.click'; accent?: 'soft' | 'confirm' | 'warn' };

export interface BusEnvelope {
  readonly id: string;
  readonly timestampMs: number;
  readonly event: CitadelEvent;
}

type BusListener = (env: BusEnvelope) => void;

class CitadelEventBus {
  private readonly listeners = new Set<BusListener>();
  private readonly history: BusEnvelope[] = [];
  private readonly maxHistory = 80;

  emit(event: CitadelEvent): BusEnvelope {
    const env: BusEnvelope = {
      id: `ev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      timestampMs: Date.now(),
      event,
    };
    this.history.unshift(env);
    if (this.history.length > this.maxHistory) this.history.pop();
    for (const listener of this.listeners) {
      try {
        listener(env);
      } catch {
        // isolate subscriber errors
      }
    }
    return env;
  }

  subscribe(listener: BusListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getHistory(limit = 40): BusEnvelope[] {
    return this.history.slice(0, limit);
  }
}

export const citadelBus = new CitadelEventBus();
