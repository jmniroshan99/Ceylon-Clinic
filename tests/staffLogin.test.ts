import { expect, test } from 'vitest'
import { internalLogin, loginEmail, suggestUsername, validUsername, whatsAppDraft } from '../src/staffLogin'

test('staff usernames use the sign-in centre and preserve existing credentials', () => {
  const id = 'CC-1234567890ABCDEF'
  const name = suggestUsername('  Kasun   Peréra  ')
  expect(name).toBe('kasun.perera')
  expect(loginEmail(name, 'colombo')).toBe('kasun.perera@colombo.staff.invalid')
  expect(loginEmail(name, 'kandy')).toBe('kasun.perera@kandy.staff.invalid')
  expect(loginEmail('KASUN.PERERA@colombo.staff.invalid', 'kandy')).toBe('kasun.perera@colombo.staff.invalid')
  expect(loginEmail(' staff@example.com ', 'colombo')).toBe('staff@example.com')
  expect(loginEmail(id, 'kandy')).toBe(id.toLowerCase() + '@staff.invalid')
  expect(internalLogin(loginEmail(id))).toBe(true)
  expect(internalLogin(loginEmail(name, 'kandy'))).toBe(true)
  expect(internalLogin('staff@example.com')).toBe(false)
  for (const bad of ['person@branch', 'a..b', 'a-', 'name ', 'x'.repeat(33), id.toLowerCase()]) {
    expect(validUsername(bad)).toBe(false)
  }
})

test('staff WhatsApp draft contains the exact centre login and a usable HTTPS activation link', () => {
  const email = loginEmail('cashier_2', 'colombo')
  const draft = new URL(whatsAppDraft('077 123 4567', email, 'https://clinic.example'))
  const text = draft.searchParams.get('text')!
  expect(text).toContain('Username • cashier_2')
  expect(text).toContain('Login email • ' + email)
  expect(text).toContain('https://clinic.example/activate?staff=' + encodeURIComponent(email))
})
