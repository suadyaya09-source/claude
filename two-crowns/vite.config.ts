import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', target: 'es2020', chunkSizeWarningLimit: 900, sourcemap: false },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:8787',
      '/ws': { target: 'ws://127.0.0.1:8787', ws: true },
    },
  },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node', globals: true, testTimeout: 120000 },
} as any);
