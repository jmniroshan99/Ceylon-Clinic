import { test, expect, type Page } from '@playwright/test'
import si from '../../src/si.json' with { type: 'json' }
import ta from '../../src/ta.json' with { type: 'json' }
import { mkdirSync } from 'node:fs'
const shot = async (p: Page, name: string) => {
  await p.evaluate(() => document.fonts.ready)
  mkdirSync('.local/screens', { recursive: true })
  await p.screenshot({ path: '.local/screens/' + name + '.png', fullPage: true })
}
async function role(p: Page, name: string) {
  await expect(p.locator('.identity')).toBeVisible()
  await p.getByLabel('Pilot account').selectOption(name)
  await expect(p.locator('aside select[aria-label="Pilot account"]')).toHaveValue(name)
}
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).first()
test('Centre directory filters by district across languages', async ({ page: p }) => {
  await p.goto('/platform/centres')
  const filter = p.getByLabel('Filter by district')
  await filter.selectOption('Colombo')
  await expect(p.locator('tbody tr')).toHaveCount(1)
  await expect(p.locator('tbody')).toContainText('Lotus Medical Centre')
  await p.getByLabel('Language').selectOption('si')
  await expect(p.locator('tbody')).toContainText('කොළඹ')
  await p.getByLabel('Language').selectOption('ta')
  await expect(p.locator('tbody')).toContainText('கொழும்பு')
  await p.getByLabel('Language').selectOption('en')
  await filter.selectOption('')
  await expect(p.locator('tbody')).toContainText('Lakeside Clinic')
})
test('Branch name suggests a unique slug and respects manual edits and drafts', async ({ page: p }) => {
  await p.goto('/platform/centres')
  await button(p, 'Add centre').click()
  const name = p.locator('[name=name]')
  const slug = p.locator('[name=slug]')
  await p.locator('[name=district]').selectOption('Nuwara Eliya')
  await name.fill('Lotus')
  await expect(slug).toHaveValue('lotus-2')
  await name.pressSequentially(' Pharmacy')
  await expect(slug).toHaveValue('lotus-pharmacy')
  await expect(p.getByText('/c/lotus-pharmacy', { exact: true })).toBeVisible()
  await slug.fill('my-centre')
  await name.fill('Lotus Clinic')
  await expect(slug).toHaveValue('my-centre')
  await button(p, 'Save draft').click()
  await button(p, 'Add centre').click()
  await expect(p.locator('[name=district]')).toHaveValue('Nuwara Eliya')
  await name.fill('Colombo Health')
  await expect(slug).toHaveValue('my-centre')
  await button(p, 'Use suggested slug').click()
  await expect(slug).toHaveValue('colombo-health')
  await name.fill('')
  await expect(slug).toHaveValue('')
})
test('Owner creates a new pharmacy and assigns the first administrator', async ({ page: p }) => {
  await p.goto('/platform')
  await expect(p.getByText('Lotus Medical Centre').first()).toBeVisible()
  await shot(p, 'platform')
  await button(p, 'Add centre').click()
  for (const [name, v] of Object.entries({
    name: 'Cedar Pharmacy',
    address: 'Test street',
  }))
    await p.locator('[name=' + name + ']').fill(v)
  await p.locator('[name=mode]').selectOption('Pharmacy')
  const district = p.locator('[name=district]')
  await expect(district).toHaveValue('')
  const names = await district.locator('option:not([disabled])').allTextContents()
  expect(names).toHaveLength(25)
  expect(new Set(names).size).toBe(25)
  await district.selectOption('Jaffna')
  await expect(p.locator('[name=slug]')).toHaveValue('cedar-pharmacy')
  await button(p, 'Continue').click()
  await p.locator('[name=label]').fill('Cedar Admin')
  const email = p.locator('[name=email]')
  await email.fill('Owner@example.invalid')
  await button(p, 'Continue').click()
  await expect(p.locator('.modal [role=alert]')).toContainText('Super Admin cannot')
  await email.fill('missing@example.invalid')
  await button(p, 'Continue').click()
  await button(p, 'Create centre').click()
  await expect(p.locator('.modal [role=alert]')).toContainText('Check that this email is confirmed')
  await expect(email).toHaveValue('missing@example.invalid')
  await expect(p.locator('[name=label]')).toHaveValue('Cedar Admin')
  await email.fill('newadmin@example.invalid')
  await expect(p.locator('.modal [role=alert]')).toHaveCount(0)
  await button(p, 'Continue').click()
  await expect(p.locator('.modal')).toContainText('Jaffna')
  await expect(p.locator('.modal')).toContainText('/c/cedar-pharmacy')
  await button(p, 'Create centre').click()
  await expect(p.getByText('Cedar Pharmacy').first()).toBeVisible()
  await expect(p.locator('tbody tr').filter({ hasText: 'Cedar Pharmacy' })).toContainText('Jaffna')
  await role(p, 'newadmin')
  await expect(p).toHaveURL(/\/c\/cedar-pharmacy\/overview$/)
  await expect(p.locator('h1')).toHaveText('Centre overview')
  await expect(p.locator('tbody')).not.toContainText('Lotus')
})
test('Sri Lanka register distinguishes listings from pharmacist receipts', async ({ page: p }) => {
  await p.goto('/')
  await role(p, 'admin')
  await button(p, 'Inventory').click()
  await button(p, 'Medicine catalogue').click()
  const search = p.getByRole('searchbox')
  await expect(p.locator('.medicines')).toContainText('6,647')
  await search.fill('panadol 500 mg')
  await expect(p.locator('.medicine-row')).toHaveCount(2)
  await expect(button(p, 'Receive')).toHaveCount(0)
  await p.getByLabel('Filter medicines').selectOption('local')
  await search.fill('M017916')
  await expect(p.locator('.medicine-row')).toHaveCount(1)
  await p.locator('summary').click()
  await expect(p.locator('dl')).toContainText('4169')
  await shot(p, 'medicine-register')
  await role(p, 'pharmacy')
  await button(p, 'Inventory').click()
  await button(p, 'Medicine catalogue').click()
  await search.fill('M017144')
  await expect(p.locator('.medicine-row')).toContainText('Review only')
  await expect(button(p, 'Receive')).toHaveCount(0)
  await search.fill('M017916')
  await button(p, 'Receive').click()
  await expect(p.locator('.modal')).toContainText('PARACETAMOL TABLETS BP 500MG')
  await expect(p.locator('[name=rx]')).toBeChecked()
  await expect(p.locator('[name=barcode]')).toHaveValue('')
  for (const [key, v] of Object.entries({
    barcode: 'NMRA-DEMO',
    strength: '500 mg',
    price: '5',
    cost: '3',
    lot: 'DEMO-LOT',
    expiry: '2040-01-01',
    units: '10',
  }))
    await p.locator('[name=' + key + ']').fill(v)
  await p.locator('.modal input[type=checkbox][required]').check()
  await button(p, 'Save').click()
  await expect(p.locator('tbody')).toContainText('PANADOL · M017916')
  await expect(p.locator('tbody')).toContainText('DEMO-LOT')
})
test('Register stock and open a shift', async ({ page: p }) => {
  await p.goto('/')
  await role(p, 'pharmacy')
  await button(p, 'Inventory').click()
  await button(p, 'Receive stock').click()
  for (const [name, v] of Object.entries({
    barcode: 'DEMO8',
    name: 'Test bandage',
    generic: 'Synthetic',
    strength: '20 cm',
    form: 'Roll',
    price: '125.50',
    cost: '100',
    lot: 'T001',
    expiry: '2040-01-01',
    units: '10',
  }))
    await p.locator('[name=' + name + ']').fill(v)
  await p.locator('.modal .btn').click()
  await expect(p.getByText('Test bandage')).toBeVisible()
  await role(p, 'cashier')
  await button(p, 'Open shift').click()
  await p.locator('.modal .btn').click()
  await expect(p.locator('.heading')).toContainText('Shift open')
  await shot(p, 'checkout')
})
for (const lang of ['en', 'si', 'ta']) {
  test('Cash payment, print and translated receipt ' + lang, async ({ page: p }) => {
    const dict: Record<string, string> = lang === 'en' ? {} : lang === 'si' ? si : ta
    const tr = (s: string) => dict[s] || s
    await p.goto('/')
    await role(p, 'cashier')
    await p.getByLabel('Language').selectOption(lang)
    await expect(p.locator('h1')).toHaveText(tr('Point of sale'))
    for (let i = 0; i < 3; i++) {
      await p.locator('input[placeholder]').fill('DEMO8')
      await p.keyboard.press('Enter')
    }
    await p.keyboard.press('F8')
    await p.getByLabel(tr('Cash tendered')).fill('500')
    await expect(p.locator('.modal')).toContainText('123.50')
    if (lang === 'en') {
      let dropped = false
      await p.route('**/__pilot', async (route) => {
        if (!dropped && route.request().postDataJSON()?.op === 'checkout') {
          dropped = true
          const response = await route.fetch()
          expect((await response.json()).data.total).toEqual(376.5)
          await new Promise((resolve) => setTimeout(resolve, 350))
          return route.abort('connectionreset')
        }
        return route.continue()
      })
    }
    await button(p, tr('Complete sale')).click()
    if (lang === 'en') {
      await expect(p.locator('.modal')).toContainText('Retry uses the same request.')
      await p.locator('.modal').getByRole('button', { name: 'Retry' }).click()
    }
    await expect(p.locator('#receipt')).toContainText('376.50')
    await expect(p.locator('#receipt')).toContainText(tr('Change'))
    await shot(p, 'receipt-' + lang)
    await p.evaluate(() => {
      window.print = () => {
        const node = document.querySelector('#print-area')!
        document.body.dataset.print = node.textContent || ''
        const copy = node.cloneNode(true) as HTMLElement
        document.body.append(copy)
      }
    })
    await button(p, tr('Print receipt')).click()
    await expect(p.locator('body')).toHaveAttribute('data-print', /123.50/)
    await p.emulateMedia({ media: 'print' })
    await expect(p.locator('#print-area')).toBeVisible()
    await expect(p.locator('#root')).toBeHidden()
    expect(await p.locator('#print-area').evaluate((n) => n.scrollWidth <= n.clientWidth)).toBeTruthy()
    await p.locator('#print-area').screenshot({ path: '.local/screens/print-' + lang + '.png' })
  })
}
test('Mobile deep link, phone inbox and idle-safe controls', async ({ page: p }) => {
  await p.setViewportSize({ width: 360, height: 800 })
  await p.goto('/c/lotus/patient')
  await p.getByLabel('Pilot account').selectOption('patient')
  await p.locator('form .btn').click()
  await expect(p.locator('h1')).toHaveText('My health')
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await shot(p, 'patient-mobile')
  await button(p, 'Profile').click()
  await p.locator('[name=phone]').fill('077 123 4567')
  await button(p, 'Save').click()
  await expect(p.locator('.modal')).toHaveCount(0)
  await button(p, 'Profile').click()
  await button(p, 'Request code').click()
  const msg = p.getByText(/Local test inbox/)
  await expect(msg).toBeVisible()
  await p.getByLabel('Verification code').fill((await msg.innerText()).slice(-6))
  await button(p, 'Verify').click()
  await expect(p.locator('.modal')).toContainText('Verified')
})
test('Clinician releases signed record and pharmacist approves a partial fill', async ({ page: p }) => {
  await p.goto('/')
  await role(p, 'doctor')
  await button(p, 'In consultation').click()
  await button(p, 'Sign prescription').click()
  await p.locator('[name=item]').selectOption({ index: 1 })
  for (const field of ['dose', 'frequency', 'duration', 'route', 'instructions', 'qty'])
    await p.locator('[name=' + field + ']').fill(field === 'qty' ? '10' : 'Training only')
  await p.locator('[name=confirm]').check()
  await p.locator('.modal .btn').click()
  await button(p, 'Complete visit').click()
  for (const field of ['allergies', 'vitals', 'notes', 'summary'])
    await p.locator('[name=' + field + ']').fill('Synthetic')
  await p.locator('[name=confirm]').check()
  await p.locator('.modal .btn').click()
  await expect(p.locator('.modal')).toHaveCount(0)
  await role(p, 'pharmacy')
  await button(p, 'Approve quantity').click()
  await p.locator('[name=qty]').fill('4')
  await p.locator('[name=confirm]').check()
  await p.locator('.modal .btn').click()
  await expect(p.getByText(/Remaining 6/)).toBeVisible()
  await shot(p, 'dispensing')
  await role(p, 'cashier')
  await p.getByRole('button', { name: /Approved/ }).click()
  await button(p, 'Checkout · F8').click()
  await button(p, 'Complete sale').click()
  await expect(p.locator('#receipt')).toBeVisible()
  await p.keyboard.press('Escape')
  await role(p, 'pharmacy')
  await button(p, 'Hand over').click()
  await p.locator('[name=confirm]').check()
  await p.locator('.modal .btn').click()
  await expect(p.getByText(/Handed over/)).toBeVisible()
})
test('Mobile overview and offline protection', async ({ page: p, context }) => {
  await p.setViewportSize({ width: 360, height: 800 })
  await p.goto('/platform')
  await expect(p.locator('h1')).toHaveText('Platform overview')
  await shot(p, 'mobile')
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await context.setOffline(true)
  await expect(p.getByRole('alert')).toHaveText('Offline')
  await context.setOffline(false)
})
