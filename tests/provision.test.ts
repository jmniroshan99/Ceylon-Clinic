import { expect, test, vi } from 'vitest'
import { provision } from '../supabase/functions/_shared/provision.ts'
const body = { op: 'staff', b: 'branch', x: { action: 'add', email: 'other@example.invalid' } }
test('provisioning requires an allowed operation and authorization before delivery', async () => {
  const send = vi.fn()
  const deny = async () => ({ data: null, error: 'Access denied' })
  await expect(provision({ ...body, op: 'audit' }, deny, send)).rejects.toThrow()
  await provision(body, deny, send)
  await provision(body, async () => ({ data: { id: 1 } }), send)
  expect(send).not.toHaveBeenCalled()
})
test('only send to the server-selected address and allow recovery after failed delivery', async () => {
  const send = vi.fn().mockRejectedValueOnce(Error()).mockResolvedValue(true)
  for (const delivery of ['invite', 'recover']) {
    const result = await provision(
      body,
      async () => ({ data: { recipient: 'verified@example.invalid', delivery, id: 1 } }),
      send,
    )
    expect(send).toHaveBeenLastCalledWith('verified@example.invalid', delivery === 'recover')
    expect(result.data).toEqual({ id: 1, delivery: delivery === 'invite' ? 'retry' : 'sent' })
  }
})
