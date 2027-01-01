import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { chromium } from 'playwright'
const config = readFileSync('netlify.toml', 'utf8')
assert.match(config, /from = "\/\*"\s+to = "\/index.html"\s+status = 200/)
const headers = Object.fromEntries(
  [...config.split('[headers.values]')[1].matchAll(/^([A-Za-z-]+) = "(.+)"$/gm)].map(([, k, v]) => [k, v]),
)
const server = createServer((req, res) => {
  const path =
    /^\/(assets\/[a-zA-Z0-9._-]+|clinic\.svg)$/.test(req.url) && existsSync('dist' + req.url)
      ? req.url
      : '/index.html'
  const ext = path.split('.').pop()
  res.writeHead(200, {
    ...headers,
    'Content-Type': {
      html: 'text/html',
      css: 'text/css',
      js: 'text/javascript',
      svg: 'image/svg+xml',
      webp: 'image/webp',
      woff2: 'font/woff2',
    }[ext],
  })
  res.end(readFileSync('dist' + path))
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const browser = await chromium.launch({ channel: 'chromium' })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 140))
  })
  await page.route('**/rest/v1/rpc/*', (route) =>
    route.fulfill({
      json: route.request().url().endsWith('/centre_info')
        ? { name: 'Sample Pharmacy Colombo', address: '172/1 Sample Road, Colombo', hours: '08:00 – 18:00' }
        : [],
    }),
  )
  for (const path of ['/platform', '/c/lotus', '/c/lotus/pos', '/c/lotus/patient']) {
    const response = await page.goto('http://127.0.0.1:' + server.address().port + path)
    assert.equal(response.status(), 200)
    assert.equal(response.headers()['x-frame-options'], 'DENY')
    assert.match(response.headers()['content-security-policy'], /frame-ancestors 'none'/)
    if (path === '/platform') {
      const launch = page.locator('#launch')
      await launch.waitFor({ state: 'visible' })
      assert.equal(await launch.evaluate((el) => el.getAnimations()[0].effect.getTiming().duration), 5000)
      assert.equal(await page.locator('#root').evaluate((el) => el.inert), true)
      await launch.waitFor({ state: 'detached', timeout: 7000 })
      await page.emulateMedia({ reducedMotion: 'reduce' })
    } else {
      await page.locator('#launch').waitFor({ state: 'detached', timeout: 3000 })
    }
    assert.equal(await page.locator('#root').evaluate((el) => el.inert), false)
    await page.locator('input[type=password]').waitFor({ timeout: 6000 })
    assert.equal(await page.locator('aside').count(), 0)
  }
  const card = page.locator('.auth .panel')
  for (const [width, height] of [
    [320, 640],
    [390, 844],
    [760, 730],
    [740, 360],
    [1024, 768],
  ]) {
    await page.setViewportSize({ width, height })
    for (const lang of ['en', 'si', 'ta']) {
      await page.getByLabel('Language').selectOption(lang)
      await page.evaluate(() => document.fonts.ready)
      const bounds = await card.boundingBox()
      assert.ok(
        Math.abs(bounds.x * 2 + bounds.width - width) < 1,
        'Sign-in card should be centred at ' + width,
      )
      assert.ok(bounds.y >= 0)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      assert.ok(await card.evaluate((el) => el.scrollWidth <= el.clientWidth))
      const submit = card.locator('form .btn')
      await submit.scrollIntoViewIfNeeded()
      assert.ok(await submit.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight + 1))
      await page.evaluate(() => window.scrollTo(0, 0))
    }
  }
  assert.deepEqual(errors, [])
  console.log('Sign-in at five phone, landscape and tablet sizes in English, Sinhala and Tamil passed')
  console.log('Static SPA fallback, headers, four direct links and private-screen sign-in passed on loopback')
} finally {
  await browser.close()
  server.close()
}
