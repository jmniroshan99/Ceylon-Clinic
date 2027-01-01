import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { config, reset } from './database.mjs'
import { call } from './caller.mjs'
import { prepareMedicines } from './medicines.mjs'
await reset('checks')
const db = new pg.Pool(config('checks'))
try {
  const b = (await call(db, 'cashier', 'session')).data.branches[0].id
  const ask = (user, op, x = {}, branch = b) => call(db, user, op, branch, x)
  const ok = async (...args) => {
    const out = await ask(...args)
    assert.equal(out.error, null, args[1] + ' ' + out.error)
    return out.data
  }
  const deny = async (...args) => assert.ok((await ask(...args)).error, args[1])
  prepareMedicines()
  const entries = JSON.parse(readFileSync('src/nmra.generated.json', 'utf8')).entries
  const codes = (await db.query('select item_no,id from clinic.nmra_medicine order by item_no')).rows
  assert.deepEqual(
    codes,
    entries.map((e) => ({ item_no: e.number, id: '2026-12-16:' + e.rows[0] })),
  )
  const sample = {
    name: 'Synthetic gauze',
    category: 'SUR',
    price: 3,
    strip: 10,
    box: 10,
    unit: 'Piece',
    active: true,
  }
  const items = await Promise.all([0, 1, 2].map(() => ok('admin', 'product', sample)))
  const stock = () => ok('pharmacy', 'stock')
  const products = (await stock()).items.filter((i) => items.some((k) => k.id === i.id))
  assert.equal(new Set(products.map((i) => i.item_no)).size, 3)
  const [a, c] = products
  assert.equal(a.stock, 0)
  assert.match(a.item_no, /^SUR-\d{6}$/)
  await deny('cashier', 'product', sample)
  await deny('other', 'product', sample)
  await deny('admin', 'product', { ...sample, nmra_id: '2026-12-16:76', strength: '250 mg' })
  const med = await ok('admin', 'product', { ...sample, nmra_id: '2026-12-16:4169', strength: '500 mg' })
  assert.equal(
    (await stock()).items.find((i) => i.id === med.id).item_no,
    codes.find((i) => i.id.endsWith(':4169')).item_no,
  )
  await ok('admin', 'product', { ...sample, id: a.id, name: 'Renamed gauze' })
  assert.equal((await stock()).items.find((i) => i.id === a.id).item_no, a.item_no)
  await ok('admin', 'supplier', { name: 'Demo supplier' })
  const supplier = (await stock()).suppliers[0].id
  const po = await ok('pharmacy', 'order', {
    supplier,
    description: 'Test approval',
    lines: [{ item: a.id, qty: 500 }],
  })
  await deny('pharmacy', 'approve_order', { id: po.id })
  await ok('admin', 'approve_order', { id: po.id })
  const orders = await ok(
    'owner',
    'platform_stock',
    { view: 'Purchase orders', from: '2020-01-01', to: '2040-01-01' },
    null,
  )
  assert.ok(orders.some((v) => v.number === a.item_no && v.Status === 'Approved'))
  const line = {
    item: a.id,
    lot: 'BOX',
    expiry: '2040-05-01',
    boxes: 5,
    strips: 0,
    pieces: 0,
    bonus: 0,
    discount: 10,
    amount: 510,
    checked: true,
    unit: 'Piece',
    box: 10,
    strip: 10,
    price: 3,
  }
  const doc = {
    kind: 'GRN',
    state: 'Draft',
    inventory_request: randomUUID(),
    payload: {
      supplier,
      invoice: '1000',
      invoice_date: '2025-01-01',
      received_date: '2025-01-02',
      method: 'Credit',
      paid: 0,
      lines: [line, { ...line, item: c.id, lot: 'EXTRA', bonus: 10 }],
    },
  }
  await deny('admin', 'document', doc)
  const attachment = 'data:image/png;base64,VEVTVA=='
  const d = await ok('pharmacy', 'document', {
    ...doc,
    payload: { ...doc.payload, attachment, attached: true },
  })
  assert.deepEqual(await ok('pharmacy', 'document', doc), d)
  const submit = { ...doc, id: d.id, state: 'Pending', inventory_request: randomUUID() }
  await ok('pharmacy', 'document', submit)
  assert.equal((await ok('pharmacy', 'invoice_file', { id: d.id })).attachment, attachment)
  await deny('cashier', 'invoice_file', { id: d.id })
  assert.equal((await stock()).items.find((i) => i.id === a.id).stock, 0)
  await ok('pharmacy', 'approve_document', { id: d.id })
  await deny('pharmacy', 'approve_document', { id: d.id })
  const ready = await stock()
  assert.equal(ready.documents[0].payload.outstanding, 1000)
  assert.equal(ready.items.find((i) => i.id === a.id).stock, 500)
  assert.equal(ready.items.find((i) => i.id === c.id).stock, 510)
  const lot = ready.batches.find((v) => v.item === a.id)
  await ok('cashier', 'shift', { float: 0 })
  const sale = {
    id: randomUUID(),
    lines: [{ item: a.id, qty: 25 }],
    cash: 75,
    expected: 75,
    other: 0,
    method: 'Cash',
  }
  await ok('cashier', 'checkout', sale)
  assert.equal((await stock()).items.find((i) => i.id === a.id).stock, 475)
  const snapshot = await stock()
  assert.equal(snapshot.inventory_sales.find((v) => v.id === sale.id).lines[0].qty, 25)
  assert.equal(snapshot.inventory_sales.find((v) => v.id === sale.id).lines[0].approval, undefined)
  assert.equal(snapshot.sales.length, 0)
  await deny('admin', 'product', { ...sample, id: a.id, strip: 2 })
  await deny('admin', 'product', { ...sample, id: a.id, ceiling: 8 })
  await deny('pharmacy', 'product', { ...sample, id: a.id, price: 5 })
  const sealed = await ok('admin', 'product', { ...sample, sealed: true })
  const newInvoice = (invoice, lot) => ({
    ...doc,
    inventory_request: randomUUID(),
    state: 'Completed',
    payload: { ...doc.payload, invoice, lines: [{ ...line, item: sealed.id, lot }] },
  })
  await ok('pharmacy', 'document', newInvoice('2001', 'FIRST'))
  const reverse = await ok('pharmacy', 'document', newInvoice('2002', 'SECOND'))
  await ok('pharmacy', 'reverse_grn', { id: reverse.id, reason: 'Synthetic correction' })
  await deny('pharmacy', 'reverse_grn', { id: reverse.id, reason: 'Duplicate' })
  await deny('cashier', 'checkout', { ...sale, id: randomUUID(), lines: [{ item: sealed.id, qty: 25 }] })
  await ok('cashier', 'checkout', {
    ...sale,
    id: randomUUID(),
    cash: 300,
    expected: 300,
    lines: [{ item: sealed.id, qty: 100 }],
  })
  assert.equal((await stock()).items.find((i) => i.id === sealed.id).stock, 400)
  await deny('pharmacy', 'reverse_grn', { id: d.id, reason: 'Already sold' })
  const count = await ok('pharmacy', 'document', {
    kind: 'Count',
    state: 'Completed',
    payload: { batch: lot.id, qty: 460, expected: 475, reason: 'Physical count' },
  })
  await deny('pharmacy', 'approve_document', { id: count.id })
  await ok('admin', 'approve_document', { id: count.id })
  assert.equal((await stock()).items.find((i) => i.id === a.id).stock, 460)
  await ok('pharmacy', 'document', {
    kind: 'Quarantine',
    state: 'Completed',
    payload: { batch: lot.id, expected: 460, reason: 'Quality review' },
  })
  await deny('cashier', 'checkout', { ...sale, id: randomUUID() })
  assert.equal((await stock()).items.find((i) => i.id === a.id).stock, 0)
  const filter = { from: '2020-01-01', to: '2040-01-01' }
  await deny('admin', 'platform_stock', filter)
  const totals = await ok('owner', 'platform_stock', filter, null)
  assert.equal(totals.find((i) => i.number === a.item_no).held, 460)
  assert.equal((await ok('owner', 'platform_stock', { id: a.id })).item_no, a.item_no)
  assert.ok(
    (await ok('owner', 'platform_stock', { ...filter, view: 'movements' }, null)).some(
      (v) => v.number === a.item_no,
    ),
  )
  const create = { ...sample, inventory_request: randomUUID() }
  assert.deepEqual(await ok('owner', 'product', create), await ok('owner', 'product', create))
  await deny('admin', 'shift', { float: 0 })
  await deny('pharmacy', 'shift', { float: 0 })
  const settings = {
    sellAdmin: true,
    sellPharmacy: true,
    pricePharmacy: true,
    approvePharmacy: true,
    discount: 0,
    tax: 0,
    warning: 90,
    header: 'Test',
    hours: 'Test',
  }
  await deny('pharmacy', 'settings', settings)
  await ok('admin', 'settings', settings)
  await ok('admin', 'shift', { float: 0 })
  await ok('pharmacy', 'shift', { float: 0 })
  await ok('pharmacy', 'product', { ...sample, id: a.id, price: 5 })
  await ok('pharmacy', 'checkout', { ...sale, id: randomUUID(), lines: [{ item: c.id, qty: 25 }] })
  const adj = await ok('pharmacy', 'document', {
    kind: 'Adjustment',
    state: 'Completed',
    payload: {
      batch: snapshot.batches.find((v) => v.item === c.id).id,
      qty: -1,
      expected: 485,
      reason: 'Test count',
    },
  })
  await deny('pharmacy', 'approve_document', { id: adj.id })
  await ok('admin', 'reject_document', { id: adj.id })
  assert.equal((await ok('cashier', 'stock')).movements, undefined)
  assert.ok((await ok('admin', 'audit')).some((row) => row.action === 'approve_document'))
  const fresh = entries.find((e) => e.number === 'MED-004163')
  const quick = {
    quick: true,
    checked: true,
    nmra_id: '2026-12-16:' + fresh.rows[0],
    strength: '500 mg',
    unit: 'Tablet',
    qty: 24,
    lot: 'ADM-1',
    expiry: '2040-10-31',
    cost: 3,
    price: 5,
    inventory_request: randomUUID(),
  }
  assert.equal((await ok('admin', 'stock')).admin_stock, true)
  for (const role of ['cashier', 'patient', 'owner', 'reception', 'doctor', 'other'])
    await deny(role, 'receive', quick)
  await deny('admin', 'receive', { ...quick, checked: false })
  await deny('admin', 'receive', { ...quick, qty: -1 })
  await deny('admin', 'receive', { ...quick, expiry: '2000-01-01' })
  await deny('admin', 'receive', { ...quick, nmra_id: 'missing' })
  await deny('admin', 'receive', { ...quick, ceiling: 4 })
  assert.equal(
    (await stock()).items.some((i) => i.nmra_id === quick.nmra_id),
    false,
  )
  const first = await ok('admin', 'receive', { ...quick, rx: false })
  assert.equal(first.stock, 24)
  assert.equal(first.number, fresh.number)
  assert.deepEqual(await ok('admin', 'receive', { ...quick, rx: false }), first)
  await deny('admin', 'receive', { ...quick, qty: 50 })
  const restock = { ...quick, lot: 'ADM-2', item: first.item, qty: 6, inventory_request: randomUUID() }
  await deny('admin', 'receive', { ...restock, lot: 'adm-1' })
  await deny('admin', 'receive', { ...restock, price: 1 })
  await deny('admin', 'receive', { ...restock, unit: 'Box' })
  await deny('admin', 'receive', { ...restock, item: randomUUID() })
  await deny('admin', 'receive', { ...restock, item: undefined })
  await deny('admin', 'receive', { ...restock, item: sealed.id, unit: sealed.unit, price: sealed.price })
  await ok('owner', 'catalogue', { number: fresh.number, hold: true })
  await deny('admin', 'receive', restock)
  await ok('owner', 'catalogue', { number: fresh.number, hold: false })
  const second = await ok('admin', 'receive', restock)
  assert.equal(second.stock, 30)
  const visible = (await ok('cashier', 'stock')).items.find((i) => i.id === first.item)
  assert.equal(visible.rx, false)
  assert.equal(visible.stock, 30)
  assert.equal(visible.barcode, fresh.number)
  const direct = { ...sale, id: randomUUID(), lines: [{ item: first.item, qty: 2 }], cash: 10, expected: 10 }
  await ok('owner', 'catalogue', { number: fresh.number, hold: true })
  await deny('cashier', 'checkout', direct)
  await ok('owner', 'catalogue', { number: fresh.number, hold: false })
  assert.equal((await ok('cashier', 'checkout', direct)).total, 10)
  assert.equal((await stock()).items.find((i) => i.id === first.item).stock, 28)
  const restricted = await ok('admin', 'receive', {
    ...quick,
    inventory_request: randomUUID(),
    nmra_id: '2026-12-16:4745',
    rx: false,
    schedule: 'I',
  })
  assert.equal((await stock()).items.find((i) => i.id === restricted.item).rx, true)
  await deny('cashier', 'checkout', {
    ...direct,
    id: randomUUID(),
    lines: [{ item: restricted.item, qty: 2 }],
  })
  assert.equal(
    (await stock()).movements.find((v) => v.batch === second.id && v.reason === 'Received').reference,
    second.reference,
  )
  assert.ok(
    (await ok('admin', 'audit')).some(
      (e) => e.action === 'receive' && e.role === 'Admin' && e.entity === second.id,
    ),
  )
  await assert.rejects(db.query('update clinic.move set qty=0'), /Permanent stock movement/)
  console.log(
    'Inventory numbering, zero stock, approvals, multi-line GRN, units, count, quarantine, ownership and ledger passed',
  )
} finally {
  await db.end()
}
