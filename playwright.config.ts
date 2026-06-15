import { defineConfig } from '@playwright/test'

// E2E contra el BUILD de producción (incluye la CSP estricta inyectada).
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  use: {
    baseURL: 'http://localhost:4173',
    headless: true,
  },
  // El build se hace por separado (pnpm build) antes de correr el e2e, para no
  // saturar memoria con build + Chromium a la vez. Aquí solo se sirve dist/.
  webServer: {
    command: 'pnpm preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    timeout: 120_000,
    reuseExistingServer: true,
  },
})
