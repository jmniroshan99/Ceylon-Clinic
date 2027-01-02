type Input = Record<string, unknown>
type Result = { data: Input | null; error?: string | null; request?: string }
// Only the authenticated RPC can select a recipient. Never accept a redirect or
// a delivery address from the browser. A failed send leaves a retriable invitation.
export async function provision(
  body: { op: string; b: string | null; x: Input },
  authorize: (op: string, branch: string | null, args: Input) => Promise<Result>,
  send: (email: string, recovery: boolean) => Promise<boolean>,
) {
  const { op, b, x } = body
  if (!x || !(op === 'create' || (op === 'staff' && ['add', 'resend', 'recover'].includes(String(x.action)))))
    throw Error()
  const result = await authorize(op, b, x)
  if (result.error || !result.data) return result
  const { delivery, recipient, ...safe } = result.data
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
