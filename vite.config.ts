import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  define: { __BUILD__: JSON.stringify((process.env.WORKERS_CI_COMMIT_SHA || 'lokaal').slice(0, 7)) },
  plugins: [
    preact(),
    VitePWA({
      registerType: 'autoUpdate',
      workbox: { navigateFallbackDenylist: [/^\/api/] },
      manifest: {
        name: 'RoutePlanner', short_name: 'Routes', display: 'standalone',
        background_color: '#0a0a0c', theme_color: '#0a0a0c', start_url: '/', id: '/', lang: 'nl', orientation: 'portrait',
        description: 'Maakt loop-, wandel- en fietsroutes op maat.',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: '/icons/icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
    }),
  ],
  server: { proxy: { '/api': 'http://localhost:8787' } },
  test: { include: ['tests/**/*.test.ts'] },
});
