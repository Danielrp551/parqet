import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

/**
 * Content-Security-Policy estricta del DOCUMENTO. La garantía central de "nada
 * sale del dispositivo" es `connect-src 'none'` (prohíbe fetch/XHR/WebSocket).
 *
 * El documento NO ejecuta WebAssembly, así que su CSP NO lleva `wasm-unsafe-eval`.
 * El único WASM (ZSTD, opcional) corre en el WEB WORKER; a ese contexto se le
 * añade `wasm-unsafe-eval` solo vía el header HTTP de `vercel.json` (no aquí).
 * La intersección meta(documento) ∩ header deja al documento sin wasm-eval y al
 * worker con él. `connect-src 'none'` permanece inmutable en ambos.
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
        name: 'Parqet — Excel/CSV a Parquet',
        short_name: 'Parqet',
        description: 'Convierte Excel y CSV a Apache Parquet, 100% en tu navegador.',
        lang: 'es',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#17120f',
        theme_color: '#b5532a',
        icons: [{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      workbox: {
        // Precachea el shell + main + worker. NO el chunk de SheetJS ni el .wasm
        // de ZSTD (se cachean bajo demanda vía runtimeCaching → preserva el
        // lazy-load: quien solo usa CSV/Snappy/GZIP no descarga esos bytes).
        globPatterns: ['**/*.{js,css,html,svg,woff2}'],
        globIgnores: ['**/xlsx-*', '**/*.wasm'],
        navigateFallback: '/index.html',
        runtimeCaching: [
          {
            urlPattern: /\/assets\/xlsx-.*\.js$/,
            handler: 'CacheFirst',
            options: { cacheName: 'xlsx-lazy', expiration: { maxEntries: 3 } },
          },
          {
            urlPattern: /\.wasm$/,
            handler: 'CacheFirst',
            options: { cacheName: 'wasm-lazy', expiration: { maxEntries: 4 } },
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
    // No inlinar fuentes como data: URIs (las bloquearía `font-src 'self'`).
    // Se emiten como archivos servidos desde el mismo origen.
    assetsInlineLimit: (file: string) => (file.endsWith('.woff2') ? false : undefined),
  },
})
