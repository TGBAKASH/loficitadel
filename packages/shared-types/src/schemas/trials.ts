import { z } from 'zod';
import { BlobIdSchema, SuiObjectIdSchema } from './walrus.js';

export const YetiStanceEnum = z.enum(['Cryo', 'Gale', 'Tectonic', 'Aurora']);
export type YetiStance = z.infer<typeof YetiStanceEnum>;

export const TrialDifficultyEnum = z.enum(['initiate', 'tactician', 'grandmaster']);
export type TrialDifficulty = z.infer<typeof TrialDifficultyEnum>;

export const BattleCommitSchema = z.object({
  trialId: z.string().min(1),
  playerAddress: SuiObjectIdSchema,
  commitmentHex: z.string().regex(/^[0-9a-f]{64}$/i),
  round: z.number().int().min(1).max(7),
  stakeMist: z.string().regex(/^\d+$/),
  deadlineMs: z.number().int().min(0),
});
export type BattleCommit = z.infer<typeof BattleCommitSchema>;

export const TurnActionSchema = z.object({
  round: z.number().int().min(1).max(7),
  playerStance: YetiStanceEnum,
  opponentStance: YetiStanceEnum,
  playerDamage: z.number().int().min(0),
  opponentDamage: z.number().int().min(0),
  playerHpAfter: z.number().int().min(0).max(100),
  opponentHpAfter: z.number().int().min(0).max(100),
  outcome: z.enum(['win', 'lose', 'clash']),
  critical: z.boolean(),
  comboChain: z.number().int().min(0),
  coachNote: z.string(),
});
export type TurnAction = z.infer<typeof TurnActionSchema>;

export const ReplayFrameSchema = z.object({
  replayId: z.string().min(1),
  walrusBlobId: BlobIdSchema.optional(),
  mode: z.enum(['ai_sparring', 'pvp_commit_reveal']),
  difficulty: TrialDifficultyEnum.optional(),
  playerAddress: SuiObjectIdSchema,
  opponentLabel: z.string(),
  seedHex: z.string(),
  winner: z.enum(['player', 'opponent', 'draw']),
  stakeSui: z.number().min(0),
  turns: z.array(TurnActionSchema),
  createdAtIso: z.string(),
});
export type ReplayFrame = z.infer<typeof ReplayFrameSchema>;

export const CoachCommentarySchema = z.object({
  round: z.number().int().min(1),
  recommendedStance: YetiStanceEnum,
  confidence: z.number().min(0).max(1),
  simpleTip: z.string(),
  quantRationale: z.string(),
  opponentDistribution: z.record(YetiStanceEnum, z.number().min(0).max(1)),
});
export type CoachCommentary = z.infer<typeof CoachCommentarySchema>;
