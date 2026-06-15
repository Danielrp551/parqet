import { test, expect } from '@playwright/test'

test('PWA: la app funciona OFFLINE tras la primera carga', async ({ page, context }) => {
  test.setTimeout(90_000)

  // Primera carga (online): registra el service worker y precachea el shell.
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Parquet Studio' })).toBeVisible()

  // Esperar a que el SW esté ACTIVO (ready resuelve tras install+activate, es
  // decir, con el precache ya completo).
  await page.evaluate(() => navigator.serviceWorker.ready)

  // Cortar la red y recargar: la navegación la controla el SW y se sirve desde
  // el cache precacheado.
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Parquet Studio' })).toBeVisible({ timeout: 20000 })
  await expect(page.getByText(/Privado · en tu dispositivo/)).toBeVisible()

  await context.setOffline(false)
})
