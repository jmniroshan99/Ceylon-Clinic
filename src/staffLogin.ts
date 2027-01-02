export type Handoff = { login: string; password?: string; delivery: string }
export const loginPattern = /^cc-[0-9a-f]{16}$/i
export function loginEmail(value: string) {
  const id = value.trim().toLowerCase()
  return loginPattern.test(id) ? id + '@staff.invalid' : id
}
export function loginLabel(value: string) {
  return /^cc-[a-f0-9]{16}@staff\.invalid$/i.test(value) ? value.split('@')[0].toUpperCase() : value
}
export const staffSetup =
  'Temporary passwords need the staff function. Ask the owner to run Install Staff.bat.'
export const staffPending =
  'Saved as pending. No email was sent. Run Install Staff.bat, then resend the invitation.'
export const expiredSession = 'Your session has expired. Sign in again.'
export function whatsAppDraft(mobile: string, login: string, origin: string) {
  const digits = mobile.replace(/\D/g, '').replace(/^07/, '947')
  const id = login.toUpperCase()
  const base = origin.startsWith('https://') ? origin + '/activate?staff=' + encodeURIComponent(id) : ''
  const text = [
    'Ceylon Clinic',
    'Staff ID • ' + id,
    base || 'Open Ceylon Clinic and select Temporary password.',
    'Use the one-time password to set your own password.',
  ].join('\n')
  return 'https://wa.me/' + (/^947\d{8}$/.test(digits) ? digits : '') + '?text=' + encodeURIComponent(text)
}
export async function staffService(url: string) {
  try {
    const response = await fetch(url + '/functions/v1/staff', {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(7000),
    })
    if (response.status === 404 && (await response.json()).code === 'NOT_FOUND') return 'missing'
    if (response.status === 403) return 'origin'
    if (response.ok && (await response.json()).version === 2) return 'ready'
    return 'old'
  } catch {
    return 'offline'
  }
}
