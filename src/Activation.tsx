import { useRef, useState } from 'react'
import { Brand, Button, Language } from './ui'
import { t } from './i18n'
import { supa } from './api'

export default function Activation() {
  const [link] = useState(() => {
    const params = new URLSearchParams(window.location.hash.slice(1))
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
  if (!supa || !token_hash || (type !== 'invite' && type !== 'recovery'))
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
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!supa || busy) return
            const f = new FormData(e.currentTarget),
              password = String(f.get('password'))
            if (password !== f.get('confirm')) return show('Passwords must match')
            wait(true)
            show('')
            try {
              if (!verified.current) {
                const result = await supa.auth.verifyOtp({ token_hash, type })
                if (result.error || !result.data.session) return show(expired)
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
              window.location.replace('/')
            } catch {
              show('Check connection and retry')
            } finally {
              wait(false)
            }
          }}
        >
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
