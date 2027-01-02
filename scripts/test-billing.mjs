import assert from 'node:assert/strict'
import { randomUUID as uuid } from 'node:crypto'
import pg from 'pg'
import { config, reset } from './database.mjs'
import { call } from './caller.mjs'
import { billingVerify } from './billing.mjs'
await reset('checks')
const db = new pg.Pool(config('checks'))
try {
  const { uid, branches } = (await call(db, 'cashier', 'session')).data
  const b = branches[0].id
  async function ok(role, op, x = {}) {
    const res = await call(db, role, op, b, x)
    assert.equal(res.error, null, role + ' ' + op + ' ' + res.error)
    return res.data
  }
  async function deny(role, op, x = {}) {
    assert.ok((await call(db, role, op, b, x)).error, op)
  }
  const stock = () => ok('cashier', 'stock')
  const otc = (await stock()).items.find((i) => i.barcode === '1001')
  const number = 'MED-004740'
  const req = { kind: 'stock', number }
  const ask = await ok('cashier', 'request_item', req)
  assert.equal((await ok('cashier', 'request_item', req)).id, ask.id)
  assert.equal((await ok('pharmacy', 'stock')).requests[0].number, number)
  assert.equal((await ok('till2', 'stock')).requests.length, 0)
  await deny('till2', 'finish_request', ask)
  await deny('patient', 'request_item', req)
  await ok('pharmacy', 'finish_request', ask)
  await ok('owner', 'catalogue', { number, hold: true })
  await deny('cashier', 'request_item', req)
  await ok('owner', 'catalogue', { number, hold: false })
  const buyer = (await ok('cashier', 'new_buyer', { label: 'Sample buyer' })).id
  const lines = [{ item: otc.id, name: otc.name, qty: 2, price: otc.price }]
  const hold = { id: uuid(), buyer, lines, waiting: [req] }
  await ok('cashier', 'hold_bill', hold)
  assert.equal((await stock()).items.find((i) => i.id === otc.id).stock, 10)
  assert.equal((await ok('till2', 'stock')).drafts.length, 0)
  await deny('till2', 'cancel_bill', { id: hold.id, revision: 1 })
  await ok('cashier', 'shift', { float: 100 })
  const sale = {
    id: uuid(),
    buyer,
    lines,
    cash: 151,
    method: 'Debit card',
    other: 100,
    confirmed: true,
    expected: 251,
    draft: hold.id,
    revision: 1,
  }
  await deny('cashier', 'checkout', { ...sale, confirmed: false })
  await deny('cashier', 'checkout', { ...sale, revision: 2 })
  assert.equal((await stock()).drafts.length, 1)
  const paid = await ok('cashier', 'checkout', sale)
  assert.equal(paid.receipt_info.customer, 'Sample buyer')
  assert.equal(paid.other, 100)
  assert.deepEqual(await ok('cashier', 'checkout', sale), paid)
  await deny('cashier', 'checkout', { ...sale, id: uuid() })
  assert.equal((await stock()).drafts.length, 0)
  const policy = await ok('admin', 'billing_policy')
  await deny('cashier', 'billing_policy')
  const restrict = { id: uid, role: 'Cashier', denied: ['Print', 'Create'] }
  await deny('cashier', 'permissions', restrict)
  await ok('admin', 'permissions', restrict)
  await deny('cashier', 'print')
  await deny('cashier', 'hold_bill', hold)
  await ok('admin', 'permissions', { ...restrict, denied: [] })
  const reception = policy.staff.find((m) => m.role === 'Receptionist')
  await deny('reception', 'stock')
  await ok('admin', 'permissions', { id: reception.uid, role: reception.role, denied: [], pay: true })
  const receptionStock = await ok('reception', 'stock')
  assert.ok(receptionStock.items.every((i) => i.service))
  await ok('reception', 'shift', { float: 0 })
  const cash = { id: uuid(), buyer, lines, cash: 251, method: 'Cash', other: 0, expected: 251 }
  await deny('reception', 'checkout', cash)
  const visit = (await ok('doctor', 'care')).visits.find((v) => !['Cancelled', 'No-show'].includes(v.status))
  const service = receptionStock.items[0]
  await ok('doctor', 'visit_details', {
    id: visit.id,
    lab: 'Synthetic lab',
    diagnosis: 'Synthetic',
    service: service.id,
  })
  assert.equal((await ok('reception', 'care')).extras[0].diagnosis, undefined)
  await ok('reception', 'checkout', {
    ...cash,
    id: uuid(),
    ticket: visit.id,
    lines: [{ item: service.id, qty: 1 }],
    expected: service.price,
    cash: service.price,
  })
  assert.equal((await ok('reception', 'stock')).tickets.length, 0)
  await ok('owner', 'plan', { plan: 'Pilot', credit: true })
  await ok('admin', 'till_settings', { footer: 'Thank you', methods: ['Cash', 'Customer credit'] })
  await deny('cashier', 'checkout', { ...sale, id: uuid(), draft: null })
  await deny('cashier', 'credit_limit', { id: buyer, cap: 300 })
  await ok('admin', 'credit_limit', { id: buyer, cap: 300 })
  const credit = { ...cash, id: uuid(), method: 'Customer credit', cash: 0, other: 251, confirmed: true }
  await ok('cashier', 'checkout', credit)
  await deny('cashier', 'checkout', { ...credit, id: uuid() })
  const collection = {
    id: uuid(),
    kind: 'Collection',
    amount: 100,
    sale: credit.id,
    reason: 'Payment',
    confirmed: true,
  }
  await ok('cashier', 'cash_entry', collection)
  await ok('cashier', 'cash_entry', collection)
  assert.equal((await stock()).buyers[0].debt, 151)
  await deny('cashier', 'cash_entry', { ...collection, id: uuid(), amount: 152 })
  await ok('cashier', 'checkout', cash)
  const search = { receipts: 'page', q: otc.barcode, analytics: true }
  const history = await ok('cashier', 'stock', search)
  for (const key of ['today', 'charts', 'staff', 'count']) assert.equal(key in history, false, key)
  assert.equal(history.sales.length, 3)
  assert.equal(history.hasMore, false)
  assert.ok(history.sales.every((s) => s.actor === uid))
  const pos = await stock()
  assert.deepEqual(pos.sales, [])
  assert.deepEqual(pos.journal, [])
  assert.ok(pos.recent_items.includes(otc.id) && pos.frequent_items.includes(otc.id))
  const list = await ok('admin', 'stock', search)
  assert.equal(list.count, 3)
  assert.ok(list.charts.staff['Amal Perera'] > 0)
  assert.ok(list.today.receipts > 0)
  assert.equal(list.charts.methods.Cash, 502)
  assert.equal(list.charts.methods['Debit card'], 100)
  assert.deepEqual((await ok('till2', 'stock', search)).sales, [])
  await deny('patient', 'stock', search)
  await deny('owner', 'stock', search)
  await deny('cashier', 'stock', { ...search, report: true })
  assert.equal((await ok('admin', 'stock', { ...search, payment: 'Split payment' })).count, 1)
  assert.equal((await ok('admin', 'stock', { ...search, state: 'Partially paid' })).count, 1)
  const report = await ok('admin', 'stock', { ...search, report: true, kind: 'Shift report' })
  assert.equal(report.rows.length, 3)
  assert.equal(report.shifts[0].expected, 602)
  assert.ok(!JSON.stringify(report.rows).includes('Sample buyer'))
  const page = await ok('cashier', 'stock', { ...search, size: 1, page: 1, sort: 'num', asc: true })
  assert.equal(page.sales.length, 1)
  assert.equal(page.hasMore, true)
  assert.equal(page.sales[0].id, credit.id)
  const partial = { id: uuid(), kind: 'Partial refund', amount: 20, sale: cash.id, reason: 'Adjustment' }
  await ok('cashier', 'cash_entry', partial)
  await deny('cashier', 'decide_cash', { id: partial.id, accept: true })
  await deny('cashier', 'close', { counted: 582 })
  await ok('admin', 'decide_cash', { id: partial.id, accept: true })
  await deny('cashier', 'refund', { id: cash.id })
  await ok('cashier', 'close', { counted: 582 })
  assert.deepEqual((await stock()).closed, [])
  assert.ok(
    (await ok('admin', 'stock', { receipts: 'journal' })).reconciliation.some(
      (s) => s.actor === uid && s.counted === 582,
    ),
  )
  const reports = await ok('admin', 'report', { from: '2000-01-01', to: '2099-01-01' })
  assert.equal(reports['Outstanding credit'][0].Outstanding, 151)
  assert.ok(reports['Cashier performance'].some((c) => c.Cashier === 'Amal Perera' && c.Refunded === 20))
  assert.ok(reports.Revenue.some((row) => row.Period === 'month'))
  const summary = await ok('owner', 'overview', { from: '2000-01-01', to: '2099-01-01' })
  assert.equal(summary.centres[0].breakdown['Debit card'], 100)
  assert.ok(Object.values((await db.query(billingVerify)).rows[0]).every(Boolean))
  await ok('cashier', 'shift', { float: 20 })
  const multi = { ...cash, id: uuid(), lines: [{ item: otc.id, qty: 3 }], cash: 400, expected: 376.5 }
  await ok('cashier', 'checkout', multi)
  const request = {
    id: uuid(),
    kind: 'Partial refund',
    amount: 125.5,
    sale: multi.id,
    reason: 'Damaged item',
    quantities: [1],
  }
  await deny('cashier', 'cash_entry', { ...request, amount: 1 })
  await deny('cashier', 'cash_entry', { ...request, quantities: [4] })
  await deny('cashier', 'cash_entry', { ...request, quantities: [-1] })
  await ok('cashier', 'cash_entry', request)
  await ok('cashier', 'cash_entry', request)
  await deny('cashier', 'cash_entry', { ...request, id: uuid() })
  assert.equal((await ok('cashier', 'stock', { ...search, state: 'Refund requested' })).sales.length, 1)
  await deny('cashier', 'decide_cash', { id: request.id, accept: true })
  await deny('other', 'decide_cash', { id: request.id, accept: true })
  await ok('admin', 'decide_cash', { id: request.id, accept: true })
  await deny('cashier', 'cash_entry', { ...request, id: uuid(), quantities: [3] })
  await deny('cashier', 'cash_entry', { ...request, id: uuid(), quantities: undefined })
  const updated = await ok('cashier', 'stock', { ...search, q: otc.item_no, state: 'Partially refunded' })
  assert.deepEqual(updated.sales.find((s) => s.id === multi.id).history[0].quantities, [1])
  await deny('cashier', 'stock', { receipts: 'journal' })
  assert.equal(
    (await ok('admin', 'stock', { receipts: 'journal' })).reconciliation.find(
      (s) => s.id === updated.sales.find((s) => s.id === multi.id).shift,
    ).expected,
    271,
  )
  assert.equal((await stock()).items.find((i) => i.id === otc.id).stock, 1)
  await ok('cashier', 'refund', { id: paid.id, reason: 'Billing error' })
  await deny('cashier', 'reverse', { id: paid.id })
  const waiting = (await ok('admin', 'stock', { ...search, state: 'Refund requested' })).sales.find(
    (s) => s.id === paid.id,
  )
  assert.equal(waiting.refunded, 0)
  const decline = { id: paid.id, kind: 'Full refund', requested_at: waiting.requested_at, accept: false }
  await deny('cashier', 'decide_cash', decline)
  await deny('other', 'decide_cash', decline)
  await ok('admin', 'decide_cash', decline)
  const declined = (await ok('cashier', 'stock', search)).sales.find((s) => s.id === paid.id)
  assert.equal(declined.requested, false)
  assert.equal(declined.refund_rejections[0].reason, 'Billing error')
  await deny('admin', 'reverse', { id: paid.id })
  await ok('cashier', 'refund', { id: paid.id, reason: 'Billing error' })
  await deny('admin', 'decide_cash', decline)
  await deny('admin', 'reverse', { id: paid.id, requested_at: decline.requested_at })
  await ok('admin', 'reverse', { id: paid.id })
  const reversed = (await ok('cashier', 'stock', { ...search, state: 'Reversed' })).sales[0]
  assert.equal(reversed.refund_reason, 'Billing error')
  assert.equal(reversed.refunded, 251)
  assert.equal((await stock()).items.find((i) => i.id === otc.id).stock, 1)
  console.log(
    'Billing, requests, held bill isolation, revisions, split tender, credit, journal, service charges and permissions passed',
  )
} finally {
  await db.end()
}
