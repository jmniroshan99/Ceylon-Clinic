export type GateArgs = {
  action: string
  u: string
  b: string
  k: string
  recipient: string
  network: string
  digest: string
  cap: number
}
type Params = {
  action: 'check' | 'request'
  branch: string
  phone: string
  code?: string
  challenge?: string
}
type Env = Record<string, string | undefined>
export async function deliver(phone: string, code: string, env: Env, http = fetch) {
  const sender = env.SMS_SENDER
  if (!sender || /demo/i.test(sender) || !env.SMS_USER_ID || !env.SMS_API_KEY) throw Error('Disabled')
  const body = new URLSearchParams({
    user_id: env.SMS_USER_ID,
    api_key: env.SMS_API_KEY,
    sender_id: sender,
    contact: phone,
    message: 'Your verification code is ' + code + '. Expires in 5 minutes. Do not share.',
  })
  const res = await http('https://www.smslenz.lk/api/send-sms', {
    method: 'POST',
    body,
    signal: AbortSignal.timeout(5000),
    redirect: 'error',
  })
  if (!res.ok || (await res.json()).success !== true) throw Error('Delivery failed')
}
async function digest(secret: string, values: string[]) {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const bytes = await crypto.subtle.sign('HMAC', key, enc.encode(JSON.stringify(values)))
  return Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, '0')).join('')
}
function randomCode() {
  const v = new Uint32Array(1)
  do {
    crypto.getRandomValues(v)
  } while (v[0] >= 4294000000)
  return String(v[0] % 1000000).padStart(6, '0')
}
export async function phoneFlow(
  input: Params,
  user: string,
  ip: string,
  env: Env,
  gate: (args: GateArgs) => Promise<boolean>,
  inbox?: (id: string, code: string) => void,
  http = fetch,
) {
  const { action, branch, phone } = input
  const cap = Number(env.SMS_FREE_CAP)
  const secret = env.OTP_SECRET
  if (
    !secret ||
    secret.length < 32 ||
    !Number.isSafeInteger(cap) ||
    cap < 1 ||
    !/^\+947\d{8}$/.test(phone) ||
    !['request', 'check'].includes(action)
  )
    throw Error('Unavailable')
  if (
    !inbox &&
    (env.SMS_MODE !== 'trial' ||
      env.SMS_OTP_APPROVED !== 'true' ||
      !env.SMS_ALLOWED_NUMBERS?.split(',').includes(phone) ||
      !(Date.parse(env.SMS_FREE_CONFIRMED_UNTIL || '') > Date.now()) ||
      cap > 10)
  )
    throw Error('Unavailable')
  const k = action === 'request' ? crypto.randomUUID() : input.challenge
  const code = action === 'request' ? randomCode() : input.code
  if (!k || !code || !/^\d{6}$/.test(code)) throw Error('Unavailable')
  const args = {
    action,
    u: user,
    b: branch,
    k,
    recipient: phone,
    network: await digest(secret, [ip]),
    digest: await digest(secret, [k, phone, user, branch, 'verify', code]),
    cap,
  }
  if (!(await gate(args))) throw Error('Unavailable')
  if (action === 'request') {
    try {
      if (inbox) inbox(k, code)
      else await deliver(phone, code, env, http)
    } catch {
      await gate({ ...args, action: 'cancel' })
      throw Error('Unavailable')
    }
    return { challenge: k }
  }
  return { verified: true }
}
