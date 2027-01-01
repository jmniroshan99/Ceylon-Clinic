import assert from 'node:assert/strict'
import pg from 'pg'
import { config, reset } from './database.mjs'
import { call } from './caller.mjs'
import { phoneFlow } from '../supabase/functions/_shared/phone.ts'
await reset('checks')
const db = new pg.Pool(config('checks'))
const session = (await call(db, 'patient', 'session')).data
const branch = session.branches[0].id
const phone = '+94771234567'
for (const name of ['patient', 'second'])
  assert.ok((await call(db, name, 'profile', branch, { name, phone })).data)
const env = { SMS_FREE_CAP: '3', OTP_SECRET: crypto.randomUUID() }
const gate = async (a) =>
  (
    await db.query('select public.phone_gate($1,$2,$3,$4,$5,$6,$7,$8) ok', [
      a.action,
      a.u,
      a.b,
      a.k,
      a.recipient,
      a.network,
      a.digest,
      a.cap,
    ])
  ).rows[0].ok
let challenge, code
const start = () =>
  phoneFlow({ action: 'request', branch, phone }, session.uid, '::1', env, gate, (k, v) => {
    challenge = k
    code = v
  })
const verify = (v = code) =>
  phoneFlow({ action: 'check', branch, phone, challenge, code: v }, session.uid, '::1', env, gate, () => {})
await start()
await assert.rejects(start())
for (let i = 0; i < 5; i++) await assert.rejects(verify(code === '000000' ? '111111' : '000000'))
await assert.rejects(verify())
const age = () => db.query("update clinic.challenge set at=at-interval '6 minutes'")
await age()
await start()
await age()
await assert.rejects(verify())
await start()
assert.equal(
  (await Promise.allSettled([verify(), verify()])).filter((r) => r.status === 'fulfilled').length,
  1,
)
await assert.rejects(verify())
assert.equal((await call(db, 'second', 'care', branch)).data.people[0].verified, false)
assert.equal((await call(db, 'patient', 'care', branch)).data.people[0].verified, true)
await age()
await call(db, 'patient', 'profile', branch, { name: 'Test', phone: '+94771234568' })
assert.equal((await call(db, 'patient', 'care', branch)).data.people[0].verified, false)
assert.equal(
  await gate({
    action: 'request',
    u: session.uid,
    b: branch,
    k: crypto.randomUUID(),
    recipient: '+94771234568',
    network: 'test',
    digest: 'test',
    cap: 3,
  }),
  false,
)
await db.end()
console.log('Phone limits, expiry, replay, shared phone, concurrent consumption and number change passed')
