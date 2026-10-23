import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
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
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        runtimeCaching: [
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
  build: { chunkSizeWarningLimit: 700 },
  test: { environment: 'node' }
} as any);
