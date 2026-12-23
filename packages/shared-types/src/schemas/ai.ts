import { z } from 'zod';
import { BlobIdSchema } from './walrus.js';

export const CopilotPersonaEnum = z.enum([
  'auditor',
  'strategist',
  'chronicler',
  'creative_director',
]);
export type CopilotPersona = z.infer<typeof CopilotPersonaEnum>;

export const UntrustedXmlEnvelopeSchema = z.object({
  source: z.enum(['onchain_name', 'walrus_blob', 'user_query', 'suins', 'move_abi']),
  identifier: z.string().max(160),
  sanitizedPayload: z.string().max(16_000),
  injectionScore: z.number().min(0).max(1),
  flaggedPatterns: z.array(z.string()),
});
export type UntrustedXmlEnvelope = z.infer<typeof UntrustedXmlEnvelopeSchema>;

export const ToolCallRequestSchema = z.object({
  id: z.string().min(1),
  tool: z.enum([
    'audit_package',
    'inspect_walrus_blob',
    'quote_deepbook_route',
    'build_dust_forge_dry_run',
    'query_foundation_impact',
    'analyze_yeti_wallet',
    'generate_flurry_brief',
    'simulate_trial_move',
  ]),
  arguments: z.record(z.string(), z.unknown()),
  requiresDryRunGate: z.boolean(),
});
export type ToolCallRequest = z.infer<typeof ToolCallRequestSchema>;

export const ReasoningTraceNodeSchema = z.object({
  id: z.string().min(1),
  parentId: z.string().nullable(),
  persona: CopilotPersonaEnum,
  stepKind: z.enum(['ingest', 'sanitize', 'tool_call', 'verify', 'synthesize', 'dry_run_gate']),
  label: z.string(),
  detail: z.string(),
  durationMs: z.number().min(0),
  timestampMs: z.number().int().min(0),
});
export type ReasoningTraceNode = z.infer<typeof ReasoningTraceNodeSchema>;

export const FlurryCampaignBriefSchema = z.object({
  campaignId: z.string().min(1),
  title: z.string().min(1).max(120),
  stage: z.enum(['GlacierPeak', 'TokyoAlley', 'SolarWellSite', 'LunarOrbit']),
  lensMm: z.enum(['35', '50', '85']),
  pose: z.enum(['idle_breathe', 'meditate_think', 'shield_alert', 'celebrate_water', 'strike_combo']),
  caption: z.string().max(280),
  hashtags: z.array(z.string()),
  telemetryOverlay: z.boolean(),
  walrusBlobId: BlobIdSchema.optional(),
});
export type FlurryCampaignBrief = z.infer<typeof FlurryCampaignBriefSchema>;

export const CopilotResponseSchema = z.object({
  responseId: z.string().min(1),
  persona: CopilotPersonaEnum,
  mode: z.enum(['simple', 'pro']),
  answer: z.string(),
  toolCalls: z.array(ToolCallRequestSchema),
  trace: z.array(ReasoningTraceNodeSchema),
  dryRunRequired: z.boolean(),
  traceBlobReadyJson: z.string().optional(),
  warnings: z.array(z.string()),
});
export type CopilotResponse = z.infer<typeof CopilotResponseSchema>;
