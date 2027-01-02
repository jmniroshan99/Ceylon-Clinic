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
  // Only an entirely new, server-generated ID can receive a handoff code.
  // Never give an admin a token for a supplied address, including on resend.
  const temporary = x.method === 'temporary'
  if (temporary && (op !== 'staff' || x.action !== 'add' || !issue || x.email)) throw Error()
  const login = temporary ? 'cc-' + crypto.randomUUID().replaceAll('-', '').slice(0, 16) : ''
  const alias = login + '@staff.invalid'
  if (
    !temporary &&
    String(x.email || '')
      .trim()
      .toLowerCase()
      .endsWith('@staff.invalid')
  )
    throw Error()
  const result = await authorize(op, b, temporary ? { ...x, email: alias } : x)
  if (result.error || !result.data) return result
  const { delivery, recipient, ...safe } = result.data
  if (temporary) {
    if (delivery !== 'invite' || recipient !== alias) throw Error()
    const password = await issue!(alias).catch(() => undefined)
    if (!password || !/^\d{6,10}$/.test(password))
      return { ...result, data: { ...safe, delivery: 'issue-failed', login } }
    return { ...result, data: { ...safe, delivery: 'temporary', login, password } }
  }
  if (typeof recipient === 'string' && recipient.toLowerCase().endsWith('@staff.invalid'))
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
