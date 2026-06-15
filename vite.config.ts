import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

/**
 * Content-Security-Policy estricta: la garantía central de "nada sale del
 * dispositivo". `connect-src 'none'` prohíbe fetch/XHR/WebSocket/beacon, tanto en
 * el hilo principal como en los Web Workers (que reciben esta CSP vía headers en
 * producción). El build es JS puro, por eso NO necesita `wasm-unsafe-eval`
 * (solo se añadiría tras el toggle del usuario para la vía opcional parquet-wasm).
 *
 * Mantener sincronizado con `vercel.json`.
 */
export const STRICT_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'none'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ')

/**
 * Inyecta la CSP como <meta> SOLO en build. En dev se omite para no romper el
 * HMR de Vite (que usa WebSocket / connect-src).
 */
function strictCspMeta(): Plugin {
  // `frame-ancestors` (y report-uri/sandbox) se IGNORAN vía <meta>; solo valen
  // como header HTTP. Se quedan en vercel.json; aquí se omiten para no ensuciar
  // la consola con avisos.
  const metaCsp = STRICT_CSP.split('; ')
    .filter((d) => !d.startsWith('frame-ancestors'))
    .join('; ')
  return {
    name: 'parquet-studio:strict-csp-meta',
    apply: 'build',
    transformIndexHtml(html) {
      const tag = `    <meta http-equiv="Content-Security-Policy" content="${metaCsp}" />\n`
      return html.replace('</head>', `${tag}  </head>`)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      // Registro como script externo (no inline) para cumplir script-src 'self'.
      injectRegister: 'script-defer',
      manifest: {
        name: 'Parquet Studio',
        short_name: 'Parquet Studio',
        description: 'Convierte Excel y CSV a Apache Parquet, 100% en tu navegador.',
        lang: 'es',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#09090b',
        theme_color: '#4f46e5',
        icons: [{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      workbox: {
        // Precachea el shell + main + worker. NO el chunk de SheetJS (se cachea
        // bajo demanda vía runtimeCaching → preserva el lazy-load).
        globPatterns: ['**/*.{js,css,html,svg}'],
        globIgnores: ['**/xlsx-*'],
        navigateFallback: '/index.html',
        runtimeCaching: [
          {
            urlPattern: /\/assets\/xlsx-.*\.js$/,
            handler: 'CacheFirst',
            options: { cacheName: 'xlsx-lazy', expiration: { maxEntries: 3 } },
          },
        ],
      },
      // El SW solo se activa en producción (no molesta al HMR en dev).
      devOptions: { enabled: false },
    }),
    strictCspMeta(),
  ],
  worker: {
    // Workers como módulos ES (necesario para imports + Comlink).
    format: 'es',
  },
  build: {
    target: 'es2022',
  },
})
