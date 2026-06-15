import { test, expect } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const CSV = join(here, 'fixtures', 'sample.csv')

test('CSV: soltar → revisar tipos → convertir a Parquet (todo en el navegador)', async ({ page }) => {
  const consoleErrors: string[] = []
  const consoleAll: string[] = []
  page.on('console', (msg) => {
    consoleAll.push(msg.text())
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })

  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Parquet Studio' })).toBeVisible()

  // Cargar el CSV en el input oculto del dropzone.
  await page.locator('input[type=file]').setInputFiles(CSV)

  // El worker parsea + infiere → aparece la revisión.
  await expect(page.getByText('Revisa y ajusta los tipos')).toBeVisible({ timeout: 20000 })
  await expect(page.getByText('amount', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('joined', { exact: true }).first()).toBeVisible()

  // Convertir y descargar.
  await page.getByRole('button', { name: /Convertir y descargar/ }).click()

  // Estado de éxito con el archivo .parquet generado en el dispositivo.
  await expect(page.getByText(/convertido en tu dispositivo/)).toBeVisible({ timeout: 30000 })
  await expect(page.getByText(/\.parquet/)).toBeVisible()

  // La CSP estricta no debe romper el worker ni la app.
  const cspViolations = consoleErrors.filter((e) => /Content Security Policy/i.test(e))
  expect(cspViolations, cspViolations.join('\n')).toHaveLength(0)

  // El codec por defecto es ZSTD: confirmar que el WASM corrió y NO se degradó a GZIP.
  const degraded = consoleAll.filter((m) => /degrada a GZIP|ZSTD no disponible/i.test(m))
  expect(degraded, degraded.join('\n')).toHaveLength(0)
})
