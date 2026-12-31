import { z } from 'zod';
import { BlobIdSchema, SuiObjectIdSchema } from './walrus.js';

export const RiskSeveritySchema = z.enum(['safe', 'info', 'low', 'medium', 'high', 'critical']);
export type RiskSeverity = z.infer<typeof RiskSeveritySchema>;

export const RiskVectorSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  severity: RiskSeveritySchema,
  scoreImpact: z.number().min(0).max(100),
  simpleExplanation: z.string(),
  proEvidence: z.string(),
  mitigated: z.boolean(),
});
export type RiskVector = z.infer<typeof RiskVectorSchema>;

export const MoveCapKindSchema = z.enum([
  'TreasuryCap',
  'DenyCap',
  'UpgradeCap',
  'AdminCap',
  'MintCap',
  'Publisher',
  'TransferPolicyCap',
  'CustomCap',
]);
export type MoveCapKind = z.infer<typeof MoveCapKindSchema>;

export const MoveGraphNodeSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  kind: z.enum(['package', 'module', 'struct', 'capability', 'entry_fn', 'public_fn']),
  capKind: MoveCapKindSchema.optional(),
  riskLevel: RiskSeveritySchema,
  x: z.number().optional(),
  y: z.number().optional(),
  z: z.number().optional(),
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});
export type MoveGraphNode = z.infer<typeof MoveGraphNodeSchema>;

export const MoveGraphEdgeSchema = z.object({
  source: z.string().min(1),
  target: z.string().min(1),
  relation: z.enum(['contains', 'calls', 'guards', 'mutates', 'mints', 'upgrades']),
  weight: z.number().positive(),
});
export type MoveGraphEdge = z.infer<typeof MoveGraphEdgeSchema>;

export const ModuleCallGraphSchema = z.object({
  packageId: SuiObjectIdSchema,
  nodes: z.array(MoveGraphNodeSchema),
  edges: z.array(MoveGraphEdgeSchema),
});
export type ModuleCallGraph = z.infer<typeof ModuleCallGraphSchema>;

export const MoveCapabilityAuditSchema = z.object({
  packageId: SuiObjectIdSchema,
  coinType: z.string().optional(),
  symbol: z.string().optional(),
  auditedAtIso: z.string(),
  overallScore: z.number().min(0).max(100),
  grade: z.enum(['A+', 'A', 'B', 'C', 'D', 'F']),
  treasuryCapBurned: z.boolean(),
  denyCapPresent: z.boolean(),
  upgradeCapImmutable: z.boolean(),
  adminCapCount: z.number().int().min(0),
  privilegedEntryCount: z.number().int().min(0),
  totalModules: z.number().int().min(0),
  riskVectors: z.array(RiskVectorSchema),
  graph: ModuleCallGraphSchema,
  summarySimple: z.string(),
  summaryPro: z.string(),
});
export type MoveCapabilityAudit = z.infer<typeof MoveCapabilityAuditSchema>;

export const HolderClusterMemberSchema = z.object({
  address: z.string().min(1),
  balanceRaw: z.string().optional(),
  balanceFormatted: z.number().nonnegative().optional(),
  shareOfTotalSupplyPct: z.number().min(0).max(100).nullable().optional(),
  shareOfObservedSamplePct: z.number().min(0).max(100).optional(),
  primaryCategory: z.string().optional(),
  verificationStatus: z.string().optional(),
  confidenceLevel: z.string().optional(),
  evidenceSource: z.string().optional(),
  evidenceRef: z.string().nullable().optional(),
  edgeReason: z.string().optional(),
});
export type HolderClusterMember = z.infer<typeof HolderClusterMemberSchema>;

export const HolderClusterNodeSchema = z.object({
  clusterId: z.string().min(1),
  label: z.string(),
  addresses: z.array(SuiObjectIdSchema),
  combinedSharePct: z.number().min(0).max(100),
  denominatorBasis: z.enum(['total_supply', 'sample_only']).optional(),
  shareOfTotalSupplyPct: z.number().min(0).max(100).nullable().optional(),
  shareOfObservedSamplePct: z.number().min(0).max(100).optional(),
  sharedFunder: SuiObjectIdSchema.optional(),
  suspicious: z.boolean(),
  isMixedClassification: z.boolean().optional(),
  commonOwnershipProven: z.boolean().optional(),
  relationshipBasis: z.string().optional(),
  provesWhat: z.string().optional(),
  doesNotProveWhat: z.string().optional(),
  members: z.array(HolderClusterMemberSchema).optional(),
  position: z.tuple([z.number(), z.number(), z.number()]),
});
export type HolderClusterNode = z.infer<typeof HolderClusterNodeSchema>;

export const HolderConcentrationReportSchema = z.object({
  coinType: z.string(),
  totalHoldersSampled: z.number().int().min(0),
  giniCoefficient: z.number().min(0).max(1),
  hhiIndex: z.number().min(0).max(10000),
  top10SharePct: z.number().min(0).max(100),
  clusters: z.array(HolderClusterNodeSchema),
});
export type HolderConcentrationReport = z.infer<typeof HolderConcentrationReportSchema>;

export const SpamObjectClassificationSchema = z.object({
  objectId: SuiObjectIdSchema,
  objectType: z.string(),
  displayName: z.string(),
  classification: z.enum(['legitimate', 'low_value', 'homoglyph_spam', 'phishing_url', 'zero_liquidity']),
  confidence: z.number().min(0).max(1),
  reasons: z.array(z.string()),
  safeToBurnOrHide: z.boolean(),
});
export type SpamObjectClassification = z.infer<typeof SpamObjectClassificationSchema>;

export const AuditDossierSchema = z.object({
  dossierId: z.string().min(1),
  audit: MoveCapabilityAuditSchema,
  concentration: HolderConcentrationReportSchema.optional(),
  walrusBlobId: BlobIdSchema.optional(),
  anchoredTxDigest: z.string().optional(),
  supersedesBlobId: BlobIdSchema.optional(),
  signerFingerprint: z.string(),
  generatedByPersona: z.string(),
  generatedAtIso: z.string(),
});
export type AuditDossier = z.infer<typeof AuditDossierSchema>;
