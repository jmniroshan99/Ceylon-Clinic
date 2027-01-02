// Opt-in local benchmark. reset() verifies the project's pg data directory.
import pg from 'pg'
import { config, reset } from './database.mjs'
import { call } from './caller.mjs'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const name = 'performance'
await reset(name)
const pool = new pg.Pool(config(name))
try {
  const b = (await pool.query("select id from clinic.branch where slug='lotus'")).rows[0].id
  await pool.query(`
insert into clinic.item(branch,barcode,name,generic,price,item_no,category)
 select md5('lotus')::uuid,'L'||n,'Lab medicine '||n,'Test generic '||n,10,'LAB-'||lpad(n::text,6,'0'),'MED' from generate_series(1,10000) n;
insert into clinic.batch(branch,item,lot,expiry,qty,cost)
 select branch,id,'PERF',clinic.day()+150,100,5 from clinic.item where item_no like 'LAB-%';
insert into clinic.sale(branch,id,actor,shift,num,at,lines,total,cash,other,method,tendered,reduction,tax)
 select branch,gen_random_uuid(),case when n%10=0 then actor else md5('till2')::uuid end,shift,n+1000,
 (clinic.day()+time '12:00' - (n%365)*interval '1 day') at time zone 'Asia/Colombo',lines,total,cash,other,method,tendered,reduction,tax
 from (select * from clinic.sale limit 1) orig cross join generate_series(1,100000) n;
analyze clinic.sale;analyze clinic.item;analyze clinic.batch;`)
  const {
    rows: [{ from, to }],
  } = await pool.query('select (clinic.day()-6)::text as "from",clinic.day()::text as "to"')
  const metrics = {}
  for (const [key, role, op, x] of [
    ['week', 'admin', 'report', { from, to, kind: 'Centre sales', group: 'Daily' }],
    ['year', 'admin', 'report', { from: '2000-01-01', to, kind: 'Centre sales', group: 'Monthly' }],
    ['dashboard', 'admin', 'overview', { from, to }],
    ['till', 'cashier', 'stock', { view: 'pos' }],
  ]) {
    const times = []
    for (let i = 0; i < 3; i++) {
      const start = performance.now()
      const result = await call(pool, role, op, b, x)
      times.push(Math.round(performance.now() - start))
      assert.ok(!result.error, result.error)
      if (i === 0) {
        metrics[key] = { bytes: Buffer.byteLength(JSON.stringify(result.data)), times }
        if (key === 'week')
          assert.equal(
            result.data.Revenue.filter((v) => v.Period === 'day').reduce((n, v) => n + Number(v.Receipts), 0),
            41 + Math.floor(100000 / 365) * 7 + 6,
          )
      }
    }
    console.log(key, metrics[key])
  }
  const initial = await call(pool, 'cashier', 'stock', b, { view: 'pos' })
  if (initial.data.moreItems) {
    assert.ok(initial.data.items.length <= 65)
    const lookup = await call(pool, 'cashier', 'stock', b, { view: 'lookup', query: 'L9999' })
    assert.equal(lookup.data.items.length, 1)
    assert.equal(lookup.data.items[0].stock, 100)
    const first = (await call(pool, 'admin', 'report', b, { from, to, kind: 'Payments', page: true })).data
      .Payments
    assert.equal(first.length, 101)
    const { at, num } = first[99]
    const next = (
      await call(pool, 'admin', 'report', b, { from, to, kind: 'Payments', page: true, cursor: { at, num } })
    ).data.Payments
    assert.deepEqual(first[100], next[0])
    const bulk = await call(pool, 'admin', 'report', b, {
      from: '2000-01-01',
      to,
      kind: 'Payments',
      page: true,
      chunk: 'export',
    })
    assert.equal(bulk.data.Payments.length, 2001)
    const inventory = (await call(pool, 'admin', 'stock', b, { view: 'inventory' })).data
    assert.equal(inventory.sales.length, 0)
    assert.ok(inventory.items.length >= 10000)
    const stats = await call(pool, 'admin', 'stock', b, { view: 'metrics', from, to })
    assert.equal(stats.error, null)
  }
  for (const [key, where] of [
    ['old', 'clinic.day(at) between clinic.day()-6 and clinic.day()'],
    [
      'range',
      "at >= ((clinic.day()-6)::timestamp at time zone 'Asia/Colombo') and at<((clinic.day()+1)::timestamp at time zone 'Asia/Colombo')",
    ],
  ]) {
    const plan = await pool.query(
      'explain (analyze,buffers) select sum(total) from clinic.sale where branch=$1 and ' + where,
      [b],
    )
    metrics[key] = plan.rows.map((r) => r['QUERY PLAN'])
    console.log(key, metrics[key].join('\n'))
  }
  writeFileSync('.local/performance.json', JSON.stringify(metrics, null, 2))
} finally {
  await pool.end()
}
