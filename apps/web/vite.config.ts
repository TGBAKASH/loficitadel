import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    exclude: ['@mysten/walrus-wasm'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@lofi-citadel/shared-types': path.resolve(__dirname, '../../packages/shared-types/src/index.ts'),
      '@lofi-citadel/math-physics': path.resolve(__dirname, '../../packages/math-physics/src/index.ts'),
      '@lofi-citadel/pqc-core': path.resolve(__dirname, '../../packages/pqc-core/src/index.ts'),
      '@lofi-citadel/walrus-sdk': path.resolve(__dirname, '../../packages/walrus-sdk/src/index.ts'),
      '@lofi-citadel/policy': path.resolve(__dirname, '../../packages/policy/src/index.ts'),
      '@lofi-citadel/ptb-checker': path.resolve(__dirname, '../../packages/ptb-checker/src/index.ts'),
      '@lofi-citadel/sui-engine/move-analyzer': path.resolve(__dirname, '../../packages/sui-engine/src/forensics/moveBytecodePure.ts'),
      '@lofi-citadel/sui-engine': path.resolve(__dirname, '../../packages/sui-engine/src/index.ts'),
    },
  },
  server: {
    port: 5173,
    host: '127.0.0.1',
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8010',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://127.0.0.1:8010',
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          r3f: ['@react-three/fiber', '@react-three/drei'],
          react: ['react', 'react-dom', 'zustand'],
          suiSdk: ['@mysten/sui/transactions', '@mysten/sui/graphql', '@mysten/sui/grpc', '@mysten/sui/utils', '@mysten/deepbook-v3'],
          pqc: ['@noble/post-quantum/ml-dsa.js', '@noble/post-quantum/ml-kem.js', '@noble/post-quantum/slh-dsa.js', '@noble/curves/ed25519.js'],
          icons: ['lucide-react'],
        },
      },
    },
  },
});
