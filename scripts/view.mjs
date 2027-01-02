import { chromium } from 'playwright'
const browser = await chromium.launch({ channel: 'chromium' })
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
page.on('pageerror', (e) => console.log(e.message))
page.on('console', (c) => {
  if (c.type() === 'error') console.log(c.text())
})
await page.goto('http://127.0.0.1:5173/')
await page.waitForTimeout(1600)
console.log((await page.locator('body').innerText()).slice(0, 220))
await page.screenshot({ path: '.local/test.png' })
await browser.close()
