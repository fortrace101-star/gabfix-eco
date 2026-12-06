import { fileURLToPath, URL } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      // The rate card and catalogue read the single source used by the mobile app.
      '@mobile': fileURLToPath(new URL('../client-app/src', import.meta.url)),
      // Shared client-app modules import icons from the native package, whose entry
      // ships React Native's Flow source (`typeof` annotations) that a web bundle
      // cannot parse. The web build uses the identical icon set from lucide-react.
      'lucide-react-native': 'lucide-react',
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
});
