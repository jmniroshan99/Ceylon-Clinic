import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { getCACertificates } from 'node:tls'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const read = (path) => readFileSync(path, 'utf8')
const folder = resolve('.local/supabase')
mkdirSync(folder, { recursive: true })
// Dashboard alternative for owners who prefer the browser editor.
const main = read('supabase/functions/staff/index.ts')
const shared = read('supabase/functions/_shared/provision.ts')
const source = main.replace("import { provision } from '../_shared/provision.ts'", () => shared)
if (source === main) throw Error('Check the local staff function imports before installing.')
writeFileSync(resolve(folder, 'staff-index.ts'), source)
console.log('Dashboard copy prepared in .local/supabase/staff-index.ts')
const url = existsSync('.env.local') && parseEnv(read('.env.local')).VITE_SUPABASE_URL
const ref = url && /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(url)?.[1]
if (!ref) {
  console.error('Set VITE_SUPABASE_URL in .env.local first. See docs/STAFF.md.')
  process.exit(1)
}
const target = '--remote=' + ref
console.log('Staff function for project', ref)
async function ready() {
  try {
    const response = await fetch('https://' + ref + '.supabase.co/functions/v1/staff', {
      headers: { Origin: 'http://127.0.0.1:5174' },
      signal: AbortSignal.timeout(10000),
    })
    return response.ok && (await response.json()).version === 2
  } catch {
    return false
  }
}
async function install() {
  if (process.argv[2] === '--check') {
    const ok = await ready()
    console.log(ok ? 'Staff function v2 is responding.' : 'Could not verify staff function v2.')
    return ok ? 0 : 1
  }
  const pem = resolve(folder, 'system-ca.pem')
  writeFileSync(pem, getCACertificates('system').join('\n'))
  function cli(...args) {
    // Fixed CLI arguments and a validated project ref only. Credentials stay with the CLI.
    return (
      spawnSync('npx', ['--yes', 'supabase@3.8.0', ...args], {
        stdio: 'inherit',
        shell: process.platform === 'win32',
        env: { ...process.env, NODE_EXTRA_CA_CERTS: pem, SSL_CERT_FILE: pem },
      }).status === 0
    )
  }
  if (!cli('functions', 'list', target)) {
    console.log('Sign in with a Supabase account that manages this project.')
    if (!cli('login') || !cli('functions', 'list', target)) {
      console.error('Could not access this project. See the dashboard option in docs/STAFF.md.')
      return 1
    }
  }
  if (!cli('functions', 'deploy', 'staff', target, '--use-api', '--yes')) return 1
  for (let attempt = 0; attempt < 6; attempt++) {
    if (await ready()) {
      console.log('Staff function v2 is responding. Return to Team and refresh the page.')
      return 0
    }
    await delay(2000)
  }
  console.error('Deployment returned but the version check failed. Check the staff function in Supabase.')
  return 1
}
process.exitCode = await install()
