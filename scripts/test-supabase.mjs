import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { config, reset } from './database.mjs'
import { installer } from './supabase-setup.mjs'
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
  const owner = randomUUID()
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
