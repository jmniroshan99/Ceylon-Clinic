type Input = Record<string, unknown>
type Result = { data: Input | null; error?: string | null; request?: string }
// Only the authenticated RPC can select a recipient. Never accept a redirect or
// a delivery address from the browser. A failed send leaves a retriable invitation.
export async function provision(
  body: { op: string; b: string | null; x: Input },
  authorize: (op: string, branch: string | null, args: Input) => Promise<Result>,
  send: (email: string, recovery: boolean) => Promise<boolean>,
  issue?: (alias: string) => Promise<string | undefined>,
) {
  const { op, b, x } = body
  if (!x || !(op === 'create' || (op === 'staff' && ['add', 'resend', 'recover'].includes(String(x.action)))))
    throw Error()
  const temporary = x.method === 'temporary'
  const username = String(x.username || '')
    .trim()
    .toLowerCase()
  if (temporary && (op !== 'staff' || x.action !== 'add' || !issue || 'email' in x)) throw Error()
  if (/[@.]staff\.invalid$/i.test(String(x.email || '').trim())) throw Error()
  // The authenticated RPC derives the centre domain and reserves a new login atomically.
  const result = await authorize(op, b, x)
  if (result.error || !result.data) return result
  const { delivery, recipient, ...safe } = result.data
  if (temporary) {
    if (
      delivery !== 'invite' ||
      typeof recipient !== 'string' ||
      !/^[a-z0-9][a-z0-9._-]{0,31}@[a-z0-9-]{2,60}\.staff\.invalid$/.test(recipient) ||
      recipient.split('@')[0] !== username
    )
      throw Error()
    const login = recipient
    const password = await issue!(login).catch(() => undefined)
    if (!password || !/^\d{6,10}$/.test(password))
      return { ...result, data: { ...safe, delivery: 'issue-failed', login } }
    return { ...result, data: { ...safe, delivery: 'temporary', login, password } }
  }
  if (typeof recipient === 'string' && /[@.]staff\.invalid$/i.test(recipient))
    return { ...result, data: null, error: 'Use a new staff login for this account.' }
  if ((delivery === 'recover' || delivery === 'invite') && typeof recipient === 'string') {
    let sent = false
    try {
      sent = await send(recipient, delivery === 'recover')
    } catch {
      /* keep membership pending */
    }
    safe.delivery = sent ? 'sent' : 'retry'
  }
  return { ...result, data: safe }
}
