import { expiredSession } from './staffLogin'

export function otp(value: FormDataEntryValue | null) {
  const code = String(value ?? '').replace(/[\s-]/g, '')
  return /^[0-9]{6}$/.test(code) ? code : ''
}

export function factorError(error: { code?: string; status?: number }) {
  if (error.status === 429 || error.code === 'over_request_rate_limit')
    return 'Too many attempts. Wait a minute and try again.'
  switch (error.code) {
    case 'mfa_verification_failed':
    case 'mfa_challenge_expired':
    case 'mfa_verification_rejected':
      return 'Use a fresh code from the selected authenticator. Check automatic time on your phone.'
    case 'mfa_totp_verify_not_enabled':
    case 'mfa_totp_enroll_not_enabled':
      return 'Ask the platform owner to enable authenticator sign-in in Supabase.'
    case 'mfa_factor_not_found':
    case 'session_not_found':
    case 'session_expired':
    case 'bad_jwt':
      return expiredSession
    default:
      return error.status === 401
        ? expiredSession
        : 'Could not reach the authenticator service. Please retry.'
  }
}
