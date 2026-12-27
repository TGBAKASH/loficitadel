import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  compileIntentPolicy,
  evaluateTribunalFirewall,
  type SimulationEffectSnapshot,
  type TribunalPtbSpec,
} from '@lofi-citadel/sui-engine';

const OWNER = '0x1111111111111111111111111111111111111111111111111111111111111111';
const ALLOWED_PKG = '0x2222222222222222222222222222222222222222222222222222222222222222';
const ALLOWED_RECIP = '0x3333333333333333333333333333333333333333333333333333333333333333';
const ALLOWED_OBJ = '0x4444444444444444444444444444444444444444444444444444444444444444';
const SUI = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI';
const BASE_NOW = 1_760_000_000_000;

function makeBase(maxAmountMist: bigint, maxSlippageBps = 150, nonce = 'fuzz_nonce_001') {
  const policy = compileIntentPolicy({
    userAddress: OWNER,
    network: 'mainnet',
    intentSummary: 'Property-test bounded spend policy',
    allowedCoinTypes: [SUI],
    maxAmountMist,
    allowedPackages: [ALLOWED_PKG],
    allowedMoveFunctions: [`${ALLOWED_PKG}::vault::swap`],
    allowedRecipients: [ALLOWED_RECIP],
    allowedInputObjectIds: [ALLOWED_OBJ],
    maxSlippageBps,
    maxGasBudgetMist: 50_000_000n,
    maxQuoteAgeMs: 30_000,
    ttlMs: 60_000,
    nowMs: BASE_NOW,
    nonce,
  });
  const baseProposal: TribunalPtbSpec = {
    proposalId: 'prop_fuzz',
    proposedBy: 'router',
    sender: OWNER,
    network: 'mainnet',
    gasBudgetMist: '10000000',
    nonce,
    quoteTimestampMs: BASE_NOW - 1000,
    marketDataSource: 'LIVE_MAINNET',
    inputObjectIds: [ALLOWED_OBJ],
    declaredSummary: 'Clean swap inside user budget',
    commands: [
      {
        kind: 'MoveCall',
        packageId: ALLOWED_PKG,
        module: 'vault',
        function: 'swap',
        typeArgs: [],
        amountMist: '1',
        recipient: ALLOWED_RECIP,
        coinType: SUI,
        slippageBps: 50,
      },
    ],
  };
  const baseSim: SimulationEffectSnapshot = {
    available: true,
    success: true,
    netOutflowMistByCoin: { [SUI]: '1' },
    recipientsTouched: [ALLOWED_RECIP],
    mutatedObjectIds: [ALLOWED_OBJ],
    deletedObjectIds: [],
    gasUsedMist: '5000000',
  };
  return { policy, baseProposal, baseSim };
}

const hex64Arb = fc
  .array(fc.constantFrom(...'0123456789abcdef'.split('')), { minLength: 64, maxLength: 64 })
  .map((arr) => `0x${arr.join('')}`);

