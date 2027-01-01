import pg from 'pg'
import { phoneFlow } from '../supabase/functions/_shared/phone.ts'
import { randomUUID, randomBytes } from 'node:crypto'
import { config, reset } from './database.mjs'
import { call } from './caller.mjs'
export function pilot() {
  const db = new pg.Pool(config(process.env.CLINIC_E2E ? 'browser' : 'pilot'))
  const sessions = new Map(),
    secret = randomBytes(32).toString('hex'),
    inbox = new Map()
  return {
    name: 'synthetic-logins',
    async configureServer(server) {
      if (process.env.CLINIC_E2E) await reset('browser')
      server.httpServer?.on('close', () => db.end())
      server.middlewares.use('/__pilot', async (req, res) => {
        res.setHeader('Content-Type', 'application/json')
        res.setHeader('Cache-Control', 'no-store')
        const send = (v) => res.end(JSON.stringify(v))
        if (
          !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
          req.method !== 'POST' ||
          !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(req.headers.origin) ||
          req.headers.origin !== 'http://' + req.headers.host ||
          req.headers['content-type'] !== 'application/json'
        ) {
          res.statusCode = 403
          return send({ error: 'Access denied' })
        }
        try {
          let body = ''
          for await (const chunk of req) {
            body += chunk
            if (body.length > 200000) throw Error()
          }
          const { op, b, x, token } = JSON.parse(body)
          if (
            op === 'login' &&
            [
              'owner',
              'admin',
              'cashier',
              'pharmacy',
              'patient',
              'doctor',
              'reception',
              'other',
              'newadmin',
              'spare',
              'second',
              'till2',
            ].includes(x.name)
          ) {
            const key = randomUUID()
            sessions.set(key, x.name)
            return send({ data: key })
          }
          if (op === 'queue')
            return send({ data: (await db.query('select public.waiting_room($1) q', [x.slug])).rows[0].q })
          if (op === 'public')
            return send({
              data: (await db.query('select public.centre_info($1,$2) as info', [x.slug, x.hostname])).rows[0]
                .info,
            })
          const user = sessions.get(token)
          if (!user) return send({ error: 'Sign in again' })
          if (op === 'inbox') {
            const entry = inbox.get(x.challenge)
            return send({ data: entry?.user === user && entry.expiry > Date.now() ? entry.code : null })
          }
          if (op === 'phone') {
            const uid = (
              await db.query('select id from auth.users where email=$1', [user + '@example.invalid'])
            ).rows[0].id
            try {
              const data = await phoneFlow(
                x,
                uid,
                req.socket.remoteAddress,
                { SMS_FREE_CAP: '200', OTP_SECRET: secret },
                async (a) =>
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
                  ).rows[0].ok,
                (k, code) => {
                  inbox.set(k, { user, code, expiry: Date.now() + 300000 })
                  setTimeout(() => inbox.delete(k), 300000).unref()
                },
              )
              return send({ data })
            } catch {
              return send({ error: 'Verification unavailable' })
            }
          }
          const answer = await call(db, user, op, b, x)
          if (op === 'logout') sessions.delete(token)
          return send(answer)
        } catch {
          send({ error: 'Database unavailable' })
        }
      })
    },
  }
}
