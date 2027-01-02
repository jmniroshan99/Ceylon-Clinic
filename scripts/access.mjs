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
// Distinct report types and role boundaries must hold for the compact reads too.
for (const group of ['Daily', 'Weekly', 'Monthly', 'Cashier']) {
  const result = (await ask('admin', 'report', b, { ...dates, kind: 'Centre sales', group })).data
  const key = group === 'Cashier' ? 'Cashier performance' : 'Revenue'
  assert.deepEqual(Object.keys(result).sort(), [key, 'Summary'].sort())
  assert.equal(result.Summary[0].Receipts, 67)
  assert.equal(result.Summary[0].Total, 100500)
  assert.equal(
    result[key].reduce((n, row) => n + row.Receipts, 0),
    67,
  )
}
for (const kind of [
  'Payments',
  'Revenue',
  'Cash journal',
  'Inventory',
  'Stock movements',
  'Shifts',
  'Purchases',
  'Dispensing',
  'Appointments',
  'Outstanding credit',
  'Cashier performance',
]) {
  const result = (await ask('admin', 'report', b, { ...dates, kind })).data
  const canonical = (rows) => (rows ?? []).map((v) => JSON.stringify(v)).sort()
  assert.deepEqual(canonical(result[kind]), canonical(sales[kind]), kind)
  if (kind !== 'Payments') assert.equal(result.Payments, undefined)
}
const health = { view: 'health' }
assert.ok((await ask('owner', 'overview', null, health)).data.tables.some((row) => row.name === 'sale'))
assert.equal((await ask('owner', 'overview', null, health, 'aal1')).error, 'MFA required')
for (const user of ['admin', 'cashier', 'other']) assert.ok((await ask(user, 'overview', b, health)).error)
for (const view of ['inventory', 'orders', 'metrics', 'ledger']) {
  const res = await ask('admin', 'stock', b, { view, ...dates })
  assert.equal(res.error, null)
  if (view === 'inventory' || view === 'orders') assert.deepEqual(res.data.sales, [])
  if (view === 'ledger') assert.ok(res.data.movements.length)
}
const pos = (await ask('cashier', 'stock', b, { view: 'pos' })).data
assert.deepEqual(pos.sales, [])
assert.ok(pos.items.every((i) => !('supplier' in i) && !('details' in i)))
assert.ok((await ask('other', 'stock', b, { view: 'lookup', query: '1001' })).error)
const register = (await ask('cashier', 'stock', b, { view: 'register', query: '' })).data
assert.equal(register.entries.length, 25)
assert.equal(register.total, 6647)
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
