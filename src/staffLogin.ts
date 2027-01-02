export type Handoff = { login: string; password?: string; delivery: string }
export const loginPattern = /^cc-[0-9a-f]{16}$/i
export const staffAddress = /^([a-z0-9][a-z0-9._-]{0,31})@([a-z0-9-]{2,60})\.staff\.invalid$/i
export function internalLogin(email: string) {
  return staffAddress.test(email) || loginLabel(email) !== email
}
export function validUsername(name: string) {
  return (
    /^[a-z0-9]([a-z0-9._-]{0,30}[a-z0-9])?$/.test(name) && !name.includes('..') && !loginPattern.test(name)
  )
}
export function suggestUsername(name: string) {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .slice(0, 32)
    .replace(/^\.|\.$/g, '')
}
export function loginEmail(value: string, centre = '') {
  const id = value.trim().toLowerCase()
  if (loginPattern.test(id)) return id + '@staff.invalid'
  if (centre && validUsername(id)) return id + '@' + centre + '.staff.invalid'
  return id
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
  const named = staffAddress.exec(login)
  const id = named ? login.toLowerCase() : login.toUpperCase()
  const base = origin.startsWith('https://') ? origin + '/activate?staff=' + encodeURIComponent(id) : ''
  const text = [
    'Ceylon Clinic',
    ...(named ? ['Username • ' + named[1], 'Login email • ' + id] : ['Staff ID • ' + id]),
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
    if (response.ok && (await response.json()).version === 3) return 'ready'
    return 'old'
  } catch {
    return 'offline'
  }
}