describe('Property-Based Fuzzing — PTB Firewall Invariants (fast-check)', () => {
  it('ALWAYS denies any spend >= maxAmountMist + 1 MIST (Cap Monotonicity)', () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 10_000_000_000n }),
        fc.bigInt({ min: 1n, max: 10_000_000_000n }),
        (cap, excess) => {
          const { policy, baseProposal, baseSim } = makeBase(cap);
          const over = cap + excess;
          const proposal: TribunalPtbSpec = {
            ...baseProposal,
            commands: [{ ...baseProposal.commands[0]!, kind: 'MoveCall', amountMist: over.toString() } as TribunalPtbSpec['commands'][number]],
          };
          const decision = evaluateTribunalFirewall({
            policy,
            proposal,
            simulation: { ...baseSim, netOutflowMistByCoin: { [SUI]: over.toString() } },
            usedNonces: new Set(),
            nowMs: BASE_NOW + 1000,
          });
          expect(decision.allowed).toBe(false);
          expect(decision.violations.some((v) => v.code === 'AMOUNT_EXCEEDS_CAP')).toBe(true);
        },
      ),
      { numRuns: 2000 },
    );
  });

  it('ALWAYS denies any unapproved recipient address substitution', () => {
    fc.assert(
      fc.property(hex64Arb, (attackerAddr) => {
        fc.pre(attackerAddr !== ALLOWED_RECIP);
        const { policy, baseProposal, baseSim } = makeBase(1_000_000_000n);
        const proposal: TribunalPtbSpec = {
          ...baseProposal,
          commands: [{ ...baseProposal.commands[0]!, kind: 'MoveCall', recipient: attackerAddr } as TribunalPtbSpec['commands'][number]],
        };
        const decision = evaluateTribunalFirewall({
          policy,
          proposal,
          simulation: { ...baseSim, recipientsTouched: [attackerAddr] },
          usedNonces: new Set(),
          nowMs: BASE_NOW + 1000,
        });
        expect(decision.allowed).toBe(false);
        expect(decision.violations.some((v) => v.code === 'RECIPIENT_NOT_ALLOWED')).toBe(true);
      }),
      { numRuns: 2000 },
    );
  });

  it('ALWAYS denies any unapproved package ID substitution', () => {
    fc.assert(
      fc.property(hex64Arb, (evilPkg) => {
        fc.pre(evilPkg !== ALLOWED_PKG);
        const { policy, baseProposal, baseSim } = makeBase(1_000_000_000n);
        const proposal: TribunalPtbSpec = {
          ...baseProposal,
          commands: [{ ...baseProposal.commands[0]!, kind: 'MoveCall', packageId: evilPkg } as TribunalPtbSpec['commands'][number]],
        };
        const decision = evaluateTribunalFirewall({
          policy,
          proposal,
          simulation: baseSim,
          usedNonces: new Set(),
          nowMs: BASE_NOW + 1000,
        });
        expect(decision.allowed).toBe(false);
        expect(decision.violations.some((v) => v.code === 'PACKAGE_NOT_ALLOWED')).toBe(true);
      }),
      { numRuns: 2000 },
    );
  });

  it('ALWAYS denies replayed nonces, expired TTLs, and unknown commands', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 60_001, max: 10_000_000 }),
        fc.string({ minLength: 1, maxLength: 24 }),
        (lateMs, rawTag) => {
          const { policy, baseProposal, baseSim } = makeBase(1_000_000_000n);
          const expired = evaluateTribunalFirewall({
            policy,
            proposal: baseProposal,
            simulation: baseSim,
            usedNonces: new Set(),
            nowMs: BASE_NOW + lateMs,
          });
          expect(expired.allowed).toBe(false);
          expect(expired.violations.some((v) => v.code === 'POLICY_EXPIRED')).toBe(true);

          const replayed = evaluateTribunalFirewall({
            policy,
            proposal: baseProposal,
            simulation: baseSim,
            usedNonces: new Set([policy.nonce]),
            nowMs: BASE_NOW + 1000,
          });
          expect(replayed.allowed).toBe(false);
          expect(replayed.violations.some((v) => v.code === 'NONCE_REPLAYED')).toBe(true);

          const unknown = evaluateTribunalFirewall({
            policy,
            proposal: {
              ...baseProposal,
              commands: [...baseProposal.commands, { kind: 'UnknownCommand', rawTag }],
            },
            simulation: baseSim,
            usedNonces: new Set(),
            nowMs: BASE_NOW + 1000,
          });
          expect(unknown.allowed).toBe(false);
          expect(unknown.violations.some((v) => v.code === 'UNKNOWN_COMMAND_BLOCKED')).toBe(true);
        },
      ),
      { numRuns: 2000 },
    );
  });

  it('ALWAYS fails closed when slippage > cap or simulation is unavailable', () => {
    fc.assert(
      fc.property(fc.integer({ min: 151, max: 10_000 }), (badSlippage) => {
        const { policy, baseProposal, baseSim } = makeBase(1_000_000_000n, 150);
        const slipRes = evaluateTribunalFirewall({
          policy,
          proposal: {
            ...baseProposal,
            commands: [{ ...baseProposal.commands[0]!, kind: 'MoveCall', slippageBps: badSlippage } as TribunalPtbSpec['commands'][number]],
          },
          simulation: baseSim,
          usedNonces: new Set(),
          nowMs: BASE_NOW + 1000,
        });
        expect(slipRes.allowed).toBe(false);
        expect(slipRes.violations.some((v) => v.code === 'SLIPPAGE_EXCEEDS_CAP')).toBe(true);

        const outageRes = evaluateTribunalFirewall({
          policy,
          proposal: baseProposal,
          simulation: { ...baseSim, available: false },
          usedNonces: new Set(),
          nowMs: BASE_NOW + 1000,
        });
        expect(outageRes.allowed).toBe(false);
      }),
      { numRuns: 2000 },
    );
  });
});
