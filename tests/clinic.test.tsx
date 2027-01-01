import { expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Form } from '../src/ui'
import { day } from '../src/api'
import { branchSlug } from '../src/branchSlug'
import { mobile } from '../src/Care'
import { phoneFlow } from '../supabase/functions/_shared/phone'
import { webcrypto } from 'node:crypto'
vi.stubGlobal('crypto', webcrypto)
it('creates short, readable branch addresses from the name', () => {
  const taken = new Set<string>()
  expect(branchSlug('   ', taken)).toBe('')
  expect(branchSlug('  St. Mary’s  Café & Pharmacy #2 ', taken)).toBe('st-marys-cafe-pharmacy-2')
  expect(branchSlug('කොළඹ', taken)).toBe('kolamba')
  expect(branchSlug('மருந்தகம்', taken)).toBe('marunthakam')
})
it('keeps duplicate suffixes within the database length limit', () => {
  const base = 'a'.repeat(60)
  expect(branchSlug(base + ' clinic', new Set([base, 'a'.repeat(58) + '-2']))).toBe('a'.repeat(58) + '-3')
})
it('uses Colombo midnight', () => {
  expect(day(new Date('2027-01-01T18:29:59Z'))).toBe('2027-01-01')
  expect(day(new Date('2027-01-01T18:30:00Z'))).toBe('2027-01-02')
})
it('normalizes mobile numbers and allows blank', () => {
  expect(mobile('077 123 4567')).toBe('+94771234567')
  expect(mobile('')).toBe('')
  expect(() => mobile('0112345678')).toThrow()
})
it('renders accessible fields and submit', () => {
  render(<Form fields={[['qty', 'Quantity', 'number']]} save={async () => true} />)
  expect(screen.getByRole('spinbutton', { name: 'Quantity' })).toBeDefined()
  expect(screen.getByRole('button', { name: 'Save' })).toBeDefined()
})
const input = { phone: '+94771234567', action: 'request' as const, branch: 'test' }
const options = {
  SMS_FREE_CAP: '2',
  OTP_SECRET: crypto.randomUUID(),
  SMS_MODE: 'trial',
  SMS_OTP_APPROVED: 'true',
  SMS_ALLOWED_NUMBERS: input.phone,
  SMS_FREE_CONFIRMED_UNTIL: '2099-01-01',
  SMS_USER_ID: 'test',
  SMS_API_KEY: 'fake',
  SMS_SENDER: 'ClinicTest',
}
it('denies disabled, expired and exhausted sends before outbound work', async () => {
  const http = vi.fn()
  for (const env of [
    { ...options, SMS_FREE_CAP: '0' },
    { ...options, SMS_MODE: 'disabled' },
    { ...options, SMS_FREE_CONFIRMED_UNTIL: '2020-01-01' },
  ])
    await expect(phoneFlow(input, 'u', 'ip', env, async () => true, undefined, http)).rejects.toThrow()
  expect(http).not.toHaveBeenCalled()
})
it('sends a single form POST using the documented contract and returns no code', async () => {
  const result = await phoneFlow(
    input,
    'u',
    'ip',
    options,
    async () => true,
    undefined,
    async (url, init) => {
      expect(url).toBe('https://www.smslenz.lk/api/send-sms')
      expect(init?.method).toBe('POST')
      const params = init?.body as URLSearchParams
      expect(params.get('contact')).toBe(input.phone)
      expect(params.get('message')).toMatch(/\d{6}/)
      return Response.json({ success: true })
    },
  )
  expect(Object.keys(result)).toEqual(['challenge'])
})
it('cancels an uncertain request after a timeout', async () => {
  const seen: string[] = []
  await expect(
    phoneFlow(
      input,
      'u',
      'ip',
      options,
      async (a) => {
        seen.push(a.action)
        return true
      },
      undefined,
      async () => {
        throw Error('Timeout')
      },
    ),
  ).rejects.toThrow()
  expect(seen).toEqual(['request', 'cancel'])
})
