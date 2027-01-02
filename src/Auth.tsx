import { useEffect, useState } from 'react'
import { loginEmail, expiredSession } from './staffLogin'
import { factorError, otp } from './authenticator'
import { local, supa, rpc, WorkspaceError, BusinessError } from './api'
import { Brand, Language, Form, Button } from './ui'
import { t } from './i18n'
import type { Input } from './types'
export const accounts: Record<string, string> = {
  owner: 'Super Admin',
  admin: 'Centre Admin',
  reception: 'Receptionist',
  doctor: 'Doctor',
  pharmacy: 'Pharmacist',
  cashier: 'Cashier',
  patient: 'Patient',
  other: 'Fern Admin',
  newadmin: 'New administrator',
  spare: 'Unassigned user',
  second: 'Second patient',
  till2: 'Second cashier',
}
type Claim = { reason?: string }
type Challenge = { id: string; qr?: string; factors?: { id: string; friendly_name?: string }[] }
export function Auth({
  login,
  slug,
}: {
  login: (name?: string, claimed?: Claim) => Promise<void>
  slug: string
}) {
  const [tokens, queue] = useState<number[]>([])
  const [challenge, set] = useState<Challenge>(),
    [pending, resume] = useState<{ verified: boolean; claim?: Claim }>(),
    [failure, report] = useState<{ message: string; reference?: string }>(),
    [busy, wait] = useState(false),
    [centre, info] = useState<{ slug: string; name: string; address: string; hours: string; logo: string }>()
  useEffect(() => {
    rpc<typeof centre>('public', null, { slug, hostname: location.hostname })
      .then(info)
      .catch(() => {})
  }, [slug])
  useEffect(() => {
    if (!slug || !centre) return
    const refresh = () =>
      rpc<number[]>('queue', null, { slug })
        .then(queue)
        .catch(() => queue([]))
    refresh()
    const timer = setInterval(refresh, 60000)
    return () => clearInterval(timer)
  }, [slug, centre])
  const home = centre?.slug || slug
  async function cancel() {
    if (busy || !supa) return
    wait(true)
    try {
      await supa.auth.signOut({ scope: 'local' })
    } finally {
      set(undefined)
      resume(undefined)
      report(undefined)
      wait(false)
    }
  }
  useEffect(() => {
    if (busy || (!pending && !challenge)) return
    const timer = window.setTimeout(() => void cancel(), 600000)
    return () => window.clearTimeout(timer)
  }, [busy, pending, challenge])
  async function open(verified: boolean, previous?: Claim) {
    if (!supa) return
    let claim = previous
    try {
      claim ??= await rpc<Claim>('staff', null, { action: 'claim' })
      await login(undefined, claim)
    } catch (err) {
      if (err instanceof BusinessError && err.message === 'MFA required' && !verified) {
        const { data, error } = await supa.auth.mfa.enroll({ factorType: 'totp' })
        if (error) throw Error(factorError(error))
        resume(undefined)
        set({ id: data.id, qr: data.totp.qr_code })
        return
      }
      set(undefined)
      resume({ verified, claim })
      report(
        err instanceof WorkspaceError
          ? err
          : {
              message:
                err instanceof BusinessError && err.message === 'MFA required'
                  ? expiredSession
                  : 'The workspace could not load. Check your connection and retry.',
            },
      )
    }
  }
  async function auth(x: Input) {
    if (local) return login(String(x.account))
    if (!supa) throw Error('Configure Supabase to sign in')
    const { error } = await supa.auth.signInWithPassword({
      email: loginEmail(String(x.email), home),
      password: String(x.password),
    })
    if (error) throw Error('Check your sign-in details')
    const factors = await supa.auth.mfa.listFactors()
    if (factors.error) throw Error(factorError(factors.error))
    const list = factors.data.totp
    if (list.length) return set({ id: list[0].id, factors: list })
    await open(false)
  }
  return (
    <main className="auth">
      <section className="panel">
        <div className="row">
          <Brand />
          <Language />
        </div>
        {centre?.logo && <img width="60" alt="" src={centre.logo} />}
        {!local && !supa && <p className="notice">{t('Configure Supabase to sign in')}</p>}
        <h1>
          {challenge
            ? t('Verify your sign-in')
            : pending
              ? t('Open workspace')
              : centre?.name || t('Welcome back')}
        </h1>
        {challenge || pending ? null : centre ? (
          <p className="centre-info">
            {centre.address && <span>{centre.address}</span>}
            {centre.hours && <span>{centre.hours}</span>}
          </p>
        ) : (
          <p>{t('Sign in to your workspace')}</p>
        )}
        {challenge?.qr && (
          <>
            <p>{t('Scan with an authenticator app')}</p>
            <img width="200" alt="Authenticator QR" src={challenge.qr} />
          </>
        )}
        {tokens.length > 0 && (
          <p>
            {t('Now serving')} · {tokens.map((n) => '#' + n).join(' · ')}
          </p>
        )}
        {challenge || pending ? (
          <form
            className="form"
            onSubmit={async (e) => {
              e.preventDefault()
              if (!supa || busy) return
              wait(true)
              report(undefined)
              try {
                if (pending) return await open(pending.verified, pending.claim)
                if (!challenge) return
                const input = e.currentTarget.elements.namedItem('code') as HTMLInputElement
                const code = otp(input.value)
                if (!code) return report({ message: 'Enter a six-digit code.' })
                input.value = ''
                const { error, data } = await supa.auth.mfa.challengeAndVerify({
                  factorId: challenge.id,
                  code,
                })
                if (error) {
                  input.focus()
                  return report({ message: factorError(error) })
                }
                if (!data?.access_token) return report({ message: expiredSession })
                set(undefined)
                resume({ verified: true })
                await open(true)
              } catch {
                report({ message: 'Check connection and retry' })
              } finally {
                wait(false)
              }
            }}
          >
            {pending?.verified && failure?.message !== expiredSession && (
              <p role="status" className="notice">
                {t('Code accepted. You can retry opening the workspace without another code.')}
              </p>
            )}
            {challenge && (
              <>
                {challenge.factors && challenge.factors.length > 1 && (
                  <label>
                    {t('Authenticator')}
                    <select
                      aria-label={t('Authenticator')}
                      value={challenge.id}
                      disabled={busy}
                      onChange={(e) => {
                        set({ ...challenge, id: e.target.value })
                        report(undefined)
                      }}
                    >
                      {challenge.factors.map((factor, i) => (
                        <option key={factor.id} value={factor.id}>
                          {factor.friendly_name || t('Authenticator') + ' ' + (i + 1)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  {t('Authenticator code')}
                  <input
                    key={challenge.id}
                    autoFocus
                    name="code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    readOnly={busy}
                    placeholder="000 000"
                    maxLength={12}
                  />
                </label>
              </>
            )}
            {failure && (
              <p role="alert">
                {t(failure.message)}
                {failure.reference && <small> · {failure.reference}</small>}
              </p>
            )}
            {failure?.message !== expiredSession && (
              <Button disabled={busy}>{t(busy ? 'Loading' : pending ? 'Retry' : 'Verify code')}</Button>
            )}
            <Button type="button" disabled={busy} variant="ghost" onClick={cancel}>
              {t(failure?.message === expiredSession ? 'Sign in again' : 'Back')}
            </Button>
          </form>
        ) : (
          <>
            <Form
              submit={centre ? 'Sign in to book' : 'Sign in'}
              fields={
                local
                  ? [['account', 'Pilot account', Object.entries(accounts), 'owner']]
                  : [
                      ['email', home ? 'Username, email or staff ID' : 'Email or staff ID', 'text'],
                      ['password', 'Password', 'password'],
                    ]
              }
              save={auth}
            />
            {!local && (
              <a
                className="link"
                href={'/activate?staff' + (home ? '&centre=' + encodeURIComponent(home) : '')}
              >
                {t('Temporary password')}
              </a>
            )}
          </>
        )}
        <small>{t('Synthetic data only')}</small>
      </section>
    </main>
  )
}
