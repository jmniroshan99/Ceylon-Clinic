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

test('temporary credentials can only be issued for a fresh server-generated staff identity', async () => {
  const request = { ...body, x: { action: 'add', method: 'temporary' } }
  const issue = vi.fn(async () => '012345')
  const mail = vi.fn()
  const authorize = vi.fn(async (_op: string, _b: string | null, x: Record<string, unknown>) => ({
    data: { delivery: 'invite', recipient: x.email },
  }))
  await expect(
    provision({ ...body, x: { ...body.x, method: 'temporary' } }, authorize, mail, issue),
  ).rejects.toThrow()
  await expect(
    provision({ ...request, x: { action: 'resend', method: 'temporary' } }, authorize, mail, issue),
  ).rejects.toThrow()
  await expect(
    provision(
      request,
      async () => ({ data: { recipient: 'target@example.invalid', delivery: 'invite' } }),
      mail,
      issue,
    ),
  ).rejects.toThrow()
  await provision(request, async () => ({ error: 'Access denied', data: null }), mail, issue)
  expect(issue).not.toHaveBeenCalled()
  const result = await provision(request, authorize, mail, issue)
  expect(result.data?.login).toMatch(/^cc-[0-9a-f]{16}$/)
  expect(issue).toHaveBeenCalledWith(result.data?.login + '@staff.invalid')
  expect(result.data?.password).toBe('012345')
  expect(result.data).not.toHaveProperty('recipient')
  expect(JSON.stringify(authorize.mock.calls)).not.toContain('012345')
  expect(mail).not.toHaveBeenCalled()
  const failed = await provision(request, authorize, mail, async () => {
    throw Error()
  })
  expect(failed.data?.delivery).toBe('issue-failed')
  expect(failed.data).not.toHaveProperty('password')
})
