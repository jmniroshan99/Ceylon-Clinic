import { reset, config } from './database.mjs'
import { call } from './caller.mjs'
import pg from 'pg'
import assert from 'node:assert/strict'
await reset('checks')
const db = new pg.Pool(config('checks'))
const ask = (...args) => call(db, ...args)
const { data } = await ask('admin', 'session')
assert.equal(data.branches.length, 2)
const b = data.branches.find((z) => z.slug === 'lotus').id
const dates = { from: '2000-01-01', to: '2099-12-31' }
const sales = (await ask('admin', 'report', b, dates)).data
assert.ok(sales.Revenue.some((row) => row.Period === 'day' && row.Total > 0))
const lake = data.branches.find((z) => z.slug === 'lake').id
assert.equal((await ask('admin', 'report', lake, dates)).data.Revenue, null)
assert.equal((await ask('admin', 'report', b, dates, 'aal1')).error, 'MFA required')
for (const user of ['cashier', 'other'])
  assert.equal((await ask(user, 'report', b, dates)).error, 'Access denied')
assert.equal((await ask('owner', 'session', null, {}, 'aal1')).error, 'MFA required')
assert.equal((await ask('admin', 'audit', b, {}, 'aal1')).error, 'MFA required')
assert.equal((await ask('other', 'audit', b)).error, 'Access denied')
assert.equal((await ask('cashier', 'staff', b, { role: 'Admin' })).error, 'Access denied')
assert.equal((await ask('owner', 'care', b)).error, 'Access denied')
const result = await ask('owner', 'create', null, {
  name: 'North',
  slug: 'north',
  mode: 'Pharmacy',
  email: 'newadmin@example.invalid',
  district: 'Jaffna',
})
assert.ok(result.data.id)
assert.equal((await ask('newadmin', 'session')).data.branches[0].id, result.data.id)
await ask('owner', 'status', b, { active: false, reason: 'Maintenance' })
assert.equal((await ask('admin', 'audit', b)).error, 'Access denied')
await ask('owner', 'status', b, { active: true, reason: 'Restored' })
assert.ok((await ask('admin', 'audit', b)).data.length)
const c = await db.connect()
await c.query('set role authenticated')
for (const sql of [
  'select * from clinic.member',
  'select * from clinic.nmra_medicine',
  'delete from clinic.event',
  'select * from storage.objects',
])
  await assert.rejects(c.query(sql), /permission denied/, sql)
c.release()
await db.end()
console.log('Access, MFA, onboarding, suspension and audit tests passed')
