import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@lofi-citadel/shared-types': path.resolve(__dirname, 'packages/shared-types/src/index.ts'),
      '@lofi-citadel/math-physics': path.resolve(__dirname, 'packages/math-physics/src/index.ts'),
      '@lofi-citadel/pqc-core': path.resolve(__dirname, 'packages/pqc-core/src/index.ts'),
      '@lofi-citadel/walrus-sdk': path.resolve(__dirname, 'packages/walrus-sdk/src/index.ts'),
      '@lofi-citadel/sui-engine': path.resolve(__dirname, 'packages/sui-engine/src/index.ts'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts', 'tests/mainnet/**/*.test.ts'],
    testTimeout: 15000,
    reporters: ['verbose'],
  },
});
