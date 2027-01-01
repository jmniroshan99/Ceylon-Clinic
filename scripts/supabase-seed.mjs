// Only for a fresh, disposable local Supabase stack.
import { createClient } from '@supabase/supabase-js'
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import pg from 'pg'
const key = process.env.LOCAL_SERVICE_ROLE_KEY
if (!key) throw Error('Set LOCAL_SERVICE_ROLE_KEY from your local supabase status')
const db = new pg.Client({
  user: 'postgres',
  host: '127.0.0.1',
  port: 54322,
  password: process.env.LOCAL_POSTGRES_PASSWORD || 'postgres',
  database: 'postgres',
})
const api = createClient('http://127.0.0.1:54321', key, { auth: { persistSession: false } })
await db.connect()
try {
  if ((await db.query('select 1 from auth.users limit 1')).rowCount)
    throw Error('Use only a fresh empty local stack')
  const fixture = readFileSync('scripts/fixtures.sql', 'utf8')
  let sql = fixture.slice(fixture.indexOf('insert into clinic.owner_account'))
  const names = fixture.split('unnest(array[')[1].split(']')[0].replaceAll("'", '').split(',')
  const accounts = {}
  for (const name of names) {
    const email = name + '@example.invalid'
    const password = randomBytes(24).toString('base64url')
    const { data, error } = await api.auth.admin.createUser({ email, password, email_confirm: true })
    if (error) throw error
    accounts[email] = password
    sql = sql.replaceAll("md5('" + name + "')::uuid", "'" + data.user.id + "'::uuid")
  }
  const lookup = await db.query(
    'select jsonb_object_agg(split_part(email,chr(64),1),id) users from auth.users',
  )
  sql = sql.replace('md5(n)::uuid', "('" + JSON.stringify(lookup.rows[0].users) + "'::jsonb->>n)::uuid")
  mkdirSync('.local', { recursive: true })
  writeFileSync('.local/supabase-logins.json', JSON.stringify(accounts, null, 2), { mode: 0o600, flag: 'wx' })
  await db.query(sql)
  console.log('Local logins stored in .local/supabase-logins.json. Keep private.')
} finally {
  await db.end()
}
