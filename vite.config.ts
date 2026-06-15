import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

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
  plugins: [react(), tailwindcss(), strictCspMeta()],
  worker: {
    // Workers como módulos ES (necesario para imports + Comlink).
    format: 'es',
  },
  build: {
    target: 'es2022',
  },
})
