import { useState } from 'react'
import { Button, Load, Form } from './ui'
import { useData, money } from './api'
import type { Centre, Run } from './types'
import { t } from './i18n'
type Policy = {
  methods: string[]
  credit: boolean
  footer: string
  logo: string
}
export function BillingSettings({ branch, run }: { branch: string; run: Run }) {
  const query = useData<Policy>('billing_policy', branch)
  const [logo, setLogo] = useState<string>()
  return (
    <section className="panel stack">
      <h2>{t('Payment methods')}</h2>
      <Load query={query}>
        {(p) => (
          <form
            className="stack"
            key={p.methods.join() + p.footer}
            onSubmit={async (e) => {
              e.preventDefault()
              const form = new FormData(e.currentTarget)
              await run('till_settings', {
                footer: form.get('footer'),
                methods: ['Cash', ...form.getAll('method')],
                logo: logo ?? p.logo ?? '',
              })
            }}
          >
            <div className="permissions">
              {[
                'Cash',
                'Card',
                'Credit card',
                'Debit card',
                'Bank',
                'LankaQR',
                'Other QR',
                ...(p.credit ? ['Customer credit'] : []),
              ].map((method) => (
                <label key={method} className="check">
                  <input
                    name="method"
                    value={method}
                    type="checkbox"
                    disabled={method === 'Cash'}
                    defaultChecked={p.methods.includes(method)}
                  />
                  {t(method)}
                </label>
              ))}
            </div>
            <label>
              {t('Receipt footer')}
              <input name="footer" maxLength={200} defaultValue={p.footer} />
            </label>
            <label>
              {t('Logo')} · PNG ≤ 48 KB
              <input
                type="file"
                accept="image/png"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (!f) return
                  if (f.size > 48000 || f.type !== 'image/png') {
                    e.target.value = ''
                    window.alert(t('Invalid logo'))
                    return
                  }
                  const reader = new FileReader()
                  reader.onload = () => setLogo(String(reader.result))
                  reader.readAsDataURL(f)
                }}
              />
            </label>
            {!!(logo ?? p.logo) && (
              <div className="row">
                <img width={56} alt="" src={logo ?? p.logo} />
                <Button type="button" variant="ghost" onClick={() => setLogo('')}>
                  {t('Remove')}
                </Button>
              </div>
            )}
            <Button>{t('Save')}</Button>
          </form>
        )}
      </Load>
    </section>
  )
}
export function Plan({ centre, run }: { centre: Centre; run: Run }) {
  return (
    <details>
      <summary>
        {t('Plan')} · {centre.plan}
      </summary>
      <Form
        fields={[
          ['plan', 'Plan', 'text', centre.plan],
          ['credit', 'Customer credit', 'checkbox', centre.credit_feature, true],
        ]}
        save={async (x) => {
          await run('plan', x, centre.id)
        }}
      />
    </details>
  )
}
export function RegisterControls({ run }: { run: Run }) {
  const q = useData<{ holds: string[]; entries: number; size: number }>('catalogue', null)
  return (
    <details className="panel">
      <summary>
        {t('Medicine catalogue')} · {t('Database')}
      </summary>
      <Load query={q}>
        {(d) => (
          <div className="stack">
            <strong>
              {d.entries} {t('entries')} · {(d.size / 1048576).toFixed(1)} MB
            </strong>
            <Form
              fields={[
                ['number', 'Item number'],
                ['confirm', 'Block sales across all branches', 'checkbox'],
              ]}
              save={(x) => run('catalogue', { number: x.number, hold: true })}
              submit="Catalogue hold"
            />
            {d.holds.map((n) => (
              <div className="row" key={n}>
                <strong>{n}</strong>
                <Button
                  variant="outline"
                  onClick={() =>
                    window.confirm(t('Release hold?')) && run('catalogue', { number: n, hold: false })
                  }
                >
                  {t('Release')}
                </Button>
              </div>
            ))}
          </div>
        )}
      </Load>
    </details>
  )
}
export function Breakdown({ centre: c }: { centre: Centre }) {
  return (
    c.breakdown && (
      <details>
        <summary>
          {t('Payments')} · {c.name}
        </summary>
        {Object.entries(c.breakdown).map(([name, v]) => (
          <p key={name}>
            {t(name)} · LKR {money(v)}
          </p>
        ))}
        <b>
          {t('Outstanding')} · LKR {money(c.outstanding || 0)}
        </b>
      </details>
    )
  )
}
