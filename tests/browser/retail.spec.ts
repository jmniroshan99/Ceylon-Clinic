import { test, expect } from '@playwright/test'
import { mkdirSync } from 'node:fs'
test.use({ reducedMotion: 'reduce' })
test('Review a template, receive sealed packs, export locally and add to a cashier bill', async ({
  page: p,
}) => {
  test.setTimeout(70000)
  p.setDefaultTimeout(9000)
  const btn = (name: string) => p.getByRole('button', { name, exact: true }).first()
  const dlg = p.getByRole('dialog')
  const rc = p.locator('section.rc')
  const shot = async (name: string) => {
    mkdirSync('.local/screens', { recursive: true })
    await p.evaluate(() => document.fonts.ready)
    await p.screenshot({ path: '.local/screens/' + name + '.png', fullPage: true })
  }
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto('/platform/stock')
  await expect(btn('Other products')).toBeVisible({ timeout: 16000 })
  await btn('Other products').click()
  await rc.locator('input[type=search]').fill('Wellion')
  await expect(rc.getByText(/Compatible with/).first()).toBeVisible()
  await shot('retail-register')
  await rc.locator('input[type=search]').fill('Adult diapers')
  const row = rc.locator('article').filter({ hasText: 'TPL-ADULT-DIAPERS' }).first()
  await row.getByRole('button', { name: 'Review' }).click()
  await dlg.getByLabel('Classification').selectOption('General')
  await dlg.locator('[name=evidence]').fill('Synthetic review')
  await btn('Save review').click()
  await expect(row).toContainText('Released')
  await p.getByLabel('Pilot account').selectOption('admin')
  await btn('Inventory').click()
  await btn('Other products').click()
  await rc.locator('input[type=search]').fill('Adult diapers')
  await row.getByRole('button', { name: 'Add stock' }).click()
  await dlg.locator('[name=variant]').fill('L · 30')
  await dlg.locator('[name=lot]').fill('SYNTHETIC-1')
  await dlg.locator('[name=expiry]').fill(new Date(Date.now() + 86400000 * 180).toISOString().slice(0, 10))
  await dlg.getByLabel('Packs received').fill('1')
  await dlg.getByLabel('Sale units per pack').fill('12')
  await dlg.getByLabel(/Unit cost/).fill('75')
  await dlg.locator('[name=price]').fill('100')
  await dlg.getByLabel(/I verified/).check()
  await expect(dlg).toContainText('900.00')
  await shot('retail')
  await p.setViewportSize({ width: 320, height: 760 })
  await expect.poll(() => dlg.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(3)
  await btn('Confirm stock').click()
  await expect(dlg).toContainText('PER-')
  await btn('Add another product').click()
  await shot('retail-mobile')
  await expect.poll(() => p.evaluate(() => document.body.scrollWidth - window.innerWidth)).toBeLessThan(3)
  await p.setViewportSize({ width: 1390, height: 900 })
  await btn('Category report').click()
  await rc.getByLabel('By item').check()
  await expect(rc).toContainText('Adult diapers')
  const uploads: string[] = []
  p.on('request', (req) => {
    const kind = req.headers()['content-type'] || ''
    if (
      /application\/(pdf|octet-stream|vnd\.)|text\/csv|multipart\/form-data/.test(kind) ||
      /\/storage\/v1\//.test(req.url()) ||
      (req.postData() || '').includes('data:application/pdf')
    )
      uploads.push(kind)
  })
  await p.evaluate(() => {
    window.print = () => {
      document.body.dataset.print = document.querySelector('#print-area')?.textContent || ''
    }
  })
  await rc.getByRole('button', { name: /Print.*PDF/ }).click()
  await expect(p.locator('body')).toHaveAttribute('data-print', /Adult diapers/)
  for (const label of ['Excel', 'CSV']) {
    const download = p.waitForEvent('download')
    await btn(label).click()
    expect(await (await download).failure()).toBeNull()
  }
  // Adopt the same shared variant in Lakeside without copying Lotus stock or prices.
  await p.locator('aside select[aria-label="Branch"]').selectOption('lake')
  await expect(p).toHaveURL(/\/c\/lake\/?$/)
  await btn('Inventory').click()
  await btn('Other products').click()
  await rc.locator('input[type=search]').fill('Adult diapers')
  await row.getByRole('button', { name: 'Add stock' }).click()
  await dlg
    .getByRole('combobox', { name: 'Variant', exact: true })
    .selectOption({ label: 'Shared variant · L · 30' })
  await expect(dlg.locator('[name=variant]')).toHaveValue('L · 30')
  await expect(dlg.locator('[name=price]')).toHaveValue('')
  await expect(dlg.getByLabel(/Unit cost/)).toHaveValue('')
  await dlg.locator('[name=lot]').fill('SYNTHETIC-2')
  await dlg.locator('[name=expiry]').fill(new Date(Date.now() + 86400000 * 180).toISOString().slice(0, 10))
  await dlg.getByLabel('Packs received').fill('3')
  await dlg.getByLabel(/Unit cost/).fill('82')
  await dlg.locator('[name=price]').fill('120')
  await dlg.getByLabel(/I verified/).check()
  await btn('Confirm stock').click()
  await expect(dlg).toContainText('Stock 3')
  await btn('Add another product').click()
  await p.getByLabel('Pilot account').selectOption('cashier')
  await btn('Point of sale').click()
  await p.getByPlaceholder('Name, generic, item number or barcode').fill('Adult diapers')
  await expect(p.getByText(/Available 12/).first()).toBeVisible()
  await btn('Add to bill').click()
  await expect(p.locator('.cartLine:visible').first()).toContainText('LKR 100.00')
  await expect(p.locator('.cartLine:visible').first()).toContainText('Adult diapers')
  await shot('retail-pos')
  for (const [language, label] of [
    ['si', 'වෙනත් නිෂ්පාදන'],
    ['ta', 'மற்ற தயாரிப்புகள்'],
  ]) {
    await p.evaluate((lang) => localStorage.setItem('language', lang), language)
    await p.goto('/platform/stock')
    await expect(btn(label)).toBeVisible({ timeout: 15000 })
    await btn(label).click()
    await p.setViewportSize({ width: 375, height: 760 })
    await rc.locator('input[type=search]').fill('TPL-ADULT-DIAPERS')
    await expect(row).toBeVisible()
    await expect.poll(() => p.evaluate(() => document.body.scrollWidth - window.innerWidth)).toBeLessThan(3)
  }
  expect(errors).toEqual([])
  expect(uploads).toEqual([])
})
