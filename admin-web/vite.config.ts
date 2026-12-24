import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';

import guestHandler from './api/guest';

// Resolve the web icon package to an absolute entry: the shared client-app files
// live outside this project, so a bare replacement would be looked up next to
// them (and fail).
const lucideDir = path.dirname(createRequire(import.meta.url).resolve('lucide-react/package.json'));

// Serve /api/guest/* on the dev and preview servers the same way Vercel serves
// it in production. Without this, a local console (including one that points at
// the hosted Supabase project) builds guest links on its own origin, and the
// SPA fallback answers them with the dashboard.
const guestProxyPlugin = (env: Record<string, string>): Plugin => {
  const mount = (middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void }) => {
    middlewares.use((req, res, next) => {
      const url: string = req.url ?? '';
      if (!/^\/api\/guest(?:\/|\?|$)/.test(url)) {
        next();
        return;
      }
      if (!process.env.VITE_SUPABASE_URL && !process.env.SUPABASE_URL) {
        process.env.VITE_SUPABASE_URL = env.VITE_SUPABASE_URL ?? '';
      }
      void guestHandler(req, res).catch(next);
    });
  };
  return {
    name: 'gabfix-guest-proxy',
    configureServer(server) {
      mount(server.middlewares);
    },
    configurePreviewServer(server) {
      mount(server.middlewares);
    },
  };
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
  base: './',
  plugins: [react(), guestProxyPlugin(env)],
  resolve: {
    alias: {
      // The rate card and catalogue read the single source used by the mobile app.
      '@mobile': fileURLToPath(new URL('../client-app/src', import.meta.url)),
      // Shared client-app modules import icons from the native package, whose entry
      // ships React Native's Flow source (`typeof` annotations) that a web bundle
      // cannot parse. The web build uses the identical icon set from lucide-react.
      'lucide-react-native': path.join(lucideDir, 'dist/esm/lucide-react.mjs'),
    },
  },
  optimizeDeps: {
    // Pre-bundle the icon set with the web entry point above, never the native one.
    include: ['lucide-react'],
  },
  esbuild: {
    // esbuild reads the nearest tsconfig.json for every file it transforms, so the
    // shared client-app sources pull in client-app/tsconfig.json. That file extends
    // "expo/tsconfig.base", which only resolves where the mobile app's dependencies
    // are installed (locally) and not in this build (Expo is not a dependency here).
    // Passing the settings explicitly makes esbuild skip that lookup.
    tsconfigRaw: JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        useDefineForClassFields: true,
        jsx: 'automatic',
        isolatedModules: true,
      },
    }),
  },
  server: {
    fs: {
      // Allow the sibling client-app config files the alias points at.
      allow: ['..'],
    },
  },
  };
});
