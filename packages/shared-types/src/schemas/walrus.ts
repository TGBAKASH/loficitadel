import { z } from 'zod';

/** Base64url Walrus Blob ID (16..128 chars, strict anti-SSRF pattern) */
export const BlobIdSchema = z
  .string()
  .min(16)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/, 'Invalid base64url Walrus Blob ID');

export const SuiObjectIdSchema = z
  .string()
  .regex(/^0x[0-9a-fA-F]{1,64}$/, 'Invalid Sui object/package address');

export const WalrusContentKindSchema = z.enum([
  'audit',
  'capsule',
  'flurry_card',
  'replay',
  'certificate',
  'quilt',
  'generic',
]);
export type WalrusContentKind = z.infer<typeof WalrusContentKindSchema>;

export const SliverStatusSchema = z.enum(['online', 'offline', 'degraded', 'reconstructing']);
export type SliverStatus = z.infer<typeof SliverStatusSchema>;

export const SliverDescriptorSchema = z.object({
  index: z.number().int().min(0),
  row: z.number().int().min(0),
  col: z.number().int().min(0),
  axis: z.enum(['primary', 'secondary', 'parity']),
  nodeId: z.string().min(1),
  byteSize: z.number().int().min(0),
  checksumHex: z.string().regex(/^[0-9a-f]{8,64}$/i),
  status: SliverStatusSchema,
  radialVector: z.tuple([z.number(), z.number(), z.number()]),
});
export type SliverDescriptor = z.infer<typeof SliverDescriptorSchema>;

export const RedStuffMatrixSchema = z.object({
  blobId: BlobIdSchema,
  dataRows: z.number().int().min(2).max(16),
  dataCols: z.number().int().min(2).max(16),
  parityRows: z.number().int().min(1).max(8),
  parityCols: z.number().int().min(1).max(8),
  totalNodes: z.number().int().min(4),
  offlineNodes: z.array(z.number().int().min(0)),
  recoverable: z.boolean(),
  redundancyRatio: z.number().positive(),
  reconstructedCount: z.number().int().min(0),
  originalByteSize: z.number().int().min(0),
  slivers: z.array(SliverDescriptorSchema),
  verifiedMatch: z.boolean(),
  recoveryStepsMs: z.number().min(0),
});
export type RedStuffMatrix = z.infer<typeof RedStuffMatrixSchema>;

export const CrystalGeometrySchema = z.object({
  blobId: BlobIdSchema,
  seedHex: z.string().length(64),
  polyhedronGenus: z.enum(['icosahedron', 'dodecahedron', 'octa_prism', 'stellated_core']),
  subdivisions: z.number().int().min(1).max(3),
  heightScale: z.number().min(0.6).max(2.6),
  radiusScale: z.number().min(0.6).max(1.8),
  primaryColorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  secondaryColorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  emissiveColorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  absorptionDensity: z.number().min(0.2).max(4.0),
  crackDensity: z.number().min(0).max(1),
  entropyScore: z.number().min(0).max(1),
  orbitalRings: z.number().int().min(1).max(5),
  sliverVectors: z.array(z.tuple([z.number(), z.number(), z.number()])),
  entropyBuckets64: z.array(z.number().min(0).max(1)).length(64),
  detectedMime: z.string().min(1),
  byteLength: z.number().int().min(0),
});
export type CrystalGeometry = z.infer<typeof CrystalGeometrySchema>;

export const QuiltFileEntrySchema = z.object({
  path: z.string().min(1).max(255),
  mimeType: z.string().min(1),
  byteSize: z.number().int().min(0),
  offset: z.number().int().min(0),
  sha256: z.string().regex(/^[0-9a-f]{64}$/i),
});
export type QuiltFileEntry = z.infer<typeof QuiltFileEntrySchema>;

export const QuiltManifestSchema = z.object({
  version: z.literal(1),
  quiltId: z.string().min(1),
  title: z.string().min(1).max(140),
  createdAtIso: z.string(),
  totalBytes: z.number().int().min(0),
  entries: z.array(QuiltFileEntrySchema).min(1).max(64),
  rootSha256: z.string().regex(/^[0-9a-f]{64}$/i),
});
export type QuiltManifest = z.infer<typeof QuiltManifestSchema>;

export const EncryptedCapsuleHeaderSchema = z.object({
  version: z.literal(1),
  cipher: z.literal('AES-256-GCM'),
  kdf: z.enum(['PBKDF2-SHA256', 'HKDF-SHA256']),
  iterations: z.number().int().min(100_000).max(2_000_000),
  saltB64: z.string().min(16),
  ivB64: z.string().min(12),
  originalMime: z.string().min(1),
  originalName: z.string().min(1).max(180),
  originalByteSize: z.number().int().min(0),
  ciphertextSha256: z.string().regex(/^[0-9a-f]{64}$/i),
  createdAtIso: z.string(),
});
export type EncryptedCapsuleHeader = z.infer<typeof EncryptedCapsuleHeaderSchema>;

export const DagEdgeSchema = z.object({
  parentBlobId: BlobIdSchema,
  childBlobId: BlobIdSchema,
  relation: z.enum(['supersedes', 'references', 'derived_from', 'replay_of', 'attests']),
  label: z.string().max(120).optional(),
  timestampMs: z.number().int().min(0),
});
export type DagEdge = z.infer<typeof DagEdgeSchema>;

export const BlobSummaryRecordSchema = z.object({
  blobId: BlobIdSchema,
  kind: WalrusContentKindSchema,
  title: z.string().max(160),
  ownerAddress: SuiObjectIdSchema.optional(),
  sizeBytes: z.number().int().min(0),
  mimeType: z.string(),
  epochEnd: z.number().int().min(0),
  entropyScore: z.number().min(0).max(1),
  anchoredTxDigest: z.string().optional(),
  createdAtIso: z.string(),
});
export type BlobSummaryRecord = z.infer<typeof BlobSummaryRecordSchema>;
