import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

// GitHub Pages serves the app from https://drjcuse.github.io/pte-superior-trainer/
const base = '/pte-superior-trainer/';

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'PTE Superior Trainer',
        short_name: 'PTE Trainer',
        description: 'Practice tool for the PTE Academic test format. Not affiliated with Pearson.',
        lang: 'en',
        start_url: base,
        scope: base,
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#12355b',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App shell only. MP3s and the Whisper model are runtime-cached on first use.
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        navigateFallback: `${base}index.html`,
        runtimeCaching: [
          {
            // Spelling dictionaries: fetched when a writing item first opens, then kept.
            urlPattern: /\.(?:dic|aff)$/,
            handler: 'CacheFirst',
            options: { cacheName: 'dictionaries' },
          },
          {
            // Listening-item audio: fetched the first time an item plays, then kept.
            urlPattern: /\/audio\/.+\.mp3$/,
            handler: 'CacheFirst',
            options: { cacheName: 'item-audio', expiration: { maxEntries: 2000 } },
          },
          {
            // Which items have an MP3. Kept for offline use, refreshed when online.
            urlPattern: /\/audio\/manifest\.json$/,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'item-audio-manifest' },
          },
          {
            // The speech recogniser's runtime (about 27 MB): fetched on first use, then kept.
            // The Whisper model itself is cached by transformers.js in its own cache.
            urlPattern: /\.wasm$/,
            handler: 'CacheFirst',
            options: { cacheName: 'speech-runtime' },
          },
        ],
      },
    }),
  ],
  test: {
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/scoring/**/*.ts'],
      exclude: ['src/scoring/**/*.test.ts', 'src/scoring/index.ts'],
      thresholds: { branches: 100, functions: 100, lines: 100, statements: 100 },
    },
  },
});
