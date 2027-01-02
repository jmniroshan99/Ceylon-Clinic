import { test, expect } from '@playwright/test'
import { mkdirSync } from 'node:fs'
test.use({ reducedMotion: 'reduce' })
test('Audit dashboard compares centres, exports locally and reviews alerts on a phone', async ({
  page: p,
}) => {
  test.setTimeout(65000)
  const btn = (name: string) => p.getByRole('button', { name, exact: true }).first()
  const dialog = p.getByRole('dialog')
  const shot = async (name: string) => {
    mkdirSync('.local/screens', { recursive: true })
    await p.evaluate(() => document.fonts.ready)
    await p.screenshot({ path: '.local/screens/' + name + '.png', fullPage: true })
  }
  p.on('pageerror', (e) => console.log(e.message))
  await p.goto('/platform/audit')
  await expect(p.locator('.mon-kpis')).toBeVisible({ timeout: 16000 })
  await shot('monitor')
  await p.locator('.mon-strip button').filter({ hasText: 'Failed actions' }).click()
  await expect(btn('Failed')).toHaveAttribute('aria-pressed', 'true')
  await p.locator('.monitor').getByRole('button', { name: 'Overview', exact: true }).click()
  await btn('All centres').click()
  await dialog.getByLabel('District').selectOption('Colombo')
  await dialog.getByRole('button', { name: /Select matching/ }).click()
  await dialog.getByRole('button', { name: /Apply/ }).click()
  await expect(p.locator('.mon-identity')).toContainText('Lotus Medical Centre')
  await btn('Export report').click()
  for (const name of ['CSV', 'Excel', 'PDF']) {
    const download = p.waitForEvent('download')
    await dialog.getByRole('button', { name, exact: true }).click()
    const d = await download
    expect(await d.failure()).toBeNull()
    expect(d.suggestedFilename()).toMatch(/\.(pdf|xlsx|csv)$/)
  }
  await p.keyboard.press('Escape')
  await btn('Activity logs').click()
  await btn('All').click()
  await expect(p.locator('.mon-event').first()).toBeVisible()
  await p.locator('.mon-event').first().click()
  await dialog.getByText('Advanced details').click()
  await p.keyboard.press('Escape')
  await btn('Staff performance').click()
  await expect(p.locator('.mon-event').first()).toBeVisible()
  await btn('Alerts & security').click()
  await p.setViewportSize({ width: 360, height: 800 })
  await p.locator('.mon-event').first().click()
  await dialog.locator('textarea').fill('Check delivery')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(p.getByText('Acknowledged').first()).toBeVisible()
  await btn('Overview').click()
  await expect(p.locator('.mon-identity')).toBeVisible()
  await p.locator('.mon-picker').click()
  await dialog.getByRole('button', { name: 'All centres', exact: true }).click()
  await expect(p.locator('.mon-compare')).toBeVisible()
  await p.locator('.toast').first().waitFor({ state: 'hidden', timeout: 8000 })
  await shot('monitor-mobile')
  for (const language of ['si', 'ta', 'en']) {
    await p.locator('select[aria-label="Language"]').first().selectOption(language)
    await expect(p.locator('html')).toHaveAttribute('lang', language)
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), language).toBe(true)
  }
  for (const width of [320, 390, 768, 1024, 1920]) {
    await p.setViewportSize({ width, height: 840 })
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), String(width)).toBe(
      true,
    )
  }
  await p.locator('.mon-site').filter({ hasText: 'Lotus Medical Centre' }).first().click()
  await expect(p).toHaveURL(/platform\/audit\/centre\//)
  await expect(p.locator('.mon-identity')).toBeVisible()
  await shot('monitor-centre')
  await p.getByLabel('Pilot account').selectOption('admin')
  await p.locator('aside button').filter({ hasText: 'Audit & performance' }).click()
  await expect(p.locator('.mon-identity')).toContainText('Lotus Medical Centre')
  await expect(p.locator('.mon-picker')).toHaveCount(0)
  await expect(p.locator('.monitor')).not.toContainText('Fern Pharmacy')
  await p.getByLabel('Pilot account').selectOption('cashier')
  await expect(p.locator('.monitor')).toHaveCount(0)
  await expect(p.locator('aside')).not.toContainText('Audit & performance')
})
