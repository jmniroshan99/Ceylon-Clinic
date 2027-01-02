import { config, reset } from './database.mjs'
import { call } from './caller.mjs'
import assert from 'node:assert/strict'
import pg from 'pg'
import { randomUUID } from 'node:crypto'
await reset('checks')
const db = new pg.Pool(config('checks'))
let b = null
async function ok(role, op, x = {}) {
  const res = await call(db, role, op, b, x)
  assert.equal(res.error, null, role + ' ' + op + ' ' + res.error)
  return res.data
}
const deny = async (role, op, x = {}) => assert.ok((await call(db, role, op, b, x)).error, op)
b = (await ok('cashier', 'session')).branches[0].id
const stock = () => ok('cashier', 'stock')
const items = async () => (await stock()).items
const [otc, rx] = await Promise.all(
  ['1001', '1002'].map(async (c) => (await items()).find((i) => i.barcode === c)),
)
assert.equal(otc.stock, 10)
assert.equal(otc.cost, undefined)
for (const role of ['cashier', 'till2']) await ok(role, 'shift', { float: 0 })
const cart = (qty, item = otc, approval) => ({
  id: randomUUID(),
  expected: qty * item.price,
  lines: [{ item: item.id, qty, approval }],
  cash: 5000,
  other: 0,
  method: 'Cash',
})
const request = { ...cart(3), cash: 500 }
const sale = await ok('cashier', 'checkout', request)
assert.equal(sale.total, 376.5)
assert.equal(sale.tendered - sale.cash, 123.5)
assert.deepEqual(await ok('cashier', 'checkout', request), sale)
assert.equal((await items()).find((i) => i.id === otc.id).stock, 7)
await deny('cashier', 'checkout', cart(8))
await deny('cashier', 'checkout', cart(1, rx))
await ok('cashier', 'checkout', cart(6))
const results = await Promise.all(['cashier', 'till2'].map((user) => call(db, user, 'checkout', b, cart(1))))
assert.equal(results.filter((v) => !v.error).length, 1)
await ok('cashier', 'refund', { id: sale.id })
await deny('cashier', 'reverse', { id: sale.id })
await ok('admin', 'reverse', { id: sale.id })
assert.ok((await ok('admin', 'stock')).batches.some((v) => v.state === 'Quarantine' && v.qty === 3))
console.log('Checkout, retry, contention, reversal and quarantine passed')
for (const user of ['admin', 'cashier', 'owner', 'other']) await deny(user, 'care')
const visit = (await ok('patient', 'care')).visits[0]
await ok('doctor', 'visit', { id: visit.id, status: 'In consultation' })
const med = await ok('doctor', 'sign', {
  id: visit.id,
  item: rx.id,
  qty: 10,
  dose: 'synthetic',
  frequency: 'test',
  route: 'test',
  duration: 'test',
  instructions: 'test',
})
assert.equal((await ok('patient', 'care')).rx.length, 0)
await ok('doctor', 'release', { id: visit.id, notes: 'private', summary: 'public' })
const patient = await ok('patient', 'care')
assert.equal(patient.rx.length, 1)
assert.ok(!JSON.stringify(patient).includes('private'))
assert.equal((await ok('second', 'care')).rx.length, 0)
await deny('cashier', 'approve', { id: med.id, qty: 4 })
const fill = await ok('pharmacy', 'approve', { id: med.id, qty: 4 })
await deny('pharmacy', 'approve', { id: med.id, qty: 7 })
await deny('pharmacy', 'handover', fill)
await ok('cashier', 'checkout', cart(4, rx, fill.id))
await deny('cashier', 'checkout', cart(4, rx, fill.id))
await ok('pharmacy', 'handover', fill)
await deny('pharmacy', 'handover', fill)
assert.equal((await items()).find((i) => i.id === rx.id).stock, 20)
assert.equal((await ok('patient', 'care')).receipts.length, 1)
assert.equal((await ok('second', 'care')).receipts.length, 0)
assert.ok((await stock()).cashier_payment)
await ok('cashier', 'close', { counted: 0 })
const prepaid = {
  ...cart(3, rx),
  reserve: true,
  opening: 100,
  cash: 0,
  other: 135,
  method: 'LankaQR',
  confirmed: true,
}
await deny('cashier', 'checkout', { ...prepaid, confirmed: false })
await deny('cashier', 'checkout', { ...prepaid, opening: -1 })
await deny('cashier', 'checkout', { ...prepaid, method: 'Unknown' })
assert.equal((await stock()).shifts.length, 0)
const recorded = await ok('cashier', 'checkout', prepaid)
assert.equal(recorded.lines[0].reserved, true)
assert.equal((await stock()).shifts[0].float, 100)
assert.deepEqual(await ok('cashier', 'checkout', prepaid), recorded)
assert.equal((await items()).find((i) => i.id === rx.id).stock, 17)
assert.equal((await ok('pharmacy', 'care')).reservations[0].sale, recorded.id)
const link = { id: med.id, qty: 3, verified: true, confirm: true, paid_sale: recorded.id }
await deny('cashier', 'approve', link)
await deny('pharmacy', 'approve', { ...link, verified: false })
await deny('pharmacy', 'approve', { ...link, qty: 2 })
const linked = await ok('pharmacy', 'approve', link)
await deny('pharmacy', 'approve', link)
await deny('cashier', 'handover', linked)
await ok('pharmacy', 'handover', linked)
assert.equal((await ok('pharmacy', 'care')).reservations.length, 0)
assert.equal((await items()).find((i) => i.id === rx.id).stock, 17)
const voided = await ok('cashier', 'checkout', { ...prepaid, id: randomUUID() })
await ok('cashier', 'refund', { id: voided.id })
await ok('admin', 'reverse', { id: voided.id })
await deny('pharmacy', 'approve', { ...link, paid_sale: voided.id })
const day = (await db.query('select clinic.day()::text d')).rows[0].d
assert.ok((await ok('admin', 'report', { from: day, to: day })).Payments.length)
assert.ok((await ok('admin', 'audit')).some((e) => e.action === 'checkout' && e.result === 'failed'))
b = null
assert.equal((await ok('owner', 'overview')).centres.length, 3)
console.log('Clinical permissions, signing, release, partial fill, handover, reports and audit passed')
const drift = await db.query(
  "select count(*) from clinic.event where fields && array['password','code','token','otp','secret'] or reason like '%private%'",
)
assert.equal(drift.rows[0].count, '0')
assert.equal(
  (await db.query("select clinic.day('2027-01-01 18:30:00+00'::timestamptz)::text d")).rows[0].d,
  '2027-01-02',
)
await db.end()
