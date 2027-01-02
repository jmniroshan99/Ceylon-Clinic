import { useState } from 'react'
import { Banknote, ChartNoAxesCombined, ReceiptText, Building2 } from 'lucide-react'
import { t } from './i18n'
import { date, money } from './api'
import { Empty } from './ui'
import { days, growth, percent, shift, sum, type Period, type Summary } from './monitor'

const palette = ['#008577', '#5186d9', '#f3b34b', '#956ad1', '#da7288', '#47aab7']
const short = (n: number) =>
  new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
export function Cards({ data, compare }: { data: Summary; compare: boolean }) {
  const rows = data.centres,
    total = (k: string) => sum(rows, k),
    bills = total('bills'),
    delta = growth(total('net'), total('previous'))
  const cards = [
    {
      title: 'Gross sales',
      value: money(total('gross')),
      icon: Banknote,
      caption: t('Refunds') + ' · ' + money(total('refunds')),
      currency: true,
    },
    {
      title: 'Net sales',
      value: money(total('net')),
      icon: ChartNoAxesCombined,
      caption:
        compare && delta !== null
          ? percent(delta) + ' ' + t('vs previous period')
          : t('Discounts') + ' · ' + money(total('discount')),
      currency: true,
    },
    {
      title: 'Transactions',
      value: bills,
      icon: ReceiptText,
      caption: t('Average bill') + ' · ' + (bills ? money(total('gross') / bills) : '—'),
    },
    {
      title: 'Active centres',
      value: rows.filter((c) => c.active).length + ' / ' + rows.length,
      icon: Building2,
      caption: total('enabled') + ' ' + t('Enabled staff'),
    },
  ]
  return (
    <div className="mon-kpis">
      {cards.map(({ icon: Icon, title, value, caption, currency }, i) => (
        <article className="panel" key={title}>
          <div>
            <span>
              <Icon size={18} />
            </span>
            {t(title)}
          </div>
          <strong>
            {currency && <small>LKR </small>}
            {value}
          </strong>
          <small
            className={i === 1 && compare && delta !== null ? (delta < 0 ? 'mon-red' : 'mon-green') : ''}
          >
            {caption}
          </small>
        </article>
      ))}
    </div>
  )
}
export function Trend({ data, period, compare }: { data: Summary; period: Period; compare: boolean }) {
  const [mode, set] = useState('Net sales'),
    [hover, focus] = useState<number>()
  const n = days(period),
    month = mode === 'Monthly sales',
    key = mode === 'Refunds' ? 'refunds' : 'net'
  const all = new Map(data.daily.map((d) => [d.dt, d[key]]))
  const buckets = new Map<string, { now: number; prev: number; label: string }>()
  for (let i = 0; i < n; i++) {
    const d = shift(period.from, i),
      id = month ? d.slice(0, 7) : d
    const row = buckets.get(id) ?? { now: 0, prev: 0, label: month ? id : date(d).slice(0, 5) }
    row.now += all.get(d) ?? 0
    row.prev += all.get(shift(d, -n)) ?? 0
    buckets.set(id, row)
  }
  const values = [...buckets.values()],
    width = 510,
    h = 156
  const points = values.flatMap((d) => (compare ? [d.now, d.prev] : [d.now])),
    min = Math.min(0, ...points),
    max = Math.max(0, ...points)
  const x = (i: number) =>
    month || values.length === 1 ? (width * (i + 0.5)) / values.length : (width * i) / (values.length - 1)
  const y = (v: number) => h - (h * (v - min)) / (max - min || 1)
  const line = (field: 'now' | 'prev') =>
    values.map((v, i) => (i ? 'L' : 'M') + x(i) + ',' + y(v[field])).join(' ')
  const selected = hover == null ? null : values[hover]
  return (
    <section className="panel mon-chart">
      <div className="row">
        <h2>
          {t('Sales trend')} <small> LKR</small>
        </h2>
        <select aria-label={t('Chart')} value={mode} onChange={(e) => set(e.target.value)}>
          {['Net sales', 'Monthly sales', 'Refunds'].map((k) => (
            <option key={k} value={k}>
              {t(k)}
            </option>
          ))}
        </select>
      </div>
      {max === min ? (
        <Empty text="No activity in this period" />
      ) : (
        <>
          <div className="mon-key">
            <i />
            {t('Selected period')}
            {compare && (
              <>
                <i />
                {t('Previous period')}
              </>
            )}
          </div>
          <svg
            viewBox="-58 -15 586 207"
            role="img"
            aria-label={t(mode)}
            onMouseLeave={() => focus(undefined)}
          >
            <defs>
              <linearGradient id="mon-fill" x1="0" y1="0" x2="0" y2="1">
                <stop stopColor="#099e89" stopOpacity=".2" />
                <stop offset="1" stopColor="#099e89" stopOpacity=".01" />
              </linearGradient>
            </defs>
            {[0, 1, 2, 3, 4].map((i) => (
              <g key={i}>
                <line
                  x1={0}
                  x2={width}
                  y1={(i * h) / 4}
                  y2={(i * h) / 4}
                  stroke="#dce7ec"
                  strokeDasharray="4 4"
                />
                <text textAnchor="end" x={-10} y={(i * h) / 4 + 4}>
                  {short(max - (i * (max - min)) / 4)}
                </text>
              </g>
            ))}
            {!month && (
              <>
                {compare && (
                  <path d={line('prev')} fill="none" stroke="#8faac8" strokeDasharray="6 5" strokeWidth="2" />
                )}
                <path
                  d={line('now') + ' L' + x(values.length - 1) + ',' + y(0) + ' L' + x(0) + ',' + y(0) + ' Z'}
                  fill="url(#mon-fill)"
                />
                <path d={line('now')} stroke="#008577" strokeWidth="3" fill="none" strokeLinejoin="round" />
              </>
            )}
            {values.map((v, i) => (
              <g key={i}>
                {month ? (
                  <rect
                    x={x(i) - (width / values.length) * 0.26}
                    y={Math.min(y(v.now), y(0))}
                    width={(width / values.length) * 0.52}
                    height={Math.abs(y(v.now) - y(0))}
                    fill="#008577"
                    rx="3"
                  />
                ) : (
                  (values.length <= 14 || i === hover) && (
                    <circle cx={x(i)} cy={y(v.now)} r="4" fill="white" stroke="#008577" strokeWidth={2.5} />
                  )
                )}
                {month && compare && <circle cx={x(i)} cy={y(v.prev)} r="4" fill="#8faac8" />}
                {i % Math.ceil(values.length / 7) === 0 && (
                  <text textAnchor="middle" x={x(i)} y={h + 23}>
                    {v.label}
                  </text>
                )}
                <rect
                  x={x(i) - width / values.length / 2}
                  y={0}
                  width={width / values.length + 1}
                  height={h + 8}
                  fill="transparent"
                  onPointerEnter={() => focus(i)}
                  onClick={() => focus(i)}
                />
              </g>
            ))}
          </svg>
          {selected && (
            <div className="mon-tip">
              {selected.label} · LKR {money(selected.now)}
              {compare ? ' / ' + money(selected.prev) : ''}
            </div>
          )}
        </>
      )}
    </section>
  )
}
export function Donut({
  title,
  parts,
  currency = false,
}: {
  title: string
  parts: Record<string, number>
  currency?: boolean
}) {
  const entries = Object.entries(parts)
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1]),
    total = entries.reduce((s, [, v]) => s + v, 0)
  let offset = 0
  return (
    <section className="panel">
      <h2>{t(title)}</h2>
      {currency && <small>{t('Recorded at checkout · before refunds')}</small>}
      {total ? (
        <div className="mon-donut">
          <svg viewBox="0 0 170 170" role="img" aria-label={t(title)}>
            {entries.map(([k, v], i) => {
              const start = offset
              offset += (v / total) * 100
              return (
                <circle
                  key={k}
                  cx="85"
                  cy="85"
                  r="70"
                  transform="rotate(-90 85 85)"
                  pathLength="100"
                  fill="none"
                  stroke={palette[i % palette.length]}
                  strokeWidth="21"
                  strokeDasharray={(v / total) * 100 + ' 100'}
                  strokeDashoffset={-start}
                >
                  <title>
                    {t(k)} · {money(v)}
                  </title>
                </circle>
              )
            })}
            <text x="85" y="80" textAnchor="middle">
              {currency ? 'LKR' : t('Total')}
            </text>
            <text
              x="85"
              y="102"
              textAnchor="middle"
              style={{ fontSize: 20, fontWeight: 700, fill: '#162e43' }}
            >
              {short(total)}
            </text>
          </svg>
          <div>
            {entries.map(([k, v], i) => (
              <div className="mon-slice" key={k}>
                <i style={{ background: palette[i % palette.length] }} />
                <span>{t(k)}</span>
                <b>{((v / total) * 100).toFixed(1)}%</b>
                <small>{currency ? money(v) : v}</small>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <Empty />
      )}
    </section>
  )
}
export function Bars({ title, values }: { title: string; values: [string, number][] }) {
  const max = Math.max(1, ...values.map((v) => Math.abs(v[1])))
  return (
    <section className="panel">
      <h2>{t(title)}</h2>
      {!values.length ? (
        <Empty />
      ) : (
        values.map(([name, n], i) => (
          <div key={i} className="mon-bar">
            <span>{name}</span>
            <b>{n.toLocaleString('en-US')}</b>
            <div>
              <div
                style={{ width: (Math.abs(n) * 100) / max + '%', background: n < 0 ? '#d14d52' : palette[0] }}
              />
            </div>
          </div>
        ))
      )}
    </section>
  )
}
export function Hours({ hours }: { hours: Record<string, number> }) {
  return (
    <section className="panel">
      <h2>{t('Bills by hour')}</h2>
      <small>Asia/Colombo</small>
      <div className="mon-hours">
        {Array.from({ length: 24 }, (_, i) => {
          const n = hours[i] || 0,
            ratio = n / Math.max(1, ...Object.values(hours))
          return (
            <div
              key={i}
              style={{
                background: 'rgba(0,123,105,' + (0.04 + 0.95 * ratio) + ')',
                color: ratio > 0.57 ? 'white' : '#17394a',
              }}
            >
              {String(i).padStart(2, '0')}h<b>{n}</b>
            </div>
          )
        })}
      </div>
    </section>
  )
}
