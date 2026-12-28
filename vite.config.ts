import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: process.env.GITHUB_PAGES === 'true' ? '/metronome/' : '/',
  clearScreen: false,
  // Shown in the menu, so it is clear which version a device is running.
  define: { __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
  server: { host: '0.0.0.0', port: 5173, strictPort: true },
  build: { target: 'es2022' },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png', 'pwa-192x192.png'],
      // The 192/512 icons are knob-only on transparent: Chrome centres one of these on the
      // background_color for the installed-PWA splash, and a full-bleed tile shows as a box.
      manifest: {
        name: 'Chronobeat: Metronome',
        short_name: 'Chronobeat',
        description: 'A precise metronome with custom sounds and synced visualisers.',
        theme_color: '#141416',
        background_color: '#141416',
        display: 'standalone',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'splash-icon-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'splash-icon-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // autoUpdate only sets these two itself when injectRegister is left on automatic. Without
        // them a new version waits until every window is closed, and onNeedReload never fires.
        skipWaiting: true,
        clientsClaim: true,
        globPatterns: ['**/*.{js,css,html,svg,png,webp,ico,woff2}'],
        // Built-in sounds are not precached (about 1.9 MB). Each one is fetched on first use and
        // kept here, so it works offline afterwards without a large first-visit download.
        runtimeCaching: [
          {
            // The boot-screen easter-egg loop (about 270 KB): fetched the first time it is played.
            urlPattern: /\/boot-loop\.mp3$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'boot-loop',
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /\/sounds\/[^/]+\.wav$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'builtin-sounds',
              expiration: { maxEntries: 80 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
        // Remove caches from previous SW versions so stale assets never get served.
        cleanupOutdatedCaches: true,
        // Ensure navigating to any route serves the shell (required for offline PWA).
        navigateFallback: 'index.html',
        // Don't cache the SW itself or the version manifest through the SW cache.
        navigateFallbackDenylist: [/^\/sw\.js$/, /^\/workbox-/, /^\/manifest\.webmanifest$/],
      },
    }),
  ],
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
