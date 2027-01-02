import { reset, config } from './database.mjs'
import { call } from './caller.mjs'
import { schema, parts, verify, entries } from './retail.mjs'
import pg from 'pg'
import assert from 'node:assert/strict'
import { randomUUID as uid } from 'node:crypto'
await reset('checks')
const db = new pg.Pool(config('checks'))
try {
  const q = async (sql, params) => (await db.query(sql, params)).rows
  const [dest, b] = (await call(db, 'pharmacy', 'session')).data.branches.map((s) => s.id)
  const site = (await call(db, 'cashier', 'session')).data.branches[0].id
  assert.equal(site, b)
  const run = (name, x, branch = name === 'owner' ? null : b) => call(db, name, 'retail', branch, x)
  const good = async (p) => {
    const res = await p
    assert.equal(res.error, null, JSON.stringify(res))
    return res.data
  }
  const bad = async (p) => assert.ok((await p).error)
  const retail = (...args) => good(run(...args))
  const count = () =>
    q(
      'select (select count(*) from clinic.nmra_medicine) med,(select count(*) from clinic.retail_ref) refs,(select count(*) from clinic.item) products,(select sum(qty) from clinic.batch) stock',
    )
  const before = await count()
  await db.query(schema())
  for (const part of parts()) await db.query(part)
  assert.deepEqual(await count(), before)
  assert.equal(+before[0].med, 6647)
  assert.equal(+before[0].refs, entries().length)
  for (const [key, value] of Object.entries((await q(verify()))[0])) assert.ok(value, key)
  const date = (await q('select clinic.day()::text today,(clinic.day()+180)::text later'))[0]
  const wheel = 'TPL-MANUAL-WHEELCHAIR',
    diapers = 'TPL-ADULT-DIAPERS',
    service = 'TPL-BLOOD-PRESSURE-CHECK'
  const approve = (code, classification = 'General', decision = 'Released') => ({
    action: 'review',
    decision,
    code,
    classification,
    evidence: 'Synthetic pack review',
    expiry: date.later,
  })
  const supply = (code, extra = {}) => ({
    action: 'receive',
    code,
    price: 10,
    cost: 6,
    unit: 'Packet',
    count: 1,
    factor: 12,
    tracking: 'Lot',
    lot: 'A1',
    expiry: date.later,
    variant: 'Large',
    checked: true,
    request: uid(),
    ...extra,
  })
  await bad(run('admin', approve(wheel)))
  await bad(run('admin', supply(diapers)))
  await bad(run('cashier', { action: 'report', from: date.today, to: date.today }))
  await bad(run('admin', { action: 'list' }, null))
  await retail('owner', approve(diapers))
  await retail('owner', approve(wheel, 'Device'))
  await bad(run('cashier', supply(diapers)))
  await bad(run('admin', supply(diapers, { expiry: null })))
  await bad(run('admin', supply(diapers, { barcode: '1234567890123' })))
  await retail('cashier', { action: 'request', code: diapers })
  const packs = supply(diapers)
  const p = await retail('admin', packs)
  assert.equal(p.stock, 12)
  assert.deepEqual(await retail('admin', packs), p)
  await bad(run('admin', { ...packs, count: 2 }))
  await bad(run('admin', supply(diapers, { undated: true, expiry: null, variant: 'Small' })))
  await bad(run('admin', supply(diapers, { unit: 'Box', price: 20, factor: 4 }), dest))
  const p2 = await retail('admin', supply(diapers, { price: 20, factor: 4 }), dest)
  assert.notEqual(p2.item, p.item)
  await bad(run('other', { action: 'list' }, b))
  await bad(run('cashier', { action: 'list' }, dest))
  const batch = (await q('select id from clinic.batch where item=$1', [p2.item]))[0].id
  await bad(
    call(db, 'pharmacy', 'transfer', dest, { id: batch, dest: b, qty: 1, reason: 'Synthetic transfer' }),
  )

  const serial = supply(wheel, {
    serial: 'TEST-A',
    tracking: 'Serial',
    unit: 'Piece',
    undated: true,
    expiry: null,
    factor: 1,
    lot: '',
  })
  const w = await retail('admin', serial)
  assert.equal(w.stock, 1)
  await bad(run('admin', { ...serial, request: uid() }))
  const basket = (item, qty) => ({
    id: uid(),
    opening: 0,
    lines: [{ item, qty, price: 10 }],
    cash: qty * 10,
    other: 0,
    method: 'Cash',
    expected: qty * 10,
  })
  const sale = { ...basket(p.item, 2), cash: 10, other: 10, method: 'Card', confirmed: true }
  const paid = await good(call(db, 'cashier', 'checkout', b, sale))
  assert.equal(paid.total, 20)
  assert.deepEqual(await good(call(db, 'cashier', 'checkout', b, sale)), paid)
  assert.equal((await q('select clinic.available($1,$2) stock', [b, p.item]))[0].stock, 10)
  await retail(
    'pharmacy',
    { action: 'transfer', batch, dest: b, qty: 1, code: diapers, request: uid(), checked: true },
    dest,
  )
  assert.equal((await q('select clinic.available($1,$2) stock', [dest, p2.item]))[0].stock, 3)
  await retail('owner', approve(wheel, 'Device', 'Held'))
  assert.ok((await good(call(db, 'cashier', 'stock', b, { view: 'pos' }))).blocked.includes(w.number))
  await bad(call(db, 'cashier', 'checkout', b, basket(w.item, 1)))
  await retail('owner', approve(wheel, 'Device'))
  const two = await Promise.all(
    ['cashier', 'till2'].map((name) => call(db, name, 'checkout', b, basket(w.item, 1))),
  )
  assert.equal(two.filter((s) => !s.error).length, 1, JSON.stringify(two))
  assert.equal((await q('select clinic.available($1,$2) stock', [b, w.item]))[0].stock, 0)
  const staff = (await retail('admin', { action: 'list', category: 'SRV' })).team[0]
  const setup = {
    action: 'service',
    code: service,
    practitioner: staff.uid,
    evidence: 'Synthetic approval',
    active: true,
    checked: true,
    price: 10,
    request: uid(),
  }
  await bad(run('admin', setup))
  await retail('owner', approve(service, 'Service'))
  await bad(run('pharmacy', setup))
  const svc = await retail('admin', setup)
  const perform = { action: 'perform', code: service, request: uid(), checked: true }
  await bad(run('cashier', perform))
  await bad(run('admin', perform))
  await retail('pharmacy', perform)
  await good(call(db, 'cashier', 'checkout', b, basket(svc.id, 1)))
  assert.equal((await q('select * from clinic.batch where item=$1', [svc.id])).length, 0)
  await retail('admin', { ...setup, request: uid(), price: 0 })
  assert.equal((await retail('pharmacy', { ...perform, request: uid() })).fee, 0)
  await bad(call(db, 'cashier', 'checkout', b, basket(svc.id, 1)))
  const result = await retail('admin', {
    action: 'report',
    category: 'PER',
    from: date.today,
    to: date.today,
  })
  assert.equal(result.rows.find((a) => a.item_no === p.number).profit, 8)
  const refund = {
    id: uid(),
    kind: 'Partial refund',
    amount: 10,
    sale: paid.id,
    reason: 'Synthetic pack',
    quantities: [1],
  }
  await bad(call(db, 'cashier', 'cash_entry', b, refund))
  refund.sale = (await good(call(db, 'cashier', 'checkout', b, basket(p.item, 2)))).id
  await good(call(db, 'cashier', 'cash_entry', b, refund))
  await bad(call(db, 'cashier', 'decide_cash', b, { id: refund.id, accept: true }))
  await good(call(db, 'admin', 'decide_cash', b, { id: refund.id, accept: true }))
  const byCategory = await retail('owner', {
    action: 'report',
    site: b,
    category: 'PER',
    from: date.today,
    to: date.today,
  })
  assert.equal(byCategory.rows.find((r) => r.item_no === p.number).refunds, 10)
  await retail('admin', {
    action: 'revise',
    code: diapers,
    item: p.item,
    price: 11,
    checked: true,
    request: uid(),
  })
  assert.equal((await q('select price::int from clinic.item where id=$1', [p2.item]))[0].price, 20)
  const strips = await retail('owner', { action: 'list', query: 'Wellion' })
  assert.ok(strips.rows.filter((a) => a.attrs.compatible).length >= 2)
  const strip = strips.rows.find((s) => s.attrs.compatible && !s.attrs.conflict)
  await retail('owner', { ...approve(strip.code, 'Device'), expiry: date.today })
  const test = await retail('admin', supply(strip.code))
  await good(call(db, 'pharmacy', 'recall', b, { id: test.id }))
  await bad(call(db, 'cashier', 'checkout', b, basket(test.item, 1)))
  assert.ok((await q("select count(*)::int n from clinic.event where action like 'Retail %'"))[0].n > 10)
  await q(
    "insert into clinic.retail_ref(code,category,family,label,unit,source,attrs,keywords,release,fingerprint) select 'TEST-'||i,'GEN','Test','Synthetic '||i,'Piece','Template','{}','synthetic '||i,'test','test' from generate_series(1,15000) i",
  )
  await q('analyze clinic.retail_ref')
  const plan = await q("explain (analyze,buffers) select code from clinic.retail_ref where code='TEST-15000'")
  assert.match(JSON.stringify(plan), /Index/)
  const tic = performance.now()
  const page = await retail('owner', { action: 'list', query: 'synthetic' })
  const bytes = Buffer.byteLength(JSON.stringify(page))
  assert.equal(page.rows.length, 21)
  assert.ok(bytes < 20000)
  console.log(
    'Retail lookup over 16,685 records',
    plan[0],
    bytes,
    'bytes',
    Math.round(performance.now() - tic),
    'ms',
  )
  await q("delete from clinic.retail_ref where release='test'")
  console.log(
    'Retail catalogue, secure review, serials, sealed packs, concurrent tills, split tender and services passed',
    before,
  )
} finally {
  await db.end()
}
