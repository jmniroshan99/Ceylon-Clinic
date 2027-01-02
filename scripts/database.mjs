import { parts as retailParts } from './retail.mjs'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import pg from 'pg'
const dir = resolve('.local/pg'),
  file = resolve('.local/password'),
  port = Number(process.env.CLINIC_PG_PORT || 56432)
const run = (name, args) => execFileSync(name, args, { stdio: 'inherit' })
function isRunning() {
  if (!existsSync(resolve(dir, 'PG_VERSION'))) return false
  try {
    execFileSync('pg_ctl', ['-D', dir, 'status'], { stdio: 'pipe' })
    return true
  } catch (error) {
    // pg_ctl status returns 3 for an idle cluster. Surface other failures.
    if (error.status === 3) return false
    throw error
  }
}

function start() {
  const log = resolve('.local/pg.log')
  // All pilot clients use TCP. Avoid the system-owned socket directory on Ubuntu.
  const options = `-h 127.0.0.1 -p ${port} -c unix_socket_directories=`
  try {
    run('pg_ctl', ['-D', dir, '-l', log, '-o', options, '-w', 'start'])
  } catch (error) {
    if (process.env.GITHUB_ACTIONS && existsSync(log))
      console.error(readFileSync(log, 'utf8').trimEnd().split('\n').slice(-30).join('\n'))
    throw error
  }
}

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
  if (!['performance', 'pilot', 'checks', 'browser', 'restore', 'setup_test'].includes(name))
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
    for (const part of retailParts()) await db.query(part)
  } finally {
    await db.end()
  }
}
if (import.meta.main) {
  const action = process.argv[2]
  if (action === 'stop') {
    if (isRunning()) run('pg_ctl', ['-D', dir, '-w', 'stop'])
    else console.log('Pilot PostgreSQL is already stopped.')
  } else {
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
    if (!isRunning()) start()
    const root = new pg.Client(config('postgres'))
    await root.connect()
    const exists = (await root.query("select 1 from pg_database where datname='pilot'")).rowCount
    await root.end()
    if (!exists || action === 'reset') await reset('pilot')
  }
}
