import { test } from '@playwright/test'

test('capturas de diseño (landing + review, claro/oscuro)', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1320, height: 920 })

  // Por defecto la app arranca en oscuro (html.dark).
  await page.goto('/')
  await page.waitForTimeout(900)
  await page.screenshot({ path: 'C:/tmp/shots/landing-dark.png', fullPage: true })

  // Claro
  await page.evaluate(() => document.documentElement.classList.remove('dark'))
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'C:/tmp/shots/landing-light.png', fullPage: true })

  // Cargar CSV → revisión (claro)
  await page.locator('input[type=file]').setInputFiles('e2e/fixtures/sample.csv')
  await page.getByText('Revisa y ajusta los tipos').waitFor({ timeout: 20000 })
  await page.waitForTimeout(700)
  await page.screenshot({ path: 'C:/tmp/shots/review-light.png', fullPage: true })

  // Revisión oscuro
  await page.evaluate(() => document.documentElement.classList.add('dark'))
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'C:/tmp/shots/review-dark.png', fullPage: true })
})
