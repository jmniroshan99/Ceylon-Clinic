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
  for (const path of ['/platform', '/c/lotus', '/c/lotus/pos', '/c/lotus/patient']) {
    const response = await page.goto('http://127.0.0.1:' + server.address().port + path)
    assert.equal(response.status(), 200)
    assert.equal(response.headers()['x-frame-options'], 'DENY')
    assert.match(response.headers()['content-security-policy'], /frame-ancestors 'none'/)
    await page.locator('input[type=password]').waitFor({ timeout: 6000 })
    assert.equal(await page.locator('aside').count(), 0)
  }
  assert.deepEqual(errors, [])
  console.log('Static SPA fallback, headers, four direct links and private-screen sign-in passed on loopback')
} finally {
  await browser.close()
  server.close()
}
