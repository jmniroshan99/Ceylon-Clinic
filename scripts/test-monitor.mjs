import { reset, config } from './database.mjs'
import { call } from './caller.mjs'
import pg from 'pg'
import assert from 'node:assert/strict'

await reset('checks')
const db = new pg.Pool(config('checks'))
try {
  const {
    rows: [{ b, lake, from }],
  } = await db.query("select md5('lotus')::uuid b,md5('lake')::uuid lake,clinic.day()::text as \"from\"")
  const audit = (user, branch, view, x = {}) =>
    call(db, user, 'audit', branch, { view, from, to: from, ...x })
  const read = async (...args) => {
    const answer = await audit(...args)
    assert.equal(answer.error, null, JSON.stringify(answer).slice(0, 200))
    return answer.data
  }
  for (const user of ['cashier', 'pharmacy', 'patient', 'doctor', 'other'])
    for (const view of ['summary', 'activity', 'workers', 'scope', 'policy', 'resolve', 'reviews'])
      assert.ok((await audit(user, b, view)).error)
  assert.ok((await audit('admin', b, 'summary', { sites: [lake] })).error)
  assert.ok((await audit('admin', null, 'activity')).error)
  assert.equal((await read('owner', null, 'scope')).sites.length, 3)
  assert.equal((await read('admin', b, 'scope')).sites.length, 1)
  assert.equal((await read('admin', b, 'workers')).count, 6)
  await db.query(`update clinic.sale set at=clinic.midnight(clinic.day()),cash=500,other=1000,method='Card' where num=1;
 update clinic.sale set at=clinic.midnight(clinic.day()+1) where num between 2 and 9;
 update clinic.sale set reversed=now() where num=11;
 insert into clinic.journal(branch,actor,id,kind,shift,sale,amount,reason,accepted,decided)
 select branch,actor,gen_random_uuid(),'Partial refund',shift,id,100,'Test only',true,now() from clinic.sale where num=1`)
  const report = await read('owner', null, 'summary', { sites: [b] })
  const row = report.centres[0]
  assert.equal(report.centres.length, 1)
  assert.equal(row.bills, 1)
  assert.ok(row.working >= 1 && row.last_activity)
  assert.equal(row.gross, 1500)
  assert.equal(row.refunds, 1600)
  assert.equal(row.net, -100)
  assert.deepEqual(report.payments, { Cash: 500, Card: 1000 })
  assert.equal(row.profit, null)
  assert.equal((await read('admin', b, 'summary')).centres[0].net, row.net)
  await read('admin', b, 'policy', { policy: row.policy })
  await read('admin', b, 'resolve', { kind: 'low', decision: 'Acknowledged', note: 'Review today' })
  assert.equal((await read('owner', null, 'reviews', { sites: [b] }))[0].decision, 'Acknowledged')
  assert.deepEqual(await read('admin', lake, 'reviews'), [])
  await db.query(`insert into clinic.event(branch,actor,role,action,result,at,request)
 select md5('lotus')::uuid,md5('cashier')::uuid,'Cashier','hold_bill','ok',now(),gen_random_uuid() from generate_series(1,12000);
 analyze clinic.event`)
  const a = await read('owner', null, 'activity', { sites: [b], limit: 100, action: 'hold_bill' })
  assert.equal(a.length, 101)
  const next = await read('owner', null, 'activity', {
    sites: [b],
    limit: 100,
    action: 'hold_bill',
    cursor: { at: a[99].at, id: a[99].id },
  })
  assert.equal(next[0].id, a[100].id)
  assert.equal(next[0].employee, 'Amal Perera')
  assert.equal((await read('admin', b, 'activity', { request: a[0].request })).length, 1)
  const plan = (
    await db.query(
      'explain (analyze,buffers) select at,id from clinic.event where at<=now() order by at desc,id desc limit 26',
    )
  ).rows
  console.log(plan.map((r) => r['QUERY PLAN']).slice(0, 4))
  const count = async () =>
    Number(
      (await db.query("select count(*) from clinic.event where action='audit' and result='ok'")).rows[0]
        .count,
    )
  const initial = await count()
  await read('admin', b, 'activity')
  assert.equal(await count(), initial)
  console.log('Centre scope, split payment, refund dates, staff, reviews and 12k-event cursor checks passed')
} finally {
  await db.end()
}
