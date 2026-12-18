import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// VITE_EMBED=1 builds a self-contained copy for hosts that allow no service worker or
// third-party requests (e.g. a shared preview link): relative paths, no PWA, no tiles.
const embed = process.env.VITE_EMBED === '1';

export default defineConfig({
  base: embed ? './' : '/',
  // the Android build number (CI's run number), shown under Settings > About
  define: { __MAMI_BUILD__: JSON.stringify(process.env.MAMI_VERSION_CODE ?? '') },
  plugins: [
    react(),
    !embed && VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['logo.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Mami — Snow happy together',
        short_name: 'Mami',
        description: 'Ski tracker, live group map and meetups for Zettersfeld Lienz.',
        theme_color: '#0A1631',
        background_color: '#0A1631',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,json}'],
        // terrain tiles are cached as they're viewed instead of all up front
        // the fonts' other alphabets are only fetched if ever needed; precache Latin only
        globIgnores: ['tiles/**', 'assets/*-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese}-*.woff2'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        // the Android app and the keep-awake videos are files, never the page
        navigateFallbackDenylist: [/\.apk$/, /\.(mp4|webm)$/],
        runtimeCaching: [
          {
            urlPattern: ({ url }: { url: URL }) => url.pathname.startsWith('/tiles/'),
            handler: 'CacheFirst',
            options: { cacheName: 'zettersfeld-tiles', expiration: { maxEntries: 600 } }
          },
          {
            // Cache map tiles so the map keeps working with patchy mountain reception.
            urlPattern: /^https:\/\/([abc]\.)?(tile\.opentopomap\.org|tiles\.opensnowmap\.org|server\.arcgisonline\.com|basemaps\.cartocdn\.com)\/.*/,
            handler: 'CacheFirst',
            options: { cacheName: 'tiles', expiration: { maxEntries: 3000, maxAgeSeconds: 60 * 60 * 24 * 30 } }
          }
        ]
      }
    })
  ],
  build: { chunkSizeWarningLimit: 900, rollupOptions: embed ? { output: { inlineDynamicImports: true } } : {} },
  test: { environment: 'node' }
} as any);
