import { z } from 'zod';
import { BlobIdSchema, SuiObjectIdSchema } from './walrus.js';

export const MysticYetiTierSchema = z.enum([
  'Tier 1',
  'Tier 2',
  'Tier 3',
  'Tier 4',
  'Mystic Yeti',
]);
export type MysticYetiTierEnum = z.infer<typeof MysticYetiTierSchema>;

export const YetiTraitCategorySchema = z.enum([
  'Accessories',
  'Background',
  'Background Accessory',
  'Eyes',
  'Face Pads',
  'Fur',
  'Head Gear',
  'Mouth',
  'Mystic Yeti',
  'Rarity Tier',
]);
export type YetiTraitCategory = z.infer<typeof YetiTraitCategorySchema>;

export const YetiTraitSchema = z.object({
  category: YetiTraitCategorySchema,
  value: z.string().min(1),
  rarityPercent: z.number().min(0.01).max(100),
});
export type YetiTrait = z.infer<typeof YetiTraitSchema>;

export const MysticYetiItemSchema = z.object({
  objectId: SuiObjectIdSchema,
  edition: z.number().int().min(1).max(5555),
  name: z.string().min(1),
  tier: MysticYetiTierSchema,
  ownerAddress: SuiObjectIdSchema,
  inKiosk: z.boolean(),
  kioskId: SuiObjectIdSchema.optional(),
  listedPriceSui: z.number().min(0).optional(),
  imageUrl: z.string(),
  walrusBlobId: BlobIdSchema.optional(),
  rarityScore: z.number().min(0),
  rarityRank: z.number().int().min(1).max(5555),
  traits: z.array(YetiTraitSchema),
  xpMultiplier: z.number().positive(),
  archetypeId: z.string().optional(),
});
export type MysticYetiItem = z.infer<typeof MysticYetiItemSchema>;

export const KioskListingSchema = z.object({
  kioskId: SuiObjectIdSchema,
  ownerAddress: SuiObjectIdSchema,
  itemId: SuiObjectIdSchema,
  edition: z.number().int().min(1).max(5555),
  priceMist: z.string().regex(/^\d+$/),
  priceSui: z.number().min(0),
  tier: MysticYetiTierSchema,
  verifiedTransferPolicy: z.boolean(),
});
export type KioskListing = z.infer<typeof KioskListingSchema>;

export const YetiPassStateSchema = z.object({
  passObjectId: SuiObjectIdSchema,
  ownerAddress: SuiObjectIdSchema,
  suins: z.string().optional(),
  season: z.number().int().min(1),
  rankTier: z.enum(['Initiated', 'Scout', 'Guardian', 'Legend', 'Mythic']),
  totalXp: z.number().int().min(0),
  seasonXp: z.number().int().min(0),
  dailyXpUsed: z.number().int().min(0),
  dailyXpCap: z.number().int().positive(),
  lofiBalance: z.number().min(0),
  mysticYetisHeld: z.number().int().min(0),
  auditsPinned: z.number().int().min(0),
  waterDonatedSui: z.number().min(0),
  trialsWon: z.number().int().min(0),
  streakDays: z.number().int().min(0),
  referrerAddress: SuiObjectIdSchema.optional(),
  metadataBlobId: BlobIdSchema.optional(),
});
export type YetiPassState = z.infer<typeof YetiPassStateSchema>;

export const QuestDefinitionSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().min(1),
  category: z.enum(['walrus', 'shield', 'deepbook', 'wellspring', 'trials', 'flurry', 'social']),
  xpReward: z.number().int().positive(),
  progress: z.number().int().min(0),
  target: z.number().int().positive(),
  completed: z.boolean(),
  claimed: z.boolean(),
  districtId: z.string(),
});
export type QuestDefinition = z.infer<typeof QuestDefinitionSchema>;

export const LeaderboardEntrySchema = z.object({
  rank: z.number().int().min(1),
  address: SuiObjectIdSchema,
  suins: z.string().optional(),
  tier: z.enum(['Initiated', 'Scout', 'Guardian', 'Legend', 'Mythic']),
  totalXp: z.number().int().min(0),
  mysticCount: z.number().int().min(0),
  waterLitersFunded: z.number().min(0),
  trialsWon: z.number().int().min(0),
});
export type LeaderboardEntry = z.infer<typeof LeaderboardEntrySchema>;
