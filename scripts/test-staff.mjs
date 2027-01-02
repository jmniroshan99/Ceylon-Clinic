import { reset, config } from './database.mjs'
import { call } from './caller.mjs'
import pg from 'pg'
import assert from 'node:assert/strict'

await reset('checks')
const db = new pg.Pool(config('checks'))
const ask = (user, b, x, aal = 'aal2') => call(db, user, 'staff', b, x, aal)
const ok = async (...args) => {
  const answer = await ask(...args)
  assert.equal(answer.error, null, JSON.stringify(answer))
  return answer.data
}
const deny = async (...args) => assert.ok((await ask(...args)).error)
const sales = async () => (await db.query('select count(*),sum(total) from clinic.sale')).rows[0]
try {
  const before = await sales()
  const branches = (await call(db, 'admin', 'session')).data.branches
  const b = branches.find((x) => x.slug === 'lotus').id,
    lake = branches.find((x) => x.slug === 'lake').id
  const directory = { action: 'directory', size: 100 }
  const add = {
    action: 'add',
    role: 'Cashier',
    label: 'New staff',
    email: ' SPARE@EXAMPLE.INVALID ',
    mobile: '077 123 4567',
  }
  const admin = { ...add, email: 'newadmin@example.invalid', role: 'Admin' }
  await deny('admin', b, admin)
  await deny('cashier', b, admin)
  await deny('admin', b, add, 'aal1')
  await deny('other', b, directory)
  await deny('admin', b, { ...add, email: 'owner@example.invalid' })
  await deny('admin', b, { ...add, email: 'patient@example.invalid' })
  const first = (await ok('owner', b, directory)).rows[0]
  await deny('owner', b, { action: 'suspend', id: first.id })
  await ok('owner', null, { ...admin, centres: [b, lake] })
  assert.equal((await call(db, 'newadmin', 'session')).data.branches.length, 2)
  const extra = (await ok('owner', b, { ...directory, q: 'newadmin' })).rows[0]
  await deny('admin', b, { action: 'remove', id: extra.id })
  await ok('owner', b, { action: 'suspend', id: extra.id })
  assert.deepEqual(
    (await call(db, 'newadmin', 'session')).data.branches.map((d) => d.id),
    [lake],
  )
  await ok('owner', b, { action: 'restore', id: extra.id })
  const both = await Promise.all([ask('admin', b, add), ask('admin', b, add)])
  assert.equal(both.filter((x) => !x.error).length, 1)
  const member = (await ok('admin', b, { ...directory, q: 'spare' })).rows[0]
  assert.equal(member.mobile, '+94771234567')
  await deny('admin', lake, { action: 'profile', id: member.id })
  await deny('admin', b, { ...admin, action: 'edit', id: member.id })
  await ok('admin', b, { ...add, action: 'edit', role: 'Doctor', id: member.id, notes: 'Synthetic' })
  assert.equal((await ok('admin', b, { action: 'profile', id: member.id })).profile.notes, 'Synthetic')
  await ok('admin', b, { action: 'remove', id: member.id })
  assert.equal((await call(db, 'spare', 'session')).data.branches.length, 0)
  await ok('admin', b, { action: 'restore', id: member.id })
  assert.equal((await call(db, 'spare', 'session')).data.branches[0].role, 'Doctor')
  await db.query(
    "insert into auth.users(id,email) select gen_random_uuid(),'worker'||n||'@example.invalid' from generate_series(1,100) n",
  )
  for (let n = 1; n <= 100; n++) await ok('admin', b, { ...add, email: 'worker' + n + '@example.invalid' })
  const page = await ok('admin', b, { ...directory, q: 'worker' })
  assert.equal(new Set(page.rows.map((r) => r.code)).size, 100)
  assert.equal((await ok('admin', b, { ...directory, q: 'worker', start: 90, size: 25 })).rows.length, 10)
  const invitation = await ok('admin', b, { ...add, email: 'invite@example.invalid' })
  assert.equal(invitation.delivery, 'invite')
  await deny('admin', b, { action: 'resend', id: invitation.id })
  await db.query(
    "insert into auth.users(id,email,email_confirmed_at) values(gen_random_uuid(),'invite@example.invalid',null)",
  )
  await ok('invite', null, { action: 'claim' })
  assert.equal((await call(db, 'invite', 'session')).data.branches.length, 0)
  await db.query("update auth.users set email_confirmed_at=now() where email='invite@example.invalid'")
  await ok('invite', null, { action: 'claim' })
  await ok('invite', null, { action: 'claim' })
  assert.equal((await call(db, 'invite', 'session')).data.branches[0].role, 'Cashier')
  const created = await call(db, 'owner', 'create', null, {
    ...admin,
    slug: 'test-centre',
    name: 'New centre',
    mode: 'Pharmacy',
    district: 'Kandy',
    email: 'first@example.invalid',
  })
  assert.equal(created.data?.delivery, 'invite', JSON.stringify(created))
  assert.equal((await ok('owner', created.data.id, directory)).pending, 1)
  const signup = { action: 'add', method: 'temporary', username: ' JM.Cash ', label: 'JM', role: 'Cashier' }
  const sites = (await ok('owner', null, directory)).centres
  assert.equal(sites.find((c) => c.id === b).slug, 'lotus')
  await deny('admin', b, { ...signup, username: 'bad..name' })
  await deny('admin', b, { ...signup, email: 'other@example.invalid' })
  await deny('admin', b, { ...add, email: 'jm.cash@lake.staff.invalid' })
  await deny('cashier', b, signup)
  await deny('admin', b, signup, 'aal1')
  await deny('admin', b, { ...signup, centres: [lake] })
  const attempts = await Promise.all([ask('admin', b, signup), ask('admin', b, signup)])
  const successful = attempts.filter((item) => !item.error)
  assert.equal(successful.length, 1, JSON.stringify(attempts))
  assert.equal(successful[0].data.recipient, 'jm.cash@lotus.staff.invalid')
  assert.equal((await ok('admin', lake, signup)).recipient, 'jm.cash@lake.staff.invalid')
  await ok('admin', b, { action: 'remove', id: successful[0].data.id })
  await deny('admin', b, signup)
  await db.query("insert into auth.users(id,email) values(gen_random_uuid(),'taken@lotus.staff.invalid')")
  await deny('admin', b, { ...signup, username: 'taken' })
  const multi = await ok('owner', null, { ...signup, username: 'lead', role: 'Admin', centres: [lake, b] })
  assert.equal(multi.recipient, 'lead@lake.staff.invalid')
  for (const site of [b, lake])
    assert.equal((await ok('owner', site, { ...directory, q: multi.recipient })).count, 1)
  assert.deepEqual(await sales(), before)
  console.log(
    '100 staff, pagination, MFA, directory scope, invitations, role boundaries, last admin and historical totals passed',
  )
} finally {
  await db.end()
}
