import { z } from 'zod';
import { SuiObjectIdSchema } from './walrus.js';

export const OrderbookLevelSchema = z.object({
  price: z.number().positive(),
  quantity: z.number().min(0),
  cumulativeQty: z.number().min(0),
  notionalQuote: z.number().min(0),
  isWhaleWall: z.boolean(),
});
export type OrderbookLevel = z.infer<typeof OrderbookLevelSchema>;

export const L2BookSnapshotSchema = z.object({
  poolKey: z.string().min(1),
  baseSymbol: z.string().min(1),
  quoteSymbol: z.string().min(1),
  timestampMs: z.number().int().min(0),
  midPrice: z.number().positive(),
  bestBid: z.number().positive(),
  bestAsk: z.number().positive(),
  spreadBps: z.number().min(0),
  bidDepthNotional: z.number().min(0),
  askDepthNotional: z.number().min(0),
  bids: z.array(OrderbookLevelSchema),
  asks: z.array(OrderbookLevelSchema),
  source: z.enum(['deepbook_v3_live', 'deepbook_v3_snapshot']),
});
export type L2BookSnapshot = z.infer<typeof L2BookSnapshotSchema>;

export const DepthTerrainSliceSchema = z.object({
  timestampMs: z.number().int().min(0),
  midPrice: z.number().positive(),
  spreadBps: z.number().min(0),
  bidHeights: z.array(z.number().min(0)),
  askHeights: z.array(z.number().min(0)),
});
export type DepthTerrainSlice = z.infer<typeof DepthTerrainSliceSchema>;

export const TimeScrubFrameSchema = z.object({
  frameIndex: z.number().int().min(0),
  totalFrames: z.number().int().min(1),
  timestampMs: z.number().int().min(0),
  snapshot: L2BookSnapshotSchema,
});
export type TimeScrubFrame = z.infer<typeof TimeScrubFrameSchema>;

export const RouteVenueSchema = z.enum([
  'DeepBook v3',
  'Cetus',
  'Turbos',
  'Aftermath',
  'Bluefin',
  'FlowX',
  'Momentum',
  'Meta-Split (Cetus v3)',
  'Aftermath SOR',
]);
export type RouteVenue = z.infer<typeof RouteVenueSchema>;

export const RouteQuoteSchema = z.object({
  venue: RouteVenueSchema,
  poolKey: z.string(),
  inputSymbol: z.string(),
  outputSymbol: z.string(),
  inputAmount: z.number().positive(),
  expectedOutput: z.number().min(0),
  priceImpactBps: z.number().min(0),
  feeBps: z.number().min(0),
  gasEstimateMist: z.number().int().min(0),
  effectiveRate: z.number().min(0),
  isBest: z.boolean(),
});
export type RouteQuote = z.infer<typeof RouteQuoteSchema>;

export const DustCoinSchema = z.object({
  coinObjectId: SuiObjectIdSchema,
  coinType: z.string().min(3),
  symbol: z.string().min(1),
  decimals: z.number().int().min(0).max(18),
  rawBalance: z.string().regex(/^\d+$/),
  formattedBalance: z.number().min(0),
  estimatedUsdValue: z.number().min(0),
  estimatedLofiOut: z.number().min(0),
  isSuspicious: z.boolean(),
  selected: z.boolean(),
});
export type DustCoin = z.infer<typeof DustCoinSchema>;

export const SwapIntentSchema = z.object({
  id: z.string().min(1),
  ownerAddress: SuiObjectIdSchema,
  kind: z.enum(['limit_buy', 'limit_sell', 'dca']),
  poolKey: z.string(),
  triggerPrice: z.number().positive(),
  amountIn: z.number().positive(),
  maxSlippageBps: z.number().int().min(1).max(1000),
  waterSplitBps: z.number().int().min(0).max(500),
  expiryMs: z.number().int().min(0),
  intervalHours: z.number().positive().optional(),
  status: z.enum(['draft', 'simulated', 'active', 'filled', 'cancelled', 'expired']),
});
export type SwapIntent = z.infer<typeof SwapIntentSchema>;

export const BalanceChangeEntrySchema = z.object({
  coinType: z.string(),
  symbol: z.string(),
  deltaFormatted: z.string(),
  deltaRaw: z.string(),
  isInflow: z.boolean(),
  usdEstimate: z.number().optional(),
});
export type BalanceChangeEntry = z.infer<typeof BalanceChangeEntrySchema>;

export const PtbSimulationReceiptSchema = z.object({
  simulationId: z.string().min(1),
  success: z.boolean(),
  errorSummary: z.string().optional(),
  gasComputationMist: z.string(),
  gasStorageMist: z.string(),
  gasRebateMist: z.string(),
  totalGasSui: z.string(),
  balanceChanges: z.array(BalanceChangeEntrySchema),
  createdObjects: z.number().int().min(0),
  mutatedObjects: z.number().int().min(0),
  deletedObjects: z.number().int().min(0),
  waterDonationSui: z.number().min(0),
  estimatedLitersFunded: z.number().min(0),
  riskWarnings: z.array(z.string()),
  rawDigestPreview: z.string(),
});
export type PtbSimulationReceipt = z.infer<typeof PtbSimulationReceiptSchema>;
