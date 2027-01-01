import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean)
const built = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => f.parentPath + '/' + f.name)
const secrets = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /sb_secret_[a-zA-Z0-9_-]{20,}/,
  /gh[pousr]_[A-Za-z0-9]{30,}/,
  /eyJ[A-Za-z0-9_-]{18,}\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{20,}/,
  /(?:SMS_API_KEY|OTP_SECRET|SUPABASE_SERVICE_ROLE_KEY)=[^\s\n]{8,}/,
]
for (const path of tracked.concat(built)) {
  if (path !== '.env.example') assert.doesNotMatch(path, /(^|\/)\.env|\.dump$|\.local\/|\.pem$/)
  if (/\.(png|woff2)$/.test(path)) continue
  const content = readFileSync(path, 'utf8')
  for (const re of secrets) if (re.test(content)) throw Error('Potential credential in ' + path)
  if (built.includes(path))
    assert.doesNotMatch(
      content,
      /__pilot|Local test inbox|SUPABASE_SERVICE_ROLE_KEY|SMS_API_KEY|Pilot account|SMS_FREE_CAP/,
    )
}
console.log(
  'Credential pattern scan and pilot bundle exclusion passed:',
  tracked.length,
  'tracked files and',
  built.length,
  'artifacts',
)
