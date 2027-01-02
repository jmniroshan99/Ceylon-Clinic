import pg from 'pg'
import { config } from './database.mjs'
import { createServer } from 'vite'
import { chromium } from 'playwright'
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
process.env.CLINIC_E2E = 'true'
const server = await createServer({
  mode: 'localpilot',
  server: { port: 5196, strictPort: true },
  logLevel: 'error',
})
await server.listen()
const browser = await chromium.launch({ channel: 'chromium' })
try {
  const p = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  p.setDefaultTimeout(12000)
  const logs = []
  const unsafe = []
  p.on('request', (r) => {
    if (
      r.url().includes('/storage/v1/') ||
      (r.method() === 'POST' && /application\/pdf|data:.*base64|JVBERi0/.test(r.postData() ?? ''))
    )
      unsafe.push(r.method())
  })
  const times = {}
  const metrics = await p.context().newCDPSession(p)
  await metrics.send('Performance.enable')
  const measure = async (key, fn) => {
    const start = performance.now(),
      n = logs.length
    await fn()
    times[key] = { ms: Math.round(performance.now() - start), rpc: logs.length - n }
  }
  p.on('request', (r) => {
    if (r.url().endsWith('/__pilot')) logs.push(r.postDataJSON().op)
  })
  const btn = (n) => p.getByRole('button', { name: n, exact: true }).first()
  const nav = async (n) => p.locator('nav').getByText(n, { exact: true }).click()
  const role = (n) => p.getByLabel('Pilot account').selectOption(n)
  await measure('launch', async () => {
    await p.goto('http://127.0.0.1:5196/', { waitUntil: 'domcontentloaded' })
    await p.locator('.identity').waitFor()
    await p.locator('#launch').waitFor({ state: 'detached' })
  })
  await role('admin')
  await p.locator('nav').getByText('Reports', { exact: true }).waitFor()
  await measure('report', async () => {
    await nav('Reports')
    await p.locator('.cr-sheet tbody tr').first().waitFor()
  })
  await nav('Overview')
  await p.locator('h1').first().waitFor()
  await measure('revisit', async () => {
    await nav('Reports')
    await p.locator('.cr-sheet tbody tr').first().waitFor()
  })
  assert.equal(logs.filter((op) => op === 'report').length, 1)
  const n = logs.length
  const file = p.waitForEvent('download')
  await btn('PDF').click()
  await file
  assert.ok(logs.slice(n).every((op) => ['print', 'export'].includes(op)))
  await role('till2')
  const search = p.getByRole('searchbox')
  await search.waitFor()
  await measure('search', async () => {
    await search.fill('Cotton')
    await p.locator('.till-item').filter({ hasText: 'Cotton roll' }).first().waitFor()
    await p.waitForFunction(() => document.querySelectorAll('.till-item').length === 1)
  })
  await measure('cart', async () => {
    await btn('Add to bill').click()
    await p.locator('.cartLine').first().waitFor()
  })
  await measure('barcode', async () => {
    await search.fill('1001')
    await search.press('Enter')
    await p
      .getByText(/2 × LKR 125.50/)
      .first()
      .waitFor()
  })
  await btn('Checkout · F8').click()
  await p.getByLabel('Cash tendered').fill('500')
  await measure('checkout', async () => {
    await btn('Complete sale').click()
    await p.locator('#receipt').waitFor()
  })
  times.heapBytes = (await metrics.send('Performance.getMetrics')).metrics.find(
    (v) => v.name === 'JSHeapUsedSize',
  ).value
  const assets = readdirSync('dist/assets').filter((v) => v.endsWith('.js'))
  times.entryBytes = statSync(
    'dist/' + readFileSync('dist/index.html', 'utf8').match(/assets\/[\w.-]+\.js/)[0],
  ).size
  times.bundleBytes = assets.reduce((n, f) => n + statSync('dist/assets/' + f).size, 0)
  // The test Vite plugin has initialized an isolated browser database with synthetic fixtures.
  await p.goto('http://127.0.0.1:5196/')
  await p.locator('.identity').waitFor()
  await nav('System Health')
  await p.locator('tbody tr').first().waitFor()
  await p.setViewportSize({ width: 360, height: 780 })
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 360)
  await p.setViewportSize({ width: 1366, height: 768 })
  mkdirSync('.local/screens', { recursive: true })
  await p.screenshot({ path: '.local/screens/health.png' })
  const db = new pg.Client(config('browser'))
  await db.connect()
  try {
    await db.query(`
 insert into clinic.item(branch,barcode,name,generic,price,item_no,category)
 select md5('lotus')::uuid,'L'||n,'Lab medicine '||n,'Lab generic '||n,10,'LAB-'||lpad(n::text,6,'0'),'MED' from generate_series(1,10000) n;
 insert into clinic.batch(branch,item,lot,expiry,qty,cost)
 select branch,id,'PERF',clinic.day()+150,100,5 from clinic.item where item_no like 'LAB-%';`)
    await role('admin')
    await nav('Purchasing')
    await btn('Create order').waitFor()
    await role('cashier')
    await search.waitFor()
    await measure('largeSearch', async () => {
      await search.fill('Lab medicine 9999')
      await p.waitForFunction(() =>
        document.querySelector('.till-item')?.textContent?.includes('Lab medicine 9999'),
      )
    })
    for (const count of [1, 2]) {
      await measure('largeScan' + count, async () => {
        await search.fill('L9999')
        await search.press('Enter')
        await p
          .locator('.cartLine')
          .getByText(count + ' × LKR 10.00', { exact: false })
          .first()
          .waitFor()
      })
    }
    await btn('Checkout · F8').click()
    await p.getByLabel('Cash tendered').fill('20')
    const keys = []
    await p.route('**/__pilot', async (route) => {
      const data = route.request().postDataJSON()
      if (data.op === 'checkout') {
        keys.push(data.x.id)
        if (keys.length === 1) {
          await route.fetch()
          await route.abort('failed')
          return
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 280))
      await route.continue()
    })
    await btn('Complete sale').click()
    await p
      .getByRole('dialog')
      .getByText(/Check receipts before changing/)
      .waitFor()
    assert.equal(await p.locator('#receipt').count(), 0)
    await p.getByRole('dialog').getByRole('button', { name: 'Retry' }).click()
    await p.locator('#receipt').waitFor()
    assert.equal(keys.length, 2)
    assert.equal(keys[0], keys[1])
    assert.equal(
      (
        await db.query(
          "select qty from clinic.batch a join clinic.item i on a.branch=i.branch and i.id=a.item where i.barcode='L9999'",
        )
      ).rows[0].qty,
      98,
    )
    assert.deepEqual(unsafe, [])
    console.log(
      'Remote scan, interrupted payment, delayed retry, single deduction and PDF traffic checks passed',
    )
  } finally {
    await db.end()
  }
  console.log(times)
  writeFileSync('.local/interactive.json', JSON.stringify(times, null, 2))
} finally {
  await browser.close()
  await server.close()
}
process.exit(0)
