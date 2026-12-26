import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { config } from './server/config.ts';

const shared = fileURLToPath(new URL('./shared', import.meta.url));

export default defineConfig({
  root: 'client',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@shared': shared } },
  build: { outDir: '../dist', emptyOutDir: true },
  server: {
    host: true,
    port: 5173,
    fs: { allow: ['..'] },
    // Keeps the address the browser used, so the server's same-website check still works.
    proxy: { '/api': { target: `http://127.0.0.1:${config.port}`, changeOrigin: false } },
  },
  test: {
    root: '.',
    include: ['tests/**/*.test.ts'],
    globalSetup: 'tests/global-setup.ts',
    env: { NODE_ENV: 'test' },
    // The test files share one test database, so they run one after another.
    fileParallelism: false,
  },
});
