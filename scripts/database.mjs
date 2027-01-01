import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import pg from 'pg'
const dir = resolve('.local/pg'),
  file = resolve('.local/password'),
  port = Number(process.env.CLINIC_PG_PORT || 56432)
const run = (name, args) => execFileSync(name, args, { stdio: 'inherit' })
export function config(database = 'pilot') {
  return {
    host: '127.0.0.1',
    port,
    user: 'clinic_local',
    password: readFileSync(file, 'utf8').trim(),
    database,
  }
}
export async function reset(name) {
  if (!['pilot', 'checks', 'browser', 'restore', 'setup_test'].includes(name))
    throw Error('Unknown test database')
  const root = new pg.Client(config('postgres'))
  await root.connect()
  try {
    const { rows } = await root.query("select current_setting('data_directory') as path")
    if (resolve(rows[0].path) !== dir) throw Error('Refusing to reset an external cluster')
    await root.query('drop database if exists ' + name + ' with (force)')
    await root.query('create database ' + name)
  } finally {
    await root.end()
  }
  if (name === 'restore' || name === 'setup_test') return
  const db = new pg.Client(config(name))
  await db.connect()
  try {
    for (const path of [
      'scripts/local.sql',
      ...readdirSync('supabase/migrations')
        .filter((f) => f.endsWith('.sql'))
        .sort()
        .map((f) => 'supabase/migrations/' + f),
      'scripts/fixtures.sql',
    ])
      await db.query(readFileSync(path, 'utf8'))
  } finally {
    await db.end()
  }
}
if (import.meta.main) {
  const action = process.argv[2]
  if (action === 'stop') run('pg_ctl', ['-D', dir, 'stop'])
  else {
    mkdirSync('.local', { recursive: true })
    if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600 })
    if (!existsSync(dir + '/PG_VERSION'))
      run('initdb', [
        '-D',
        dir,
        '--locale=C',
        '--encoding=UTF8',
        '-U',
        'clinic_local',
        '-A',
        'scram-sha-256',
        '--pwfile=' + file,
      ])
    try {
      execFileSync('pg_ctl', ['-D', dir, 'status'], { stdio: 'ignore' })
    } catch {
      run('pg_ctl', [
        '-D',
        dir,
        '-l',
        resolve('.local/pg.log'),
        '-o',
        '-h 127.0.0.1 -p ' + port,
        '-w',
        'start',
      ])
    }
    const root = new pg.Client(config('postgres'))
    await root.connect()
    const exists = (await root.query("select 1 from pg_database where datname='pilot'")).rowCount
    await root.end()
    if (!exists || action === 'reset') await reset('pilot')
  }
}
