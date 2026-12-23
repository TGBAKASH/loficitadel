import { z } from 'zod';
import { BlobIdSchema, SuiObjectIdSchema } from './walrus.js';

export const WellSiteMetricsSchema = z.object({
  id: z.string().min(1),
  country: z.string().min(1),
  region: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  facilities: z.number().int().min(1),
  dailyLiters: z.number().min(0),
  cumulativeLiters: z.number().min(0),
  residentsServed: z.number().int().min(0),
  solarPowered: z.boolean(),
  pumpFlowLpm: z.number().min(0),
  uptimePct: z.number().min(0).max(100),
  status: z.enum(['operational', 'expanding', 'education']),
  summary: z.string(),
  fundingTargetUsd: z.number().min(0),
  fundingRaisedUsd: z.number().min(0),
});
export type WellSiteMetrics = z.infer<typeof WellSiteMetricsSchema>;

export const DonationEventSchema = z.object({
  id: z.string().min(1),
  txDigest: z.string().min(1),
  donorAddress: SuiObjectIdSchema,
  donorSuins: z.string().optional(),
  amountSui: z.number().positive(),
  amountUsdEstimate: z.number().min(0),
  litersFunded: z.number().min(0),
  source: z.enum(['direct', 'dust_forge_split', 'swap_split', 'flurry_campaign']),
  targetSiteId: z.string(),
  certificateBlobId: BlobIdSchema.optional(),
  timestampMs: z.number().int().min(0),
});
export type DonationEvent = z.infer<typeof DonationEventSchema>;

export const WaterCertificateSchema = z.object({
  certificateId: z.string().min(1),
  donorAddress: SuiObjectIdSchema,
  donorSuins: z.string().optional(),
  badgeTier: z.enum(['Bronze', 'Silver', 'Gold', 'Glacier']),
  totalDonatedSui: z.number().min(0),
  totalLitersFunded: z.number().min(0),
  peopleSupportedEstimate: z.number().min(0),
  siteId: z.string(),
  walrusBlobId: BlobIdSchema.optional(),
  issuedAtIso: z.string(),
  txDigest: z.string().optional(),
});
export type WaterCertificate = z.infer<typeof WaterCertificateSchema>;

export const ImpactCalculationSchema = z.object({
  inputSui: z.number().min(0),
  inputUsd: z.number().min(0),
  litersProvided: z.number().min(0),
  daysOfDrinkingWaterForPerson: z.number().min(0),
  daysForVillageOf100: z.number().min(0),
  solarPumpRuntimeMinutes: z.number().min(0),
  badgeTierEarned: z.enum(['Bronze', 'Silver', 'Gold', 'Glacier']),
});
export type ImpactCalculation = z.infer<typeof ImpactCalculationSchema>;

export const DonorLeaderboardSchema = z.object({
  updatedAtIso: z.string(),
  totalRaisedUsd: z.number().min(0),
  totalLitersFunded: z.number().min(0),
  entries: z.array(
    z.object({
      rank: z.number().int().min(1),
      address: SuiObjectIdSchema,
      suins: z.string().optional(),
      donatedSui: z.number().min(0),
      litersFunded: z.number().min(0),
      badgeTier: z.enum(['Bronze', 'Silver', 'Gold', 'Glacier']),
      certificatesCount: z.number().int().min(0),
    }),
  ),
});
export type DonorLeaderboard = z.infer<typeof DonorLeaderboardSchema>;
