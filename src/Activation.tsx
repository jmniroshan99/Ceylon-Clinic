import { useRef, useState } from 'react'
import { Brand, Button, Language } from './ui'
import { t } from './i18n'
import { loginEmail, loginPattern, staffAddress } from './staffLogin'
import { supa } from './api'

export default function Activation() {
  const [link] = useState(() => {
    const params = new URLSearchParams(window.location.hash.slice(1))
    const staff = new URLSearchParams(window.location.search).get('staff')
    if (staff !== null) {
      params.set('staff', staff)
      const centre = new URLSearchParams(window.location.search).get('centre')
      if (centre && /^[a-z0-9-]{2,60}$/.test(centre)) params.set('centre', centre)
      params.set('type', 'invite')
    }
    window.history.replaceState(null, '', '/activate')
    return params
  })
  const [busy, wait] = useState(false),
    [error, show] = useState(''),
    [factor, mfa] = useState('')
  const verified = useRef(false)
  const type = link.get('type'),
    token_hash = link.get('token_hash')
  const expired = 'Invalid or expired link. Ask your administrator to resend it.'
  const temporary = link.has('staff')
  if (!supa || (!temporary && !token_hash) || (type !== 'invite' && type !== 'recovery'))
    return (
      <div className="auth">
        <section className="panel">
          <Brand />
          <p>{t(expired)}</p>
          <a href="/">{t('Sign in')}</a>
        </section>
      </div>
    )
  return (
    <div className="auth">
      <section className="panel stack">
        <div className="row">
          <Brand />
          <Language />
        </div>
        <h1>{t(type === 'invite' ? 'Activate account' : 'Reset password')}</h1>
        <form
          className="stack activation-fields"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!supa || busy) return
            const f = new FormData(e.currentTarget),
              password = String(f.get('password'))
            if (password !== f.get('confirm')) return show('Passwords must match')
            wait(true)
            show('')
            const staffId = String(f.get('login')).trim()
            const email = loginEmail(staffId, link.get('centre') || '')
            const named = staffAddress.exec(email)
            try {
              if (!verified.current) {
                if (temporary && !loginPattern.test(staffId) && !named)
                  return show('Check the login and temporary password.')
                const result = await supa.auth.verifyOtp(
                  temporary
                    ? { email, token: String(f.get('temporary')).trim(), type: 'invite' }
                    : { token_hash: token_hash!, type },
                )
                if (result.error || !result.data.session)
                  return show(temporary ? 'Check the login and temporary password.' : expired)
                verified.current = true
              }
              const factors = await supa.auth.mfa.listFactors()
              if (factors.error) throw Error()
              const totp = factors.data.totp[0]
              if (totp && !factor) {
                mfa(totp.id)
                return
              }
              if (factor) {
                const check = await supa.auth.mfa.challengeAndVerify({
                  factorId: factor,
                  code: String(f.get('code')),
                })
                if (check.error) return show('Check the code and retry')
              }
              const { error } = await supa.auth.updateUser({ password })
              if (error) return show('Choose a stronger password and retry')
              await supa.auth.signOut({ scope: 'local' })
              window.location.replace(temporary && named ? '/c/' + named[2] : '/')
            } catch {
              show('Check connection and retry')
            } finally {
              wait(false)
            }
          }}
        >
          {temporary && (
            <>
              <label>
                {t(link.get('centre') ? 'Username, email or staff ID' : 'Login email or staff ID')}
                <input
                  name="login"
                  defaultValue={link.get('staff') || ''}
                  autoComplete="username"
                  required
                  readOnly={verified.current}
                />
              </label>
              <label>
                {t('Temporary password')}
                <input
                  type="password"
                  name="temporary"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  pattern="[0-9]{6,10}"
                  readOnly={verified.current}
                />
              </label>
            </>
          )}
          <label>
            {t('New password')}
            <input type="password" name="password" autoComplete="new-password" required minLength={12} />
          </label>
          <small>{t('Use at least 12 characters.')}</small>
          <label>
            {t('Confirm password')}
            <input type="password" name="confirm" autoComplete="new-password" required minLength={12} />
          </label>
          {factor && (
            <label>
              {t('Authenticator code')}
              <input required inputMode="numeric" name="code" pattern="[0-9]{6}" />
            </label>
          )}
          {error && <p role="alert">{t(error)}</p>}
          <Button disabled={busy}>{t(busy ? 'Loading' : 'Save password and sign in')}</Button>
        </form>
        <a href="/">{t('Back')}</a>
      </section>
    </div>
  )
}
