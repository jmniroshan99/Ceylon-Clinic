// An isolated, configured Vite instance. No requests leave the machine.
import { createServer } from 'vite'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
process.env.VITE_SUPABASE_URL = 'https://activation-test.supabase.co'
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_synthetic'
const server = await createServer({
  mode: 'test',
  server: { port: 5197, strictPort: true, host: '127.0.0.1', hmr: false, watch: null },
})
await server.listen()
const browser = await chromium.launch({ channel: 'chromium' })
try {
  const p = await browser.newPage({ reducedMotion: 'reduce' })
  p.setDefaultTimeout(20000)
  const origin = 'http://127.0.0.1:5197'
  let verified = 0,
    updates = 0,
    grants = 0
  const user = {
    id: 'user-1',
    email: 'user@example.invalid',
    factors: [],
    app_metadata: {},
    user_metadata: {},
    aud: 'authenticated',
    created_at: new Date().toISOString(),
  }
  const session = {
    access_token: 'simulated-local-token',
    refresh_token: 'simulated-refresh',
    expires_in: 3600,
    user,
    token_type: 'bearer',
  }
  const operations = []
  const login = 'sample.cashier@first.staff.invalid'
  const temp = '087923'
  let mode = 'missing',
    sends = 0
  mkdirSync('.local/screens', { recursive: true })
  await p.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin === origin) return route.continue()
    if (url.origin !== process.env.VITE_SUPABASE_URL) return route.abort()
    const req = route.request()
    if (url.pathname.endsWith('/functions/v1/staff')) {
      if (req.method() === 'GET')
        return mode === 'missing'
          ? route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } })
          : route.fulfill({ json: { version: 3 } })
      sends++
      if (sends === 1) return route.fulfill({ status: 401, json: { error: 'Sign in again' } })
      assert.equal(req.postDataJSON().x.method, 'temporary')
      assert.equal(req.postDataJSON().x.email, undefined)
      assert.equal(req.postDataJSON().x.username, 'sample.cashier')
      return route.fulfill({ json: { data: { delivery: 'temporary', login, password: temp } } })
    }
    if (url.pathname.endsWith('/verify')) {
      if (req.postDataJSON().token) {
        const { type, email, token } = req.postDataJSON()
        assert.deepEqual([type, email, token], ['invite', login, temp])
        verified++
        return route.fulfill({ json: session })
      }
      const { type, token_hash } = req.postDataJSON()
      assert.equal(token_hash, 'demo-' + type)
      verified++
      return route.fulfill({ json: session })
    }
    if (url.pathname.endsWith('/user')) {
      if (req.method() === 'PUT') updates++
      return route.fulfill({ json: user })
    }
    if (url.pathname.endsWith('/logout')) return route.fulfill({ status: 204 })
    if (url.pathname.endsWith('/token')) {
      grants++
      if (req.postDataJSON().password && grants > 1) assert.equal(req.postDataJSON().email, login)
      return route.fulfill({ json: session })
    }
    if (url.pathname.endsWith('/clinic_rpc')) {
      const { op, x } = req.postDataJSON()
      operations.push(x.action || op)
      if (op === 'audit') return route.fulfill({ json: { data: [] } })
      if (op === 'overview') return route.fulfill({ json: { data: { centres: [], trend: [], team: [] } } })
      if (mode !== 'missing' || (op === 'staff' && x.action !== 'claim')) {
        if (x.action === 'directory')
          return route.fulfill({
            json: {
              data: { usernames: true, rows: [], count: 0, pending: 0, suspended: 0, active: 0, total: 0 },
            },
          })
        if (x.action === 'add')
          return route.fulfill({ json: { data: { delivery: 'invite', recipient: 'demo@example.invalid' } } })
      }
      return route.fulfill({
        json: {
          data:
            op === 'session'
              ? {
                  uid: user.id,
                  owner: false,
                  branches: ['First', 'Second'].map((name) => ({
                    id: name,
                    name,
                    slug: name.toLowerCase(),
                    role: 'Admin',
                    mode: 'Combined',
                    label: 'Test',
                  })),
                }
              : {},
        },
      })
    }
    return route.fulfill({ json: null })
  })
  for (const type of ['invite', 'recovery']) {
    await p.goto(origin + '/activate#type=' + type + '&token_hash=demo-' + type)
    await p.locator('[name=password]').fill('Synthetic-example-123')
    assert.equal(p.url(), origin + '/activate')
    assert.equal(verified, updates)
    await p.locator('[name=confirm]').fill('Synthetic-example-123')
    await p.locator('form button').click()
    await p.waitForURL(origin + '/')
  }
  assert.equal(verified, 2)
  assert.equal(updates, 2)
  await p.locator('[name=email]').fill(user.email)
  await p.locator('[name=password]').fill('Synthetic-example-123')
  await p.locator('form button').click()
  await p.getByRole('heading', { name: 'Select a centre' }).waitFor()
  assert.equal(grants, 1)
  assert.deepEqual(operations, ['claim', 'session'])
  await p.getByRole('button', { name: /First/ }).click()
  await p.getByRole('button', { name: 'Team', exact: true }).click()
  const modal = p.getByRole('dialog')
  const click = async (name) => p.getByRole('button', { name, exact: true }).first().click()
  await click('Add staff')
  await click('Email invitation')
  await modal.locator('[name=label]').fill('Sample Cashier')
  await modal.locator('[name=email]').fill('demo@example.invalid')
  await modal.locator('[name=mobile]').fill('0771234567')
  const layout = await modal.evaluate((el) =>
    [
      ...el.querySelectorAll('input[name=label],input[name=email],input[name=mobile],select[name=role]'),
    ].every((input) => {
      const parent = input.parentElement.getBoundingClientRect(),
        field = input.getBoundingClientRect()
      return Math.abs(parent.width - field.width) < 2 && field.y > parent.y + 12
    }),
  )
  assert.ok(layout)
  await p.screenshot({ path: '.local/screens/add-staff.png' })
  await click('Create staff')
  await modal.getByText(/Saved as pending/).waitFor()
  assert.equal(sends, 0)
  assert.equal(operations.filter((v) => v === 'add').length, 1)
  await click('Done')
  await click('Add staff')
  const username = modal.locator('[name=username]')
  await modal.locator('[name=label]').fill('Sample Cashier')
  assert.equal(await username.inputValue(), 'sample.cashier')
  await username.fill('MY.Cashier')
  await modal.locator('[name=label]').fill('Sample Cashier 2')
  await modal.getByText('my.cashier@first.staff.invalid').waitFor()
  await modal.locator('[name=label]').fill('Sample Cashier')
  await click('Use suggested username')
  await modal.getByText(login).waitFor()
  await p.screenshot({ path: '.local/screens/centre-username.png' })
  await modal.locator('[name=mobile]').fill('0771234567')
  await click('Create staff')
  await modal.getByText(/Install Staff.bat/).waitFor()
  assert.equal(sends, 0)
  mode = 'ready'
  await p.setViewportSize({ width: 360, height: 800 })
  const checkMobile = async () => {
    for (const lang of ['si', 'ta', 'en']) {
      await p
        .locator('select[aria-label="Language"]')
        .first()
        .evaluate((el, value) => {
          el.value = value
          el.dispatchEvent(new Event('change', { bubbles: true }))
        }, lang)
      await p.locator('html[lang="' + lang + '"]').waitFor()
      assert.ok(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth), lang)
    }
  }
  await checkMobile()
  await click('Temporary password')
  await modal.locator('[name=label]').focus()
  await p.screenshot({ path: '.local/screens/add-staff-mobile.png' })
  assert.ok(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await click('Create staff')
  await modal.getByText('Staff login ready').waitFor()
  assert.equal(sends, 2)
  const wa = await modal.locator('a').getAttribute('href')
  assert.ok(wa.startsWith('https://wa.me/94771234567?') && !wa.includes(temp) && !wa.includes('127.0.0.1'))
  assert.ok(decodeURIComponent(wa).includes(login))
  assert.equal(await modal.locator('input[type=password]').inputValue(), temp)
  assert.ok(!p.url().includes(temp))
  assert.ok(await p.evaluate((code) => !JSON.stringify([localStorage, sessionStorage]).includes(code), temp))
  await checkMobile()
  assert.ok(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await click('Done')
  await p.goto(origin + '/activate?staff=' + login.toUpperCase())
  await p.locator('input[name=temporary]').fill(temp)
  await p.locator('[name=password]').fill('Synthetic-example-123')
  await p.locator('[name=confirm]').fill('Synthetic-example-123')
  await p.locator('form button').click()
  await p.waitForURL(origin + '/c/first')
  await p.locator('[name=email]').fill('Sample.Cashier')
  await p.locator('[name=password]').fill('Synthetic-example-123')
  await p.locator('form button').click()
  await p.getByRole('heading', { name: 'Centre overview' }).waitFor()
  assert.equal(verified, 3)
  assert.equal(updates, 3)
  await p.goto(origin + '/activate')
  await p.getByText(/Invalid or expired link/).waitFor()
  // Real Supabase JS client, synthetic Auth and workspace responses only.
  let confirms = 0,
    claims = 0,
    checks = 0,
    refreshes = 0,
    enrollments = 0,
    scenario = 'retry'
  const factors = ['first', 'second'].map((id) => ({
    id,
    friendly_name: id,
    factor_type: 'totp',
    status: 'verified',
  }))
  const verifiedSession = { ...session, access_token: 'simulated-verified', user: { ...user, factors } }
  await p.route(process.env.VITE_SUPABASE_URL + '/**', async (route) => {
    const req = route.request(),
      url = new URL(req.url())
    const failure = (status, code) =>
      route.fulfill({
        status,
        json: { code, error_code: code, message: 'Internal details must stay private' },
      })
    if (url.pathname.endsWith('/token')) {
      if (url.searchParams.get('grant_type') === 'refresh_token') {
        refreshes++
        return route.fulfill({ json: verifiedSession })
      }
      return route.fulfill({ json: session })
    }
    if (url.pathname.endsWith('/user'))
      return route.fulfill({ json: scenario === 'enroll' ? user : verifiedSession.user })
    if (url.pathname.endsWith('/factors')) {
      enrollments++
      return route.fulfill({
        json: { id: 'setup', type: 'totp', totp: { qr_code: '<svg xmlns="http://www.w3.org/2000/svg"/>' } },
      })
    }
    if (url.pathname.endsWith('/challenge'))
      return route.fulfill({ json: { id: 'demo-challenge', type: 'totp' } })
    if (url.pathname.endsWith('/verify')) {
      confirms++
      if (req.postDataJSON().code !== '012345') return failure(422, 'mfa_verification_failed')
      if (scenario === 'retry') assert.ok(url.pathname.endsWith('/second/verify'))
      return route.fulfill({ json: verifiedSession })
    }
    if (url.pathname.endsWith('/clinic_rpc')) {
      const { op, x } = req.postDataJSON()
      if (scenario === 'enroll' && req.headers().authorization === 'Bearer simulated-local-token') {
        assert.equal(op, 'staff')
        return route.fulfill({ json: { error: 'MFA required', request: 'synthetic' } })
      }
      assert.equal(req.headers().authorization, 'Bearer simulated-verified')
      if (op === 'staff' && x.action === 'claim') {
        claims++
        if (scenario === 'refresh' && refreshes === 0) return failure(401, 'PGRST301')
        if (scenario === 'expired') return failure(401, 'PGRST301')
      }
      if (op === 'session') {
        checks++
        if (scenario === 'retry' && checks === 1) return failure(500, 'XX000')
        if (scenario === 'refresh' && checks === 3) return failure(503, 'PGRST000')
      }
    }
    return route.fallback()
  })
  const code = p.locator('[name=code]')
  const start = async () => {
    await p.goto(origin + '/platform/audit')
    await p.locator('[name=email]').fill(user.email)
    await p.locator('[name=password]').fill('Synthetic-example-123')
    await p.locator('form button').click()
    await code.waitFor()
  }
  await p.setViewportSize({ width: 360, height: 740 })
  await start()
  await p.getByLabel('Authenticator', { exact: true }).selectOption('second')
  await code.fill('123')
  await click('Verify code')
  await p.getByText('Enter a six-digit code.').waitFor()
  assert.equal(confirms, 0)
  await code.fill('333333')
  await click('Verify code')
  await p.getByText(/Use a fresh code/).waitFor()
  assert.equal(await code.inputValue(), '')
  assert.equal(claims, 0)
  await code.fill('012 345')
  await click('Verify code')
  await p.getByText(/session \/ 500 \/ XX000/).waitFor()
  assert.equal(await code.count(), 0)
  assert.ok(!(await p.locator('body').innerText()).includes('Internal details'))
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await click('Retry')
  await p.getByRole('heading', { name: 'Select a centre' }).waitFor()
  assert.deepEqual([confirms, claims, checks], [2, 1, 2])
  scenario = 'refresh'
  await start()
  await code.fill('012345')
  await click('Verify code')
  await p.getByRole('heading', { name: 'Select a centre' }).waitFor()
  assert.deepEqual([confirms, claims, checks, refreshes], [3, 3, 4, 1])
  scenario = 'expired'
  await start()
  await code.fill('012345')
  await click('Verify code')
  await p.getByText(/Your session has expired/).waitFor()
  await click('Sign in again')
  await p.locator('[name=email]').waitFor()
  assert.deepEqual([confirms, claims, checks, refreshes], [4, 5, 4, 2])
  assert.equal(enrollments, 0)
  scenario = 'enroll'
  await start()
  await p.getByAltText('Authenticator QR').waitFor()
  await code.fill('012345')
  await click('Verify code')
  await p.getByRole('heading', { name: 'Select a centre' }).waitFor()
  assert.equal(enrollments, 1)
  console.log(
    'Authenticator setup, selection, code validation, workspace retry, token refresh and expired sessions passed',
  )
  console.log(
    'Mock Auth invitation, recovery, fragment cleanup, sign-in, membership claim and centre selection passed',
  )
} finally {
  await browser.close()
  await server.close()
}
