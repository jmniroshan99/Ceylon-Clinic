import { useEffect, useState } from 'react'
import {
  BadgeCheck,
  Wallet,
  ReceiptText,
  Undo2,
  TrendingUp,
  TrendingDown,
  Minus,
  type LucideIcon,
} from 'lucide-react'
import { money, useData, date, time } from './api'
import { t } from './i18n'
import { Load } from './ui'
import { CashAction, Journal } from './Payments'
import {
  cents,
  shiftLabels,
  shiftValues,
  type Charts,
  type ReceiptPage,
  type ShiftSummary,
  type Series,
} from './transactionMath'
import type { Props, Stock } from './types'

function Metric({
  title,
  value,
  count,
  icon: Icon,
  children,
}: {
  title: string
  value: number
  count?: boolean
  icon: LucideIcon
  children: React.ReactNode
}) {
  const [shown, setShown] = useState(value)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(value)
      return
    }
    const begin = performance.now()
    let id = requestAnimationFrame(tick)
    function tick(now: number) {
      const progress = Math.min(1, Math.max(0, now - begin) / 320)
      setShown(value * (1 - (1 - progress) ** 3))
      if (progress < 1) id = requestAnimationFrame(tick)
    }
    return () => cancelAnimationFrame(id)
  }, [value])
  return (
    <article>
      <div>
        <i>
          <Icon size={18} />
        </i>
        {t(title)}
      </div>
      <strong aria-label={count ? String(value) : 'LKR ' + money(value)}>
        <span aria-hidden>
          {!count && <em>LKR </em>}
          {count ? Math.round(shown) : money(shown)}
        </span>
      </strong>
      <div className="tx-caption">{children}</div>
    </article>
  )
}
export function Metrics({ today: v }: { today: NonNullable<ReceiptPage['today']> }) {
  const sales = cents(v.gross) - cents(v.refunds),
    delta = sales - cents(v.previous)
  const cash = cents(v.tenders.Cash || 0),
    total = Object.values(v.tenders).reduce((n, v) => n + cents(v), 0)
  const Trend = delta > 0 ? TrendingUp : delta < 0 ? TrendingDown : Minus
  return (
    <section className="tx-metrics" aria-label={t('Today')}>
      <Metric title="Total sales today" value={sales / 100} icon={BadgeCheck}>
        <span className={delta < 0 ? 'tx-down' : 'tx-up'}>
          <Trend size={14} />
          {delta > 0 ? '+' : ''}
          {money(delta / 100)}
        </span>{' '}
        {t('vs yesterday')}
      </Metric>
      <Metric title="Total receipts" value={v.receipts} count icon={ReceiptText}>
        {t('Average bill')} · LKR {money(v.receipts ? v.gross / v.receipts : 0)}
      </Metric>
      <Metric title="Total collections" value={total / 100} icon={Wallet}>
        <details>
          <summary>
            <span>
              {t('Cash')} {money(cash / 100)}
            </span>{' '}
            <span>
              {t('Non-cash')} {money((total - cash) / 100)}
            </span>
          </summary>
          {Object.entries(v.tenders).map(([m, n]) => (
            <div key={m}>
              {t(m)} · {money(n)}
            </div>
          ))}
        </details>
      </Metric>
      <Metric title="Refunds & pending" value={v.refunds} icon={Undo2}>
        {v.pending} {t('Pending requests')} · {t('All dates')}
      </Metric>
    </section>
  )
}

function Bars({
  title,
  values,
  order = false,
  units = false,
}: {
  title: string
  values?: Series
  order?: boolean
  units?: boolean
}) {
  const list = Object.entries(values || {}).sort(([a, x], [b, y]) =>
    order ? a.localeCompare(b, undefined, { numeric: true }) : y - x,
  )
  const max = list.reduce((n, [, v]) => Math.max(v, n), 1)
  return (
    <div>
      <b>{t(title)}</b>
      <div className="tx-bars" tabIndex={0}>
        {!list.length && <small>{t('No records yet')}</small>}
        {list.map(([k, v]) => (
          <div key={k}>
            <span>
              {title === 'Daily sales'
                ? date(k)
                : title === 'Hourly sales'
                  ? k.padStart(2, '0') + ':00'
                  : title === 'Payment methods'
                    ? t(k)
                    : k}
            </span>
            <div>
              <i style={{ width: (100 * v) / max + '%' }} />
            </div>
            <b>{units ? v : money(v)}</b>
          </div>
        ))}
      </div>
    </div>
  )
}
export function Analytics({ charts: c, admin }: { charts: Charts; admin: boolean }) {
  return (
    <section className="tx-analysis">
      <p>
        {t('Filtered receipts')} · LKR · {t('Average bill')} {money(c.average)} · {t('Refunds')} (
        {c.refundCount}) {money(c.refunds)}
      </p>
      <Bars title="Daily sales" values={c.daily} order />
      <Bars title="Hourly sales" values={c.hourly} order />
      <Bars title="Payment methods" values={c.methods} />
      <Bars title="Top items by units sold" values={c.products} units />
      {admin && <Bars title="Cashier performance" values={c.staff} />}
    </section>
  )
}

type JournalData = Pick<Stock, 'buyers' | 'shifts' | 'methods' | 'staff' | 'journal'> & {
  reconciliation: ShiftSummary[]
}
export function CashPanel({ role, branch, session, run }: Props) {
  const [chosen, pick] = useState('')
  const q = useData<JournalData>('stock', branch.id, { receipts: 'journal' })
  return (
    <Load query={q}>
      {(data) => {
        const s = data.reconciliation.find((x) => x.id === chosen) || data.reconciliation[0]
        return (
          <div className="stack tx-cash">
            <div className="row">
              <b>{t('Shift report')} · LKR</b>
              {s && (
                <select aria-label={t('Shift report')} value={s.id} onChange={(e) => pick(e.target.value)}>
                  {data.reconciliation.map((x) => (
                    <option value={x.id} key={x.id}>
                      {data.staff[x.actor]} · {date(x.opened)} {time(x.opened)} ·{' '}
                      {x.closed ? date(x.closed) + ' ' + time(x.closed) : t('Shift open')}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {s ? (
              <div className="tx-reconcile">
                {shiftValues(s).map((v, i) => (
                  <div key={i}>
                    <small>{t(shiftLabels[i])}</small>
                    <strong>{v === null ? '—' : i === 9 ? v : money(v)}</strong>
                  </div>
                ))}
              </div>
            ) : (
              <small>{t('No records yet')}</small>
            )}
            {data.shifts.length > 0 && !branch.denied?.includes('Create') && (
              <div className="tx-tools">
                <CashAction kind="Expense" run={run} />
                <CashAction kind="Withdrawal" run={run} />
              </div>
            )}
            <Journal
              data={data}
              run={run}
              uid={session.uid}
              admin={role === 'Admin'}
              denied={branch.denied}
              expanded
            />
          </div>
        )
      }}
    </Load>
  )
}
