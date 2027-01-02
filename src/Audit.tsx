import { useState, lazy, Suspense } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  ChevronDown,
  Download,
  RefreshCw,
  Activity,
  ChartNoAxesCombined,
  Users,
  ShieldCheck,
  LayoutDashboard,
} from 'lucide-react'
import { date, day, useData, useDebounced, client } from './api'
import { Button, Heading, Modal, Load, Empty, Find } from './ui'
import { t } from './i18n'
import type { Props } from './types'
import { Cards, Donut, Trend, Bars } from './MonitorCharts'
import { Pager, Comparison, Details, Stream, Workers, Alerts } from './MonitorPanels'
import {
  days,
  ranges,
  sum,
  warnings,
  type Site,
  type Period,
  type Summary,
  type Review,
  type Worker,
  type Event,
} from './monitor'
import './monitor.css'
const Report = lazy(() => import('./MonitorReport'))
const tabs = ['Overview', 'Centre performance', 'Activity logs', 'Staff performance', 'Alerts & security']
const icons = [LayoutDashboard, ChartNoAxesCombined, Activity, Users, ShieldCheck]
function Picker({
  sites,
  selected,
  apply,
  close,
}: {
  sites: Site[]
  selected: string[]
  apply: (ids: string[]) => void
  close: () => void
}) {
  const [chosen, set] = useState(selected),
    [q, search] = useState(''),
    [filters, filter] = useState<Record<string, string>>({})
  const keys = ['district', 'organisation', 'mode', 'active'] as const
  const options = (c: Site, k: (typeof keys)[number]) =>
    k === 'active' ? (c.active ? 'Active' : 'Suspended') : c[k]
  const matches = sites.filter(
    (s) =>
      s.name.toLowerCase().includes(q.toLowerCase()) &&
      keys.every((k) => !filters[k] || filters[k] === options(s, k)),
  )
  return (
    <Modal title="Select centres" close={close}>
      <div className="stack mon-form">
        <Find value={q} set={search} placeholder="Search centres" />
        <div className="mon-filters">
          {keys.map((k, i) => (
            <label key={k}>
              {t(['District', 'Organisation', 'Mode', 'Status'][i])}
              <select value={filters[k] || ''} onChange={(e) => filter({ ...filters, [k]: e.target.value })}>
                <option value="">{t('All')}</option>
                {[...new Set(sites.map((s) => options(s, k)))].sort().map((v) => (
                  <option key={v} value={v}>
                    {t(v)}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <div className="row">
          <button className="link" onClick={() => set(matches.map((s) => s.id))}>
            {t('Select matching')} ({matches.length})
          </button>
          <button className="link" onClick={() => set([])}>
            {t('Clear')}
          </button>
        </div>
        <div className="mon-checks">
          {matches.map((c) => (
            <label key={c.id}>
              <input
                type="checkbox"
                checked={chosen.includes(c.id)}
                onChange={(e) => set(e.target.checked ? [...chosen, c.id] : chosen.filter((v) => v !== c.id))}
              />
              {c.name}
            </label>
          ))}
          {!matches.length && <Empty />}
        </div>
        <div className="row">
          <Button variant="outline" onClick={() => apply([])}>
            {t('All centres')}
          </Button>
          <Button disabled={!chosen.length} onClick={() => apply(chosen)}>
            {t('Apply')} ({chosen.length})
          </Button>
        </div>
      </div>
    </Modal>
  )
}
function Dates({ period, apply, close }: { period: Period; apply: (p: Period) => void; close: () => void }) {
  const [value, set] = useState(period)
  return (
    <Modal title="Custom date range" close={close}>
      <div className="mon-form stack">
        {(['from', 'to'] as const).map((k) => (
          <label key={k}>
            {t(k === 'from' ? 'From' : 'To')}
            <input
              type="date"
              max={day()}
              value={value[k]}
              onChange={(e) => set({ ...value, [k]: e.target.value })}
            />
          </label>
        ))}
        <small>{t('Select up to 366 days.')}</small>
        <Button
          disabled={!(days(value) > 0 && days(value) <= 366 && value.to <= day())}
          onClick={() => apply(value)}
        >
          {t('Apply')}
        </Button>
      </div>
    </Modal>
  )
}
export default function Audit(props: Props) {
  const auth = props.branch.id || null
  const scope = useData<{ version: number; sites: Site[] }>('audit', auth, { view: 'scope' })
  return (
    <Load query={scope}>
      {(v) =>
        v.version === 1 ? (
          <Dashboard {...props} sites={v.sites} />
        ) : (
          <p role="alert" className="notice">
            {t('Apply 18-audit-performance.sql to enable this dashboard.')}
          </p>
        )
      }
    </Load>
  )
}
function Dashboard(props: Props & { sites: Site[] }) {
  const { branch, role, sites } = props,
    owner = role === 'Super Admin',
    nav = useNavigate(),
    path = useLocation().pathname
  const focus = owner ? path.match(/^\/platform\/audit\/centre\/([^/]+)/)?.[1] : undefined
  const [selected, set] = useState<string[]>([]),
    [modal, show] = useState(''),
    [period, change] = useState(ranges()['Last 7 days']),
    [compare, toggle] = useState(true),
    [tab, setTab] = useState(0),
    [initialKind, setInitialKind] = useState('Business'),
    [busy, wait] = useState(false)
  function view(i: number, category = 'Business') {
    setInitialKind(category)
    setTab(i)
  }
  const ids = focus ? [focus] : selected
  const names = new Map(sites.map((c) => [c.id, c.name]))
  const active = sites.filter((s) => !ids.length || ids.includes(s.id))
  const title =
    active.length === 1 ? active[0].name : ids.length ? ids.length + ' ' + t('Centres') : t('All centres')
  const presets = ranges(),
    preset = Object.keys(presets).find((k) => presets[k].from === period.from && presets[k].to === period.to)
  function choose(ids: string[]) {
    set(ids)
    show('')
    if (focus) nav('/platform/audit')
  }
  function open(id: string) {
    if (owner) {
      nav('/platform/audit/centre/' + id)
      view(0)
      window.scrollTo(0, 0)
    } else view(1)
  }
  return (
    <div className="monitor">
      {focus && (
        <button className="link mon-back" onClick={() => nav('/platform/audit')}>
          <ArrowLeft size={15} />
          {t('Centre comparison')}
        </button>
      )}
      <Heading
        title={focus ? title : 'Audit & performance'}
        sub={owner && !focus ? 'Monitor sales, operations and access across centres' : branch.name || title}
      >
        <div className="mon-tools">
          <Button
            variant="outline"
            disabled={busy}
            onClick={async () => {
              wait(true)
              try {
                await client.invalidateQueries({ predicate: (q) => q.queryKey[3] === 'audit' })
              } finally {
                wait(false)
              }
            }}
          >
            <RefreshCw className={busy ? 'animate-spin' : ''} size={16} />
            {t('Refresh')}
          </Button>
          <Button disabled={!active.length} onClick={() => show('export')}>
            <Download size={16} />
            {t('Export report')}
          </Button>
        </div>
      </Heading>
      <div className="mon-tabs">
        {tabs.map((label, i) => {
          const Icon = icons[i]
          return (
            <button key={label} aria-pressed={i === tab} onClick={() => view(i)}>
              <Icon size={17} />
              {t(label)}
            </button>
          )
        })}
      </div>
      <div className="mon-controls">
        {owner && (
          <Button className="mon-picker" variant="outline" onClick={() => show('sites')}>
            <Building2 size={16} />
            {title}
            <ChevronDown size={15} />
          </Button>
        )}
        <label className="mon-range">
          <CalendarDays size={16} />
          <select
            aria-label={t('Date range')}
            value={preset || 'custom'}
            onChange={(e) => (e.target.value === 'custom' ? show('dates') : change(presets[e.target.value]))}
          >
            {Object.keys(presets).map((k) => (
              <option value={k} key={k}>
                {t(k)}
              </option>
            ))}
            <option value="custom">{t('Custom date range')}</option>
          </select>
        </label>
        <button className="mon-period" onClick={() => show('dates')}>
          {date(period.from)} – {date(period.to)}
        </button>
        {tab < 2 && (
          <label className="mon-toggle">
            <input type="checkbox" checked={compare} onChange={(e) => toggle(e.target.checked)} />
            {t('Compare previous period')}
          </label>
        )}
      </div>
      {modal === 'sites' && <Picker sites={sites} selected={ids} close={() => show('')} apply={choose} />}
      {modal === 'dates' && (
        <Dates
          period={period}
          close={() => show('')}
          apply={(p) => {
            change(p)
            show('')
          }}
        />
      )}
      {!active.length ? (
        <Empty />
      ) : (
        <Content
          key={JSON.stringify([ids, period, tab])}
          {...props}
          title={title}
          ids={ids}
          names={names}
          tab={tab}
          period={period}
          compare={compare}
          open={open}
          initialKind={initialKind}
          view={view}
          exporting={modal === 'export'}
          close={() => show('')}
        />
      )}
    </div>
  )
}
type Context = Props & {
  ids: string[]
  names: Map<string, string>
  title: string
  tab: number
  period: Period
  compare: boolean
  open: (id: string) => void
  initialKind: string
  view: (i: number, category?: string) => void
  exporting: boolean
  close: () => void
}
function Content(props: Context) {
  const { ids, branch, tab, period, compare, names, open, view, run } = props,
    b = branch.id || null
  const params = { ...period, ...(ids.length ? { sites: ids } : {}) }
  const [kind, filter] = useState(props.initialKind),
    [query, search] = useState(''),
    [table, layout] = useState(false),
    [limit, size] = useState(25),
    [advanced, set] = useState<Record<string, string>>({}),
    [cursors, page] = useState<{ at: string; id: string }[]>([]),
    [start, move] = useState(0)
  const term = useDebounced(query)
  const summary = useData<Summary>('audit', b, { ...params, view: 'summary' }, tab < 2 || tab === 4)
  const count = tab === 0 ? 5 : limit
  const log = useData<Event[]>(
    'audit',
    b,
    { ...params, view: 'activity', kind, limit: count, action: term, cursor: cursors.at(-1), ...advanced },
    tab === 0 || tab === 2,
  )
  const staff = useData<{ count: number; rows: Worker[] }>(
    'audit',
    b,
    { ...params, view: 'workers', q: term, start },
    tab === 3,
  )
  const reviews = useData<Review[]>('audit', b, { ...params, view: 'reviews' }, tab === 0 || tab === 4)
  const rows = summary.data?.centres || [],
    single = rows.length === 1 ? rows[0] : null
  const alerts = rows.flatMap(warnings).sort((a, b) => Number(b.critical) - Number(a.critical))
  const openAlerts = alerts.filter(
    (a) => reviews.data?.find((r) => r.kind === a.kind && r.branch === a.centre.id)?.decision !== 'Resolved',
  )
  const find = (s: string) => {
    search(s)
    move(0)
    page([])
  }
  const exportButton = props.exporting && (
    <Suspense fallback={null}>
      <Report
        {...props}
        heading={tabs[tab]}
        data={summary.data}
        events={log.data?.slice(0, count)}
        staff={staff.data?.rows}
        reviews={reviews.data}
      />
    </Suspense>
  )
  const stream = (
    <Load query={log}>
      {(events) => (
        <>
          <Stream events={events.slice(0, count)} names={names} table={table} />
          {tab === 2 && (
            <Pager
              page={cursors.length}
              change={(n) => {
                if (n < cursors.length) page(cursors.slice(0, -1))
                else {
                  const { at, id } = events[count - 1]
                  page([...cursors, { at, id }])
                }
              }}
              next={events.length > count && term === query}
            />
          )}
        </>
      )}
    </Load>
  )
  if (tab === 2)
    return (
      <section className="panel">
        {exportButton}
        <div className="mon-tools">
          <Find value={query} set={find} placeholder="Search actions" />
          <select
            aria-label={t('Result')}
            value={advanced.result || ''}
            onChange={(e) => {
              set({ ...advanced, result: e.target.value })
              page([])
            }}
          >
            <option value="">{t('All results')}</option>
            <option value="ok">{t('Success')}</option>
            <option value="failed">{t('Failed')}</option>
          </select>
          <select
            value={limit}
            aria-label={t('Rows per page')}
            onChange={(e) => {
              size(+e.target.value)
              page([])
            }}
          >
            {[25, 50, 100].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          <Button variant="outline" onClick={() => layout(!table)}>
            {t(table ? 'Timeline' : 'Table')}
          </Button>
        </div>
        <div className="mon-chips">
          {[
            'Business',
            'All',
            'Sales',
            'Payments',
            'Inventory',
            'Staff',
            'Refunds',
            'Clinic',
            'Security',
            'Failed',
            'System',
          ].map((k) => (
            <button
              key={k}
              aria-pressed={kind === k}
              onClick={() => {
                filter(k)
                page([])
              }}
            >
              {t(k)}
            </button>
          ))}
        </div>
        <details>
          <summary>{t('Advanced filters')}</summary>
          <form
            className="mon-tools"
            onSubmit={(e) => {
              e.preventDefault()
              set({ ...advanced, ...Object.fromEntries(new FormData(e.currentTarget)) } as Record<
                string,
                string
              >)
              page([])
            }}
          >
            {['actor', 'request'].map((k) => (
              <input
                key={k}
                name={k}
                placeholder={t(k === 'actor' ? 'Actor ID' : 'Request ID')}
                pattern="[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}"
              />
            ))}
            <Button>{t('Apply')}</Button>
            <Button
              type="reset"
              variant="outline"
              onClick={() => {
                set({})
                find('')
                filter('Business')
              }}
            >
              {t('Clear filters')}
            </Button>
          </form>
        </details>
        {stream}
      </section>
    )
  if (tab === 3)
    return (
      <>
        {exportButton}
        <section className="panel">
          <div className="row">
            <h2>{t('Staff performance')}</h2>
            <Find value={query} set={find} placeholder="Name, employee code or role" />
          </div>
          <Load query={staff}>
            {(result) => (
              <>
                <Workers rows={result.rows} />
                <Pager page={start / 50} next={result.count > start + 50} change={(n) => move(n * 50)} />
              </>
            )}
          </Load>
        </section>
        {staff.data && (
          <Bars
            title="Transactions · current page"
            values={staff.data.rows
              .filter((w) => w.bills)
              .sort((a, b) => b.bills - a.bills)
              .slice(0, 10)
              .map((w) => [w.employee, w.bills])}
          />
        )}
      </>
    )
  return (
    <Load query={summary}>
      {(data) =>
        tab === 4 ? (
          <>
            {exportButton}
            <Load query={reviews}>
              {(history) => (
                <Alerts list={alerts} centres={rows} reviews={history} period={period} run={run} />
              )}
            </Load>
          </>
        ) : (
          <>
            {exportButton}
            <Cards data={data} compare={compare} />
            {single && <Details c={single} data={data} />}
            {tab === 0 ? (
              <>
                <div className="mon-pair">
                  <Trend data={data} period={period} compare={compare} />
                  <Donut title="Payment methods" parts={data.payments} currency />
                </div>
                <div className="mon-strip">
                  {['working', 'pending', 'low', 'failures'].map((k, i) => (
                    <button key={k} onClick={() => view([3, 4, 1, 2][i], i === 3 ? 'Failed' : 'Business')}>
                      <span>{t(['Active staff', 'Pending refunds', 'Low stock', 'Failed actions'][i])}</span>
                      <b>{sum(rows, k)}</b>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <Bars
                title="Net sales · LKR"
                values={[...rows]
                  .sort((a, b) => b.net - a.net)
                  .slice(0, 10)
                  .map((c) => [c.name, c.net])}
              />
            )}
            {!single && <Comparison rows={rows} open={open} />}
            {tab === 0 && (
              <div className="mon-pair">
                <section className="panel">
                  <div className="row">
                    <h2>{t('Recent activity')}</h2>
                    <button className="link" onClick={() => view(2)}>
                      {t('View all')} →
                    </button>
                  </div>
                  {stream}
                </section>
                <section className="panel">
                  <div className="row">
                    <h2>{t('Alerts & security')}</h2>
                    <button className="link" onClick={() => view(4)}>
                      {t('Review')} →
                    </button>
                  </div>
                  {openAlerts.slice(0, 5).map((a) => (
                    <button key={a.kind + a.centre.id} className="mon-event" onClick={() => view(4)}>
                      <i className={a.critical ? 'risk' : 'warn'} />
                      <span>
                        <b>{t(a.label)}</b>
                        <small>{a.centre.name}</small>
                      </span>
                    </button>
                  ))}
                  {!openAlerts.length && <Empty />}
                </section>
              </div>
            )}
            <small>{t('Stock and credit are current. A dash means the measure is unavailable.')}</small>
          </>
        )
      }
    </Load>
  )
}
