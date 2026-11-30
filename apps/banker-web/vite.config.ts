import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  // `pnpm dev` runs in mode `dev`, `pnpm prod` in mode `prod`. The backend address is shared by
  // every app, so API_URL lives once at the repository root, in .env.dev / .env.prod.
  // Vite does not put env files into process.env for this config, so read them here.
  // A shell variable still wins: API_URL=... pnpm dev
  const rootEnv = loadEnv(mode, fileURLToPath(new URL('../..', import.meta.url)), '');
  const appEnv = loadEnv(mode, process.cwd(), '');
  const apiTarget =
    process.env.API_URL ?? rootEnv.API_URL ?? appEnv.API_URL ?? 'http://localhost:8102';

  return {
    plugins: [react()],
    server: {
      port: 5102,
      strictPort: true,
      host: true,
      proxy: { '/api': { target: apiTarget, changeOrigin: true } },
    },
    // `pnpm prod` serves the production build here, with /api forwarded the same way.
    preview: {
      port: 5102,
      strictPort: true,
      proxy: { '/api': { target: apiTarget, changeOrigin: true } },
    },
    build: { outDir: 'dist', sourcemap: true },
  };
});
