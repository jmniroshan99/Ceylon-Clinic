// An isolated, configured Vite instance. No requests leave the machine.
import { createServer } from 'vite'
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
  p.setDefaultTimeout(12000)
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
  await p.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin === origin) return route.continue()
    if (url.origin !== process.env.VITE_SUPABASE_URL) return route.abort()
    const req = route.request()
    if (url.pathname.endsWith('/verify')) {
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
      return route.fulfill({ json: session })
    }
    if (url.pathname.endsWith('/clinic_rpc')) {
      const { op, x } = req.postDataJSON()
      operations.push(x.action || op)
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
                    role: 'Cashier',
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
  await p.goto(origin + '/activate')
  await p.getByText(/Invalid or expired link/).waitFor()
  console.log(
    'Mock Auth invitation, recovery, fragment cleanup, sign-in, membership claim and centre selection passed',
  )
} finally {
  await browser.close()
  await server.close()
}
