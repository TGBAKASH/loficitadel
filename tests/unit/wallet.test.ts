import { describe, expect, it } from 'vitest';
import {
  detectAddressPoisoning,
  signAndExecuteSuiTransaction,
  verifyClearSigningPayload,
  type DiscoveredSuiWallet,
} from '../../apps/web/src/lib/walletStandard.js';
import { buildMoveCallTx, buildSuiDonationTx } from '../../apps/web/src/lib/suiTxBuilder.js';

describe('Wallet Standard Clear-Signing & Anti-Clipper Guards', () => {
  it('blocks blind signing and chain mismatch before touching wallet extension', async () => {
    const mockWallet = {
      name: 'MockWallet',
      icon: '',
      wallet: {
        chains: ['sui:testnet'],
        accounts: [
          {
            address: '0x1',
            publicKey: new Uint8Array([1, 2, 3]),
            chains: ['sui:testnet'],
            features: [],
          },
        ],
        features: {
          'sui:signAndExecuteTransaction': {
            signAndExecuteTransaction: async () => ({ digest: 'should_never_execute' }),
          },
        },
      },
    } as unknown as DiscoveredSuiWallet;

    const blind = await signAndExecuteSuiTransaction({
      entry: mockWallet,
      expectedChain: 'sui:testnet',
      targetChain: 'sui:testnet',
      txBytesB64: 'AAAAAAAAAAAAAAAAAAAA',
      dryRunVerified: false,
      accountAddress: '0x1',
    });
    expect(blind.ok).toBe(false);
    expect(blind.errors[0]).toContain('Blind signing blocked');

    const mismatch = verifyClearSigningPayload({
      expectedChain: 'sui:testnet',
      targetChain: 'sui:mainnet',
      txBytesB64: 'AAAAAAAAAAAAAAAAAAAA',
      dryRunVerified: true,
    });
    expect(mismatch.ok).toBe(false);

    const rawOnly = await signAndExecuteSuiTransaction({
      entry: mockWallet,
      expectedChain: 'sui:testnet',
      targetChain: 'sui:testnet',
      txBytesB64: 'AAAAAAAAAAAAAAAAAAAA',
      dryRunVerified: true,
      accountAddress: '0x1',
    });
    expect(rawOnly.ok).toBe(false);
    expect(rawOnly.errors[0]).toContain('Transaction object');

    const allowed = await signAndExecuteSuiTransaction({
      entry: mockWallet,
      expectedChain: 'sui:testnet',
      targetChain: 'sui:testnet',
      txBytesB64: 'AAAAAAAAAAAAAAAAAAAA',
      dryRunVerified: true,
      accountAddress: '0x1',
      transactionObject: { toJSON: async () => '{"version":2}' },
    });
    expect(allowed.ok).toBe(true);
    expect(allowed.digest).toBe('should_never_execute');
  });

  it('flags vanity prefix+suffix address poisoning swaps', () => {
    const real = '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503';
    const spoof = '0xf22d000000000000000000000000000000000000000000000000000000007503';
    expect(detectAddressPoisoning(real, spoof).suspicious).toBe(true);
    expect(detectAddressPoisoning(real, real).suspicious).toBe(false);
  });

  it('builds real @mysten/sui Transactions and blocks poisoned recipients & bad Move targets', () => {
    const good = '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503';
    const spoof = '0xf22d000000000000000000000000000000000000000000000000000000007503';
    const blocked = buildSuiDonationTx({ recipient: spoof, expectedRecipient: good, amountMist: 1_000_000n });
    expect(blocked.ok).toBe(false);
    const okTx = buildSuiDonationTx({ recipient: good, expectedRecipient: good, amountMist: 1_000_000n });
    expect(okTx.ok).toBe(true);
    if (okTx.ok) {
      expect(typeof okTx.tx.toJSON).toBe('function');
    }
    expect(buildMoveCallTx({ packageId: good, module: 'bad-mod!', fn: 'ping' }).ok).toBe(false);
    expect(buildMoveCallTx({ packageId: good, module: 'yeti_pass', fn: 'mint_pass', pureArgs: ['blob_1'] }).ok).toBe(true);
  });
});
