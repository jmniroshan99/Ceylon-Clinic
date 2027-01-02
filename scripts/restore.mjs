import { config, reset } from './database.mjs'
import { execFileSync } from 'node:child_process'
import { unlinkSync } from 'node:fs'
import pg from 'pg'
import assert from 'node:assert/strict'
const c = config('checks'),
  path = '.local/recovery.dump'
const options = {
  env: { ...process.env, PGHOST: c.host, PGPORT: String(c.port), PGUSER: c.user, PGPASSWORD: c.password },
}
await reset('restore')
try {
  execFileSync('pg_dump', ['-Fc', '-f', path, 'checks'], options)
  execFileSync('pg_restore', ['-e', '-d', 'restore', path], options)
  async function totals(name) {
    const db = new pg.Client(config(name))
    await db.connect()
    const result = await db.query(
      'select (select count(*) from clinic.sale) receipts,(select sum(total) from clinic.sale where reversed is null) net,(select sum(qty) from clinic.move) units,(select sum(qty) from clinic.batch) inventory,(select count(*) from clinic.event) events',
    )
    await db.end()
    return result.rows[0]
  }
  const before = await totals('checks')
  assert.equal(before.units, before.inventory)
  assert.deepEqual(await totals('restore'), before)
  console.log('Isolated synthetic restore matches', before)
} finally {
  unlinkSync(path)
}
