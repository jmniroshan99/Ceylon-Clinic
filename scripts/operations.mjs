import pg from 'pg'
import assert from 'node:assert/strict'
import { call } from './caller.mjs'
import { config, reset } from './database.mjs'
await reset('checks')
const db = new pg.Pool(config('checks'))
const offices = (await call(db, 'admin', 'session')).data.branches
const b = offices.find((v) => v.slug === 'lotus').id
const lake = offices.find((v) => v.slug === 'lake').id
async function ok(who, op, x = {}, id = b) {
  const z = await call(db, who, op, id, x)
  assert.equal(z.error, null, op + ' ' + z.error)
  return z.data
}
await ok('owner', 'site', { host: 'test.invalid', enabled: true })
assert.equal(
  (await db.query("select public.centre_info('lotus','test.invalid')->>'slug' s")).rows[0].s,
  'lotus',
)
assert.equal((await db.query("select public.centre_info('fern','test.invalid') s")).rows[0].s, null)
await ok('cashier', 'session', { host: 'test.invalid', build: 'abc123' }, null)
assert.equal((await ok('owner', 'overview')).centres[0].sites[0].version, 'abc123')
assert.ok((await call(db, 'cashier', 'export', b)).error)
await ok('admin', 'supplier', { name: 'Test supplies' })
const supplier = (await ok('admin', 'stock')).suppliers[0].id
await ok('pharmacy', 'order', { supplier, description: 'Synthetic' })
const purchase = (await ok('pharmacy', 'stock')).orders[0].id
await ok('admin', 'approve_order', { id: purchase })
const sample = {
  name: 'Sterile pad',
  barcode: '2000',
  lot: 'Expired',
  expiry: '2020-01-01',
  price: 10,
  cost: 1,
  packs: 2,
  units: 5,
  purchase,
  rx: false,
}
await ok('pharmacy', 'receive', {
  items: [
    sample,
    { ...sample, lot: 'First', expiry: '2040-01-01' },
    { ...sample, lot: 'Last', expiry: '2041-01-01' },
  ],
})
const get = () => ok('pharmacy', 'stock')
let s = await get()
assert.equal(s.orders[0].received, true)
const byLot = (lot) => s.batches.find((v) => v.lot === lot)
const item = byLot('Expired').item
assert.equal(s.items.find((v) => v.id === item).stock, 20)
await ok('cashier', 'shift', { float: 100 })
await ok('admin', 'settings', { discount: 10, tax: 5, warning: 90, header: 'Test', hours: 'Demo' })
await ok('cashier', 'checkout', {
  id: crypto.randomUUID(),
  lines: [{ item, qty: 2 }],
  expected: 18.9,
  cash: 10,
  other: 10,
  method: 'LankaQR',
  confirmed: true,
  discount: true,
})
s = await get()
assert.equal(byLot('First').qty, 8)
assert.equal(byLot('Expired').qty, 10)
await ok('pharmacy', 'transfer', { id: byLot('First').id, dest: lake, reason: 'Restock', qty: 3 })
assert.equal((await ok('pharmacy', 'stock', {}, lake)).items[0].stock, 3)
await ok('pharmacy', 'recall', { id: byLot('Last').id })
assert.ok(
  (await call(db, 'pharmacy', 'adjust', b, { id: byLot('First').id, qty: -2, reason: 'Count' })).error,
)
const adjustment = await ok('pharmacy', 'document', {
  kind: 'Adjustment',
  state: 'Pending',
  payload: { batch: byLot('First').id, expected: 5, qty: -2, reason: 'Count' },
})
await ok('admin', 'approve_document', { id: adjustment.id })
assert.equal((await get()).items.find((v) => v.id === item).stock, 3)
await ok('cashier', 'close', { counted: 108.9 })
const a = await ok('reception', 'register', { name: 'Demo patient' })
await ok('reception', 'link', { id: a.id, email: 'spare@example.invalid', checked: true })
const d = (await ok('spare', 'care')).doctors[0].id
const x = { at: new Date(Math.ceil((Date.now() + 3600000) / 900000) * 900000).toISOString(), doctor: d }
await ok('spare', 'book', x)
assert.ok((await call(db, 'second', 'book', b, x)).error)
const visits = (await ok('spare', 'care')).visits
assert.equal(visits.length, 1)
assert.ok((await call(db, 'second', 'visit', b, { id: visits[0].id, status: 'Cancelled' })).error)
await ok('spare', 'visit', { id: visits[0].id, status: 'Cancelled' })
const register = (await db.query('select * from clinic.nmra_medicine')).rows
assert.equal(register.length, 6647)
assert.equal(register.filter((m) => m.flags.length).length, 188)
assert.equal(new Set(register.flatMap((m) => m.source_rows)).size, 6653)
const med = register.find((m) => m.reg_no === 'M014248')
const shipment = {
  ...sample,
  barcode: 'REFERENCE-TEST',
  lot: 'Synthetic',
  expiry: '2040-01-01',
  purchase: null,
  nmra_id: med.id,
  generic: med.generic,
  name: med.brand + ' · ' + med.reg_no,
  strength: '500 mg',
  form: med.form,
  rx: true,
}
const rejected = async (patch, who = 'pharmacy') => {
  const out = await call(db, who, 'receive', b, { items: [{ ...shipment, ...patch }] })
  assert.ok(out.error)
  return out.error
}
await rejected({}, 'admin')
assert.equal(await rejected({ rx: false }), 'Prescription check required')
assert.equal(await rejected({ form: 'Wrong' }), 'Catalogue conflict')
assert.equal(
  await rejected({ nmra_id: register.find((m) => m.flags.includes('brand')).id }),
  'Registration needs review',
)
assert.equal(await rejected({ nmra_id: 'missing' }), 'Registration needs review')
assert.ok(!(await get()).items.some((i) => i.barcode === shipment.barcode))
const newBatch = await ok('pharmacy', 'receive', { items: [shipment] })
assert.equal((await get()).items.find((i) => i.barcode === shipment.barcode).nmra_id, med.id)
assert.equal(await rejected({ lot: 'second', strength: 'other' }), 'Catalogue conflict')
await ok('pharmacy', 'transfer', { id: newBatch.id, dest: lake, reason: 'Restock', qty: 2 })
assert.equal((await ok('pharmacy', 'stock', {}, lake)).items.find((i) => i.nmra_id === med.id).stock, 2)
console.log('NMRA totals, pharmacist checks, reference integrity and transfer passed')
await db.end()
console.log(
  'Site mapping, FEFO, purchasing, splitting, transfers, counts, recall, linking and booking passed',
)
