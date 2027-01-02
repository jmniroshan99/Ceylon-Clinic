import { useEffect, useState } from 'react'
import { loginEmail } from './staffLogin'
import { local, supa, rpc } from './api'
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
export function Auth({ login, slug }: { login: (name?: string) => Promise<void>; slug: string }) {
  const [tokens, queue] = useState<number[]>([])
  const [challenge, set] = useState<{ id: string; qr?: string }>(),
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
  async function auth(x: Input) {
    if (local) return login(String(x.account))
    if (!supa) throw Error('Configure Supabase to sign in')
    if (challenge) {
      const { error } = await supa.auth.mfa.challengeAndVerify({
        factorId: challenge.id,
        code: String(x.code),
      })
      if (error) throw Error('Check the code and retry')
    } else {
      const { error } = await supa.auth.signInWithPassword({
        email: loginEmail(String(x.email), home),
        password: String(x.password),
      })
      if (error) throw Error('Check your sign-in details')
      const { data } = await supa.auth.mfa.listFactors()
      if (data?.totp.length) {
        set({ id: data.totp[0].id })
        return
      }
    }
    try {
      await login()
    } catch (err) {
      if ((err as Error).message !== 'MFA required') throw err
      const { data, error } = await supa.auth.mfa.enroll({ factorType: 'totp' })
      if (error) throw error
      set({ id: data.id, qr: data.totp.qr_code })
    }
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
        <h1>{centre?.name || t('Welcome back')}</h1>
        {centre ? (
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
        <Form
          key={challenge?.id || 'login'}
          submit={centre ? 'Sign in to book' : 'Sign in'}
          fields={
            local
              ? [['account', 'Pilot account', Object.entries(accounts), 'owner']]
              : challenge
                ? [['code', 'Authenticator code']]
                : [
                    ['email', home ? 'Username, email or staff ID' : 'Email or staff ID', 'text'],
                    ['password', 'Password', 'password'],
                  ]
          }
          save={auth}
        />
        {!local && !challenge && (
          <a className="link" href={'/activate?staff' + (home ? '&centre=' + encodeURIComponent(home) : '')}>
            {t('Temporary password')}
          </a>
        )}
        {challenge && (
          <Button variant="ghost" onClick={() => set(undefined)}>
            {t('Back')}
          </Button>
        )}
        <small>{t('Synthetic data only')}</small>
      </section>
    </main>
  )
}
