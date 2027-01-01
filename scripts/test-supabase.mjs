import { stockInstall, stockVerify } from './admin-stock.mjs'
import { billingInstall, billingVerify } from './billing.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { config, reset } from './database.mjs'
import { installer } from './supabase-setup.mjs'
import { medicineParts } from './medicines.mjs'
import { installInventory, verifyInventory } from './inventory.mjs'
import { checkProject, projectSettings } from './supabase-config.mjs'

const env = {
  VITE_SUPABASE_URL: 'https://ceylon-test.supabase.co/',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
}
assert.throws(() => projectSettings({}), /Set VITE/)
assert.throws(() => projectSettings({ ...env, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_test' }), /public/)
assert.throws(
  () => projectSettings({ ...env, VITE_SUPABASE_URL: 'https://supabase.com/dashboard' }),
  /Project URL/,
)
await checkProject(env, async (url, opts) => {
  assert.equal(url, 'https://ceylon-test.supabase.co/rest/v1/rpc/centre_info')
  assert.equal(opts.headers.apikey, env.VITE_SUPABASE_PUBLISHABLE_KEY)
  assert.equal(opts.redirect, 'error')
  return Response.json(null)
})
for (const status of [401, 403, 404, 503])
  await assert.rejects(checkProject(env, async () => new Response(null, { status })))

await reset('setup_test')
const db = new pg.Client(config('setup_test'))
await db.connect()
try {
  await db.query(readFileSync('scripts/local.sql', 'utf8'))
  const sql = installer()
  await db.query(sql)
  await assert.rejects(db.query(sql), /already exists/)
  await db.query('rollback')
  const [first, last] = medicineParts()
  await assert.rejects(db.query(installInventory), /Complete 04/)
  assert.ok(Buffer.byteLength(sql) < 850000)
  await assert.rejects(db.query(last), /Run 04-medicines.sql first/)
  await assert.rejects(db.query(first.replace('M018518', 'X018518')), /Incomplete medicine data/)
  for (const part of [first.replaceAll('\n', '\r\n'), first]) {
    const result = await db.query(part)
    assert.equal(result.at(-1).rows[0].entries, '3324')
  }
  await assert.rejects(db.query(last.replace('WARFAGEN 5', 'BROKEN')), /Incomplete medicine data/)
  assert.equal((await db.query('select count(*) from clinic.nmra_medicine')).rows[0].count, '3324')
  for (const part of [last, first, last]) {
    const result = await db.query(part)
    if (part === last)
      assert.deepEqual(result.at(-1).rows[0], {
        entries: '6647',
        registration_numbers: '6635',
        review_only: '188',
      })
  }
  console.log('Split SQL Editor import, out-of-order protection, integrity checks and safe retries passed')
  const owner = randomUUID()
  await db.query(installInventory)
  await db.query(installInventory)
  assert.ok(Object.values((await db.query(verifyInventory)).rows[0]).every(Boolean))
  await db.query(billingInstall)
  await db.query(billingInstall)
  assert.ok(Object.values((await db.query(billingVerify)).rows[0]).every(Boolean))
  await db.query(stockInstall)
  await db.query(stockInstall)
  assert.ok(Object.values((await db.query(stockVerify)).rows[0]).every(Boolean))
  const template = readFileSync('scripts/supabase/02-owner.sql', 'utf8')
  await assert.rejects(db.query(template), /No owner assigned/)
  await assert.rejects(
    db.query(template.replace('REPLACE_WITH_OWNER_USER_UUID', 'wrong-id')),
    /No owner assigned/,
  )
  assert.equal((await db.query('select count(*) from clinic.owner_account')).rows[0].count, '0')
  const bootstrap = template.replace('REPLACE_WITH_OWNER_USER_UUID', owner)
  await assert.rejects(db.query(bootstrap), /verify this Auth user/)
  await db.query('insert into auth.users(id,email) values($1,$2)', [owner, 'owner@example.invalid'])
  await db.query(bootstrap)
  await assert.rejects(db.query(bootstrap), /already exists/)
  const { rows } = await db.query(readFileSync('scripts/supabase/03-verify.sql', 'utf8'))
  for (const [key, value] of Object.entries(rows[0])) assert.equal(value, true, key)
  console.log(
    'Dashboard SQL install, duplicate protection, owner bootstrap, grants and mocked public connection passed',
  )
} finally {
  await db.end()
}
