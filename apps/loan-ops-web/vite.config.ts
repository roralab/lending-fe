import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Everything this app shows comes from one service, reached through the dev proxy.
const apiTarget = process.env.API_URL ?? 'http://localhost:8103';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5103,
    strictPort: true,
    host: true,
    proxy: { '/api': { target: apiTarget, changeOrigin: true } },
  },
  preview: { port: 5103, strictPort: true },
  build: { outDir: 'dist', sourcemap: true },
});
