import { useState } from 'react'
import { Button, Load, Form } from './ui'
import { useData, money } from './api'
import type { Centre, Run } from './types'
import { t } from './i18n'
type Policy = {
  staff: { uid: string; label: string; role: string; denied: string[]; pay: boolean }[]
  methods: string[]
  credit: boolean
  footer: string
  logo: string
}
const rights = ['View', 'Create', 'Edit', 'Approve', 'Print', 'Export', 'Refund']
function base(role: string) {
  return rights.filter((a) =>
    a === 'Approve' || a === 'Export'
      ? role === 'Pharmacist'
      : a === 'Refund'
        ? ['Cashier', 'Pharmacist', 'Receptionist'].includes(role)
        : true,
  )
}
export function BillingSettings({ branch, run, team = false }: { branch: string; run: Run; team?: boolean }) {
  const query = useData<Policy>('billing_policy', branch)
  const [logo, setLogo] = useState<string>()
  return (
    <section className="panel stack">
      <h2>{t(team ? 'Staff permissions' : 'Payment methods')}</h2>
      <Load query={query}>
        {(p) =>
          team ? (
            <>
              <small>
                {t('Permissions apply within each role. Changes take effect on the next request.')}
              </small>
              {p.staff.map((staff) => (
                <details key={staff.uid + staff.role + staff.denied.join() + staff.pay} className="list">
                  <summary>
                    {staff.label} · {t(staff.role)}
                  </summary>
                  <form
                    className="stack"
                    onSubmit={async (e) => {
                      e.preventDefault()
                      const form = new FormData(e.currentTarget)
                      await run('permissions', {
                        id: staff.uid,
                        role: staff.role,
                        pay: form.has('pay'),
                        denied: base(staff.role).filter((a) => !form.has(a)),
                      })
                    }}
                  >
                    <div className="permissions">
                      {rights.map((a) => (
                        <label className="check" key={a}>
                          <input
                            type="checkbox"
                            name={a}
                            disabled={!base(staff.role).includes(a)}
                            defaultChecked={base(staff.role).includes(a) && !staff.denied.includes(a)}
                          />
                          {t(a)}
                        </label>
                      ))}
                    </div>
                    {staff.role === 'Receptionist' && (
                      <label className="check">
                        <input type="checkbox" name="pay" defaultChecked={staff.pay} />
                        {t('Allow service payments')}
                      </label>
                    )}
                    <Button>{t('Save permissions')}</Button>
                  </form>
                </details>
              ))}
            </>
          ) : (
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
          )
        }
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
