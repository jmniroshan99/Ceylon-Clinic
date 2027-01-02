import { schema, parts, preview, verify } from './retail.mjs'
import { stockInstall, stockVerify } from './admin-stock.mjs'
import { paymentInstall, paymentVerify } from './cashier-payment.mjs'
import { cashierInstall, cashierVerify } from './cashier-bill.mjs'
import { billingInstall, billingVerify } from './billing.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { config, reset } from './database.mjs'
import {
  installer,
  receiptInstall,
  cashierHistoryInstall,
  performanceInstall,
  staffInstall,
  usernameInstall,
  monitorInstall,
} from './supabase-setup.mjs'
import { medicineParts } from './medicines.mjs'
import { installInventory, verifyInventory } from './inventory.mjs'
import { checkProject, projectSettings } from './supabase-config.mjs'

const env = {
  VITE_SUPABASE_URL: 'https://ceylon-test.supabase.co/',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
}
assert.throws(() => projectSettings({}), /Set VITE/)
assert.throws(() => projectSettings({ ...env, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_test' }), /public/)
assert.throws(
  () => projectSettings({ ...env, VITE_SUPABASE_URL: 'https://supabase.com/dashboard' }),
  /Project URL/,
)
await checkProject(env, async (url, opts) => {
  assert.equal(url, 'https://ceylon-test.supabase.co/rest/v1/rpc/centre_info')
  assert.equal(opts.headers.apikey, env.VITE_SUPABASE_PUBLISHABLE_KEY)
  assert.equal(opts.redirect, 'error')
  return Response.json(null)
})
for (const status of [401, 403, 404, 503])
  await assert.rejects(checkProject(env, async () => new Response(null, { status })))

await reset('setup_test')
const db = new pg.Client(config('setup_test'))
await db.connect()
try {
  await db.query(readFileSync('scripts/local.sql', 'utf8'))
  const sql = installer()
  await db.query(sql)
  await assert.rejects(db.query(sql), /already exists/)
  await db.query('rollback')
  const [first, last] = medicineParts()
  await assert.rejects(db.query(installInventory), /Complete 04/)
  assert.ok(Buffer.byteLength(sql) < 850000)
  await assert.rejects(db.query(last), /Run 04-medicines.sql first/)
  await assert.rejects(db.query(first.replace('M018518', 'X018518')), /Incomplete medicine data/)
  for (const part of [first.replaceAll('\n', '\r\n'), first]) {
    const result = await db.query(part)
    assert.equal(result.at(-1).rows[0].entries, '3324')
  }
  await assert.rejects(db.query(last.replace('WARFAGEN 5', 'BROKEN')), /Incomplete medicine data/)
  assert.equal((await db.query('select count(*) from clinic.nmra_medicine')).rows[0].count, '3324')
  for (const part of [last, first, last]) {
    const result = await db.query(part)
    if (part === last)
      assert.deepEqual(result.at(-1).rows[0], {
        entries: '6647',
        registration_numbers: '6635',
        review_only: '188',
      })
  }
  console.log('Split SQL Editor import, out-of-order protection, integrity checks and safe retries passed')
  const owner = randomUUID()
  await db.query(installInventory)
  await db.query(installInventory)
  assert.ok(Object.values((await db.query(verifyInventory)).rows[0]).every(Boolean))
  await db.query(billingInstall)
  await db.query(billingInstall)
  assert.ok(Object.values((await db.query(billingVerify)).rows[0]).every(Boolean))
  await db.query(stockInstall)
  await db.query(stockInstall)
  assert.ok(Object.values((await db.query(stockVerify)).rows[0]).every(Boolean))
  // Reproduce pre-upgrade stock and an outstanding review using the previous receipt function.
  await db.query('begin')
  await db.query(readFileSync('scripts/fixtures.sql', 'utf8'))
  for (const code of ['MED-004163', 'MED-004070', 'MED-004740', 'MED-004164']) {
    await db.query(
      `select clinic.trade('receive',md5('lotus')::uuid,
       jsonb_build_object('quick',true,'checked',true,'inventory_request',gen_random_uuid(),
        'lot','FIRST','qty',10,'expiry','2040-01-01','price',5,'cost',2,'strength','Pilot',
        'unit','Piece','nmra_id',id),'Admin',md5('admin')::uuid,'Combined')
       from clinic.nmra_medicine where item_no=$1`,
      [code],
    )
  }
  await db.query(`insert into clinic.event(branch,entity,role,action,result)
    select branch,id,'Pharmacist','product','ok' from clinic.item where item_no='MED-004164';
    insert into clinic.till_request(branch,actor,kind,number)
    select branch,md5('cashier')::uuid,'review',item_no from clinic.item where item_no in ('MED-004163','MED-004740')`)
  await db.query(cashierInstall)
  await db.query(cashierInstall)
  assert.equal((await db.query(cashierVerify)).rows[0].products_updated, '2')
  assert.deepEqual(
    (
      await db.query(`select i.item_no, i.rx, a.qty from clinic.item i join clinic.batch a on a.branch=i.branch and a.item=i.id
    where a.lot='FIRST' order by i.item_no`)
    ).rows.map((v) => [v.item_no, v.rx, v.qty]),
    [
      ['MED-004070', false, 10],
      ['MED-004163', false, 10],
      ['MED-004164', true, 10],
      ['MED-004740', true, 10],
    ],
  )
  assert.deepEqual((await db.query('select number from clinic.till_request where completed is null')).rows, [
    { number: 'MED-004740' },
  ])
  await db.query('rollback')
  await db.query(paymentInstall)
  await db.query(paymentInstall)
  assert.ok(Object.values((await db.query(paymentVerify)).rows[0]).every(Boolean))
  await db.query(cashierInstall)
  await db.query(cashierInstall)
  assert.deepEqual((await db.query(cashierVerify)).rows[0], {
    installed: true,
    private_functions: true,
    products_updated: '0',
  })
  await db.query(receiptInstall())
  await db.query(receiptInstall())
  await db.query(cashierHistoryInstall())
  await db.query(cashierHistoryInstall())
  await db.query(performanceInstall())
  await db.query(performanceInstall())
  await db.query(staffInstall())
  await db.query(staffInstall())
  await db.query(usernameInstall())
  await db.query(usernameInstall())
  await db.query(monitorInstall())
  await db.query(monitorInstall())
  await db.query(schema())
  await db.query(schema())
  const chunks = parts()
  const pending = async () =>
    Object.fromEntries((await db.query(preview())).rows.map((r) => [r.decision, Number(r.rows)]))
  assert.equal((await pending()).Insert, 1685)
  await assert.rejects(db.query(chunks[0].replace('Seven seas', 'Altered')), /Corrupt part/)
  await assert.rejects(db.query(chunks[1]), /previous part/)
  await db.query(chunks[0])
  for (const chunk of chunks) await db.query(chunk)
  assert.equal((await pending()).Skip, 1685)
  for (const [key, valid] of Object.entries((await db.query(verify())).rows[0]))
    assert.equal(valid, true, key)
  assert.equal(
    (
      await db.query(
        "select has_function_privilege('authenticated','clinic.receipts(uuid,jsonb,text,uuid)','execute') as exposed",
      )
    ).rows[0].exposed,
    false,
  )
  const template = readFileSync('scripts/supabase/02-owner.sql', 'utf8')
  await assert.rejects(db.query(template), /No owner assigned/)
  await assert.rejects(
    db.query(template.replace('REPLACE_WITH_OWNER_USER_UUID', 'wrong-id')),
    /No owner assigned/,
  )
  assert.equal((await db.query('select count(*) from clinic.owner_account')).rows[0].count, '0')
  const bootstrap = template.replace('REPLACE_WITH_OWNER_USER_UUID', owner)
  await assert.rejects(db.query(bootstrap), /verify this Auth user/)
  await db.query('insert into auth.users(id,email) values($1,$2)', [owner, 'owner@example.invalid'])
  await db.query(bootstrap)
  await assert.rejects(db.query(bootstrap), /already exists/)
  for (const file of ['03-verify.sql', '18-verify-audit.sql']) {
    const { rows } = await db.query(readFileSync('scripts/supabase/' + file, 'utf8'))
    for (const [key, value] of Object.entries(rows[0])) assert.equal(value, true, key)
  }
  console.log(
    'Dashboard SQL install, duplicate protection, owner bootstrap, grants and mocked public connection passed',
  )
} finally {
  await db.end()
}
