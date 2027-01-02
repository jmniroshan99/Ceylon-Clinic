import { useState } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowDownUp,
  Building2,
  ChevronRight,
  ClipboardCopy,
  CornerUpLeft,
  Package,
  ShieldCheck,
  Users,
} from 'lucide-react'
import { t } from './i18n'
import { money } from './api'
import { Button, Empty, Modal, Tag, Find } from './ui'
import {
  actionName,
  columns,
  fields,
  metric,
  stamp,
  thresholds,
  type Centre,
  type Event,
  type Worker,
  type Review,
  type Period,
  type warnings,
} from './monitor'
import type { Run } from './types'
import { Bars, Donut, Hours } from './MonitorCharts'
import type { Summary } from './monitor'

export function Pager({ page, change, next }: { page: number; change: (n: number) => void; next: boolean }) {
  return (
    <div className="mon-page">
      <Button variant="outline" disabled={!page} onClick={() => change(page - 1)}>
        {t('Previous')}
      </Button>
      {page + 1}
      <Button variant="outline" disabled={!next} onClick={() => change(page + 1)}>
        {t('Next')}
      </Button>
    </div>
  )
}
export function Comparison({ rows, open }: { rows: Centre[]; open: (id: string) => void }) {
  const [keys, select] = useState(['name', 'gross', 'bills', 'refunds', 'net', 'growth', 'active']),
    [search, set] = useState(''),
    [sort, order] = useState('net'),
    [desc, reverse] = useState(true),
    [page, change] = useState(0),
    [custom, show] = useState(false)
  const val = (c: Centre) => {
    const m = metric(c, sort)
    return typeof m === 'number'
      ? m
      : sort === 'last_activity'
        ? c.last_activity || ''
        : m === '—'
          ? null
          : /^[+-]?[0-9,.]+%?$/.test(m)
            ? parseFloat(m.replaceAll(',', ''))
            : m
  }
  const sorted = rows
    .filter((c) => c.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => {
      const x = val(a),
        y = val(b)
      if (x == null || y == null) return Number(x == null) - Number(y == null)
      return (
        (desc ? -1 : 1) *
        (typeof x === 'number' && typeof y === 'number'
          ? x - y
          : String(x).localeCompare(String(y), undefined, { numeric: true }))
      )
    })
  const by = (k: string) => {
    reverse(k !== sort || !desc)
    order(k)
    change(0)
  }
  return (
    <section className="panel mon-compare">
      <div className="row">
        <h2>
          {t('Centre comparison')} <small>· LKR</small>
        </h2>
        <div className="mon-tools">
          <Find
            value={search}
            set={(s) => {
              set(s)
              change(0)
            }}
            placeholder="Search centres"
          />
          <select aria-label={t('Sort by')} value={sort} onChange={(e) => by(e.target.value)}>
            {Object.keys(columns).map((k) => (
              <option key={k} value={k}>
                {t(columns[k])}
              </option>
            ))}
          </select>
          <Button variant="outline" aria-label={t('Reverse order')} onClick={() => by(sort)}>
            <ArrowDownUp size={15} />
          </Button>
          <Button variant="outline" onClick={() => show(true)}>
            {t('Columns')}
          </Button>
        </div>
      </div>
      {custom && (
        <Modal title="Columns" close={() => show(false)}>
          <div className="mon-checks">
            {Object.entries(columns)
              .slice(1)
              .map(([k, v]) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={keys.includes(k)}
                    onChange={(e) => select(e.target.checked ? [...keys, k] : keys.filter((x) => x !== k))}
                  />
                  {t(v)}
                </label>
              ))}
          </div>
          <Button onClick={() => show(false)}>{t('Done')}</Button>
        </Modal>
      )}
      {!sorted.length ? (
        <Empty />
      ) : (
        <div className="mon-scroll">
          <table>
            <thead>
              <tr>
                {keys.map((k) => (
                  <th key={k}>
                    <button onClick={() => by(k)}>
                      {t(columns[k])}
                      {sort === k ? (desc ? ' ↓' : ' ↑') : ''}
                    </button>
                  </th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {sorted.slice(page * 10, page * 10 + 10).map((c) => (
                <tr key={c.id} onClick={() => open(c.id)}>
                  {keys.map((k) => (
                    <td key={k} data-label={t(columns[k])}>
                      {k === 'name' ? (
                        <button className="mon-site" onClick={() => open(c.id)}>
                          <Building2 size={17} />
                          <span>
                            {c.name}
                            <small>{t(c.district)}</small>
                          </span>
                        </button>
                      ) : k === 'active' ? (
                        <Tag tone={c.active ? 'green' : 'amber'}>{metric(c, k)}</Tag>
                      ) : k === 'growth' ? (
                        <strong className={!c.previous ? '' : c.net >= c.previous ? 'mon-green' : 'mon-red'}>
                          {metric(c, k)}
                        </strong>
                      ) : (
                        metric(c, k)
                      )}
                    </td>
                  ))}
                  <td>
                    <ChevronRight size={16} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sorted.length > 10 && <Pager page={page} change={change} next={sorted.length > (page + 1) * 10} />}
    </section>
  )
}
export function Details({ c, data }: { c: Centre; data: Summary }) {
  const sections = [
    [
      'Financial performance',
      'gross bills average net refunds returned discount expenses collected outstanding variance cogs profit margin',
    ],
    ...(c.mode !== 'Clinic'
      ? [
          ['Inventory today', 'items units purchase retail low empty_stock expired d30 d60 d90'],
          ['Stock movements', 'received transferred adjustments damaged supplier_returns'],
        ]
      : []),
    ...(c.mode !== 'Pharmacy'
      ? [['Clinic performance', 'visits completed cancelled registrations returning_patients services']]
      : []),
  ]
  return (
    <>
      <section className="panel mon-identity">
        {c.logo ? <img width="54" alt="" src={c.logo} /> : <Building2 size={32} />}
        <div>
          <h2>
            {c.name} <Tag tone={c.active ? 'green' : 'amber'}>{t(c.active ? 'Active' : 'Suspended')}</Tag>
          </h2>
          <small>
            {t(c.mode)} · {t(c.district)} · {c.admins || t('No active administrator')} · {t('Last activity')}{' '}
            {stamp(c.last_activity)}
          </small>
        </div>
      </section>
      <div className="mon-two">
        {sections.map(([label, keys]) => (
          <section className="panel" key={label}>
            <h2>{t(label)}</h2>
            <dl className="mon-details">
              {keys.split(' ').map((k) => (
                <div key={k}>
                  <dt>{t(fields[k])}</dt>
                  <dd>{metric(c, k)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <div className="mon-two">
        <Hours hours={data.hours} />
        {c.mode !== 'Clinic' && (
          <Donut
            title="Inventory status"
            parts={{
              'Above reorder level': (c.items || 0) - (c.low || 0),
              'Low stock': (c.low || 0) - (c.empty_stock || 0),
              'Out of stock': c.empty_stock || 0,
            }}
          />
        )}
      </div>
      {c.mode !== 'Clinic' && (
        <div className="mon-two">
          <Bars title="Top products · billed units" values={data.products.map((p) => [p.name, p.units])} />
          <Bars title="Slow-moving products" values={data.slow.map((p) => [p.name, p.units])} />
        </div>
      )}
    </>
  )
}
export function Stream({
  events,
  names,
  table = false,
}: {
  events: Event[]
  names: Map<string, string>
  table?: boolean
}) {
  const [item, show] = useState<Event>(),
    [copied, copy] = useState('')
  const who = (e: Event) => e.employee || t(e.role || 'System')
  const icon = (e: Event) =>
    e.result === 'failed'
      ? AlertTriangle
      : e.category === 'Security'
        ? ShieldCheck
        : e.category === 'Inventory'
          ? Package
          : e.category === 'Refunds'
            ? CornerUpLeft
            : e.category === 'Staff'
              ? Users
              : Activity
  const status = (e: Event) => (
    <Tag tone={e.result === 'ok' ? 'green' : 'red'}>{t(e.result === 'ok' ? 'Success' : 'Failed')}</Tag>
  )
  return (
    <>
      {!events.length ? (
        <Empty />
      ) : table ? (
        <div className="mon-scroll">
          <table>
            <thead>
              <tr>
                {['Date', 'Centre', 'Staff', 'Action', 'Result'].map((v) => (
                  <th key={v}>{t(v)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id} onClick={() => show(e)}>
                  <td data-label={t('Date')}>{stamp(e.at)}</td>
                  <td data-label={t('Centre')}>{names.get(e.branch) || t('Platform')}</td>
                  <td data-label={t('Staff')}>{who(e)}</td>
                  <td data-label={t('Action')}>
                    <button className="link" onClick={() => show(e)}>
                      {actionName(e)}
                    </button>
                  </td>
                  <td data-label={t('Result')}>{status(e)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        events.map((e) => {
          const Icon = icon(e)
          return (
            <button
              className="mon-event"
              key={e.id}
              onClick={() => {
                show(e)
                copy('')
              }}
            >
              <span className={'mon-mark ' + (e.result === 'failed' ? 'risk' : e.category)}>
                <Icon size={17} />
              </span>
              <span>
                <b>{actionName(e)}</b>
                <small>
                  {who(e)} · {names.get(e.branch) || t('Platform')}
                  {e.invoice ? ' · #' + e.invoice : ''}
                  {e.amount != null ? ' · LKR ' + money(e.amount) : ''}
                </small>
              </span>
              <span>
                <small>{stamp(e.at)}</small>
                {status(e)}
              </span>
            </button>
          )
        })
      )}
      {item && (
        <Modal title="Activity details" close={() => show(undefined)}>
          <div className="mon-info stack">
            <h2>
              {actionName(item)} {status(item)}
            </h2>
            <p>
              {stamp(item.at)} · {names.get(item.branch) || t('Platform')}
            </p>
            <p>{[who(item), item.code, item.employee && t(item.role)].filter(Boolean).join(' · ')}</p>
            {item.invoice && (
              <b>
                {t('Invoice')} #{item.invoice}
              </b>
            )}
            {item.amount != null && (
              <p>
                LKR {money(item.amount)} · {t(item.payment || item.operation || '')}
              </p>
            )}
            {item.approval && (
              <p>
                {t('Current status')} · {t(item.approval)}
              </p>
            )}
            {item.reason && <p>{t(item.reason)}</p>}
            {item.stock_delta && (
              <p>
                {item.stock_delta.item_no} · {item.stock_delta.before_qty} → {item.stock_delta.after_qty} (
                {item.stock_delta.qty})
              </p>
            )}
            {!!item.changes.length && (
              <small>
                {t('Recorded fields')} · {item.changes.join(', ')}
              </small>
            )}
            <details>
              <summary>{t('Advanced details')}</summary>
              {[
                ['Actor ID', item.actor],
                ['Request ID', item.request],
              ].map(
                ([k, v]) =>
                  v && (
                    <Button
                      key={k}
                      variant="outline"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(v)
                          copy(k)
                        } catch {
                          copy('error')
                        }
                      }}
                    >
                      {t(k)} · {v}
                      <ClipboardCopy size={14} />
                    </Button>
                  ),
              )}
              {copied && <small>{t(copied === 'error' ? 'Copy failed' : 'Copied')}</small>}
            </details>
          </div>
        </Modal>
      )}
    </>
  )
}
export function Workers({ rows }: { rows: Worker[] }) {
  const [detail, select] = useState<Worker>()
  return (
    <>
      {rows.map((w, i) => (
        <button key={i} className="mon-event" onClick={() => select(w)}>
          <span className="mon-mark Staff">
            <Users size={16} />
          </span>
          <span>
            <b>{w.employee}</b>
            <small>
              {w.code} · {t(w.role)} · {w.centre}
            </small>
          </span>
          <span>
            <b>{w.bills ? 'LKR ' + money(w.gross) : w.consultations || w.received || '—'}</b>
            <small>
              {w.bills
                ? w.bills + ' ' + t('Bills')
                : t(w.consultations ? 'Consultations' : w.received ? 'Stock entries' : 'View details')}
            </small>
          </span>
        </button>
      ))}
      {!rows.length && <Empty />}
      {detail && (
        <Modal title="Staff performance" close={() => select(undefined)}>
          <h2>{detail.employee}</h2>
          <p>
            {detail.centre} · {detail.code} · {t(detail.role)}
          </p>
          <dl className="mon-details">
            {Object.entries({
              bills: 'Bills',
              gross: 'Gross sales',
              average: 'Average bill',
              discount: 'Discounts',
              requests: 'Refund requests',
              cancelled: 'Cancelled bills',
              shifts: 'Shifts',
              duration: 'Closed shift hours',
              received: 'Stock entries',
              approvals: 'Approvals',
              consultations: 'Consultations',
              failures: 'Failed actions',
            }).map(([k, v]) => (
              <div key={k}>
                <dt>{t(v)}</dt>
                <dd>
                  {['gross', 'discount', 'average'].includes(k)
                    ? 'LKR ' + money(detail[k] || 0)
                    : detail[k] || 0}
                </dd>
              </div>
            ))}
            {(['opened', 'closed', 'last_login', 'last_activity'] as const).map((k, i) => (
              <div key={k}>
                <dt>{t(['First opening', 'Last closing', 'Last sign-in', 'Last activity'][i])}</dt>
                <dd>{stamp(detail[k])}</dd>
              </div>
            ))}
          </dl>
        </Modal>
      )}
    </>
  )
}
type Warning = ReturnType<typeof warnings>[number]
export function Alerts({
  list,
  reviews,
  period,
  run,
  centres,
}: {
  list: Warning[]
  reviews: Review[]
  period: Period
  run: Run
  centres: Centre[]
}) {
  const [alert, select] = useState<Warning>(),
    [config, configure] = useState<Centre>()
  async function save(form: HTMLFormElement) {
    const values = Object.fromEntries(new FormData(form))
    if (config) {
      if (await run('audit', { view: 'policy', ...period, policy: values }, config.id)) configure(undefined)
    } else if (
      alert &&
      (await run('audit', { view: 'resolve', ...period, kind: alert.kind, ...values }, alert.centre.id))
    )
      select(undefined)
  }
  return (
    <section className="panel">
      <div className="row">
        <h2>{t('Alerts & security')}</h2>
        <Button variant="outline" onClick={() => configure(centres[0])}>
          {t('Thresholds')}
        </Button>
      </div>
      <small>{t('Review status applies to this date range.')}</small>
      {list.map((a) => {
        const latest = reviews.find((r) => r.branch === a.centre.id && r.kind === a.kind)
        return (
          <button className="mon-event" key={a.centre.id + a.kind} onClick={() => select(a)}>
            <span className={'mon-mark ' + (a.critical ? 'risk' : 'warn')}>
              <AlertTriangle size={17} />
            </span>
            <span>
              <b>{t(a.label)}</b>
              <small>
                {a.centre.name} · {t(a.critical ? 'Critical' : 'Review')}
              </small>
            </span>
            <Tag tone={latest?.decision === 'Resolved' ? 'green' : 'amber'}>
              {t(latest?.decision || 'Open')}
            </Tag>
          </button>
        )
      })}
      {!list.length && <Empty />}
      {!!reviews.length && (
        <details>
          <summary>{t('Review history')}</summary>
          {reviews.map((r, i) => (
            <div className="mon-history" key={i}>
              <b>
                {centres.find((c) => c.id === r.branch)?.name} · {t(r.kind)} · {t(r.decision)}
              </b>
              <small>
                {r.reviewer} · {stamp(r.at)}
              </small>
              <p>{r.note}</p>
            </div>
          ))}
        </details>
      )}
      {(config || alert) && (
        <Modal
          title={config ? 'Thresholds' : 'Review alert'}
          close={() => {
            configure(undefined)
            select(undefined)
          }}
        >
          <form
            key={config?.id}
            className="mon-form stack"
            onSubmit={(e) => {
              e.preventDefault()
              void save(e.currentTarget)
            }}
          >
            {config ? (
              <>
                <select
                  aria-label={t('Centre')}
                  value={config.id}
                  onChange={(e) => configure(centres.find((c) => c.id === e.target.value))}
                >
                  {centres.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                {Object.entries(thresholds).map(([k, v]) => (
                  <label key={k}>
                    {t(v)}
                    <input
                      name={k}
                      type="number"
                      min={k === 'variance' ? 0 : 1}
                      max={
                        k === 'hours'
                          ? 168
                          : k === 'adjustment'
                            ? 10000000
                            : k === 'variance'
                              ? 100000000
                              : k === 'failures'
                                ? 10000
                                : 100
                      }
                      step={k === 'variance' ? 0.01 : 1}
                      required
                      defaultValue={config.policy[k]}
                    />
                  </label>
                ))}
              </>
            ) : (
              alert && (
                <>
                  <h2>{t(alert.label)}</h2>
                  <p>{alert.centre.name}</p>
                  <select name="decision">
                    {['Acknowledged', 'Resolved', 'Reopened'].map((k) => (
                      <option key={k} value={k}>
                        {t(k)}
                      </option>
                    ))}
                  </select>
                  <label>
                    {t('Review note')}
                    <textarea
                      name="note"
                      required
                      maxLength={300}
                      placeholder={t('Exclude patient and payment details')}
                    />
                  </label>
                </>
              )
            )}
            <Button>{t('Save')}</Button>
          </form>
        </Modal>
      )}
    </section>
  )
}
