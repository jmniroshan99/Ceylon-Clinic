import { useEffect, useRef, useState } from 'react'
import { exportFile } from './exportFile'
import { rpc } from './api'
import {
  ChartNoAxesCombined,
  Printer,
  FileDown,
  Sheet,
  ArrowRight,
  ReceiptText,
  TrendingUp,
  Undo2,
  Wallet,
} from 'lucide-react'
import { day, useData, date, time, money } from './api'
import { Button, Empty, Heading, Load, printBlock } from './ui'
import { t } from './i18n'
import { download } from './ReceiptShare'
import { centreSales, groups, intervalLabel, type Group, type ReportData } from './centreSales'
import { period } from './transactionMath'
import type { Props } from './types'
import './reports.css'

const sales = 'Centre sales'
const presets = [
  'Today',
  'Yesterday',
  'Last 7 days',
  'Last 30 days',
  'This month',
  'Previous month',
  'Custom range',
]
const datesFor = (v: string) => period(v, day(), '', '')

export default function Reports(props: Props) {
  if (props.role !== 'Admin') return <Empty text="Access denied" />
  return <CentreReports key={props.branch.id} {...props} />
}

function CentreReports({ branch, run }: Props) {
  const [preset, choose] = useState('Last 7 days')
  const [range, setRange] = useState(() => datesFor('Last 7 days'))
  const [generated, generate] = useState(range)
  const [title, pick] = useState(sales)
  const [group, groupBy] = useState<Group>('Daily')
  const [busy, lock] = useState(false),
    [notice, notify] = useState('')
  const sheet = useRef<HTMLElement>(null)
  const { from, to } = generated
  const valid = range.from && range.to && range.from <= range.to
  const dirty = range.from !== from || range.to !== to
  const centre = title === sales
  const options = [
    'Revenue',
    'Cashier performance',
    'Outstanding credit',
    'Shifts',
    'Cash journal',
    'Payments',
    'Stock movements',
    'Inventory',
    'Purchases',
    'Appointments',
    'Dispensing',
  ]
  const [cursors, setCursors] = useState<{ at: unknown; num: unknown }[]>([])
  const payments = title === 'Payments'
  const request = {
    ...generated,
    kind: title,
    ...(centre ? { group } : {}),
    ...(payments ? { page: true, cursor: cursors.at(-1) } : {}),
  }
  const query = useData<ReportData>('report', branch.id, request, !dirty)

  const canExport = !branch.denied?.includes('Export')
  const canPrint = !branch.denied?.includes('Print')
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  function apply() {
    if (!valid) return
    notify('')
    if (dirty) {
      setCursors([])
      generate(range)
    } else void query.refetch()
  }
  const dates = from === to ? date(from) : date(from) + ' – ' + date(to)
  return (
    <>
      <Heading title="Reports" sub={branch.name}>
        <select
          className="cr-kind"
          aria-label={t('Report')}
          disabled={busy}
          value={title}
          onChange={(e) => {
            setCursors([])
            pick(e.target.value)
            notify('')
          }}
        >
          {[sales, ...options].map((k) => (
            <option key={k} value={k}>
              {t(k)}
            </option>
          ))}
        </select>
      </Heading>
      <section className="cr-container">
        <form
          className="cr-filters"
          onSubmit={(e) => {
            e.preventDefault()
            apply()
          }}
        >
          <label>
            {t('Report period')}
            <select
              disabled={busy}
              value={preset}
              onChange={(e) => {
                const v = e.target.value
                choose(v)
                if (v !== 'Custom range') setRange(datesFor(v))
                notify('')
              }}
            >
              {presets.map((v) => (
                <option key={v} value={v}>
                  {t(v)}
                </option>
              ))}
            </select>
          </label>
          {(['from', 'to'] as const).map((k) => (
            <label key={k}>
              {t(k === 'from' ? 'From' : 'To')}
              <input
                type="date"
                required
                disabled={busy}
                value={range[k]}
                onChange={(e) => {
                  choose('Custom range')
                  setRange({ ...range, [k]: e.target.value })
                  notify('')
                }}
              />
            </label>
          ))}
          {centre && (
            <label>
              {t('Group by')}
              <select
                value={group}
                disabled={busy}
                onChange={(e) => {
                  groupBy(e.target.value as Group)
                  notify('')
                }}
              >
                {groups.map((v) => (
                  <option key={v} value={v}>
                    {t(v)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Button disabled={busy || query.isFetching || !valid} type="submit">
            <ChartNoAxesCombined size={17} />
            {t('Generate report')}
          </Button>
        </form>
        {!valid ? (
          <p className="notice" role="alert">
            {t('Check date range')}
          </p>
        ) : dirty ? (
          <div className="cr-wait">
            <ArrowRight size={19} />
            {t('Select Generate report to apply these dates.')}
          </div>
        ) : (
          <Load query={query}>
            {(data) => {
              const records = data[title] ?? []
              const paged = payments && Object.keys(data).length === 1
              const rows = paged ? records.slice(0, 100) : records
              const keys = Object.keys(rows[0] ?? {})
              const { lines, totals } = centreSales(data, group)
              const empty = centre ? !lines.length : !rows.length
              const headers = [
                group === 'Cashier' ? 'Cashier' : 'Date',
                'Receipts',
                'Gross sales',
                'Refunds',
                'Net sales',
              ].map(t)
              const label = (v: string) => intervalLabel(v, group, from, to)
              async function save(format: string) {
                const node = sheet.current
                if (!node || busy || empty || query.isFetching) return
                lock(true)
                notify('')
                const task = new AbortController()
                controller.current = task
                try {
                  if (
                    !(await run(format === 'Print' ? 'print' : 'export', {
                      kind: title,
                      mode: format,
                      from,
                      to,
                    }))
                  )
                    return
                  if (!node.isConnected || task.signal.aborted) return
                  const name = branch.slug + '-' + (centre ? 'sales-' + group : title) + '-' + from + '-' + to
                  if (format === 'Print') {
                    printBlock('report')
                    return
                  }
                  if (format === 'PDF') {
                    const { tablePdf } = await import('./receiptPdf')
                    task.signal.throwIfAborted()
                    const file = await tablePdf(node, name + '.pdf', task.signal)
                    if (!task.signal.aborted) download(file)
                  } else {
                    const body = [
                      [t('Centre'), branch.name, branch.slug],
                      [t(sales), t(group), 'LKR'],
                      [t('From'), from, t('To'), to],
                      headers,
                      ...lines.map((v) => [
                        label(v.label),
                        v.bills,
                        v.gross / 100,
                        v.refunds / 100,
                        v.net / 100,
                      ]),
                      [t('Total'), totals.bills, totals.gross / 100, totals.refunds / 100, totals.net / 100],
                    ]
                    let all = rows
                    if (paged && (records.length > 100 || cursors.length)) {
                      // Start at the newest page, even if the admin has browsed further.
                      all = []
                      let cursor
                      for (;;) {
                        const next: ReportData = await rpc(
                          'report',
                          branch.id,
                          { ...request, cursor, chunk: 'export' },
                          AbortSignal.any([task.signal, AbortSignal.timeout(30000)]),
                        )
                        const chunk = next.Payments ?? []
                        all.push(...chunk.slice(0, 2000))
                        if (chunk.length <= 2000) break
                        cursor = { at: chunk[1999].at, num: chunk[1999].num }
                      }
                    }
                    const file = await exportFile(centre ? body : all, name, format === 'Excel', task.signal)
                    if (!task.signal.aborted) download(file)
                  }
                  notify('Report ready')
                } catch {
                  if (!task.signal.aborted) notify('Export failed. Please retry.')
                } finally {
                  lock(false)
                }
              }
              return (
                <div className="cr-result" aria-busy={query.isFetching}>
                  <div className="cr-tools">
                    <strong>{t('Report preview')}</strong>
                    {canPrint && (
                      <Button
                        variant="outline"
                        disabled={empty || busy || query.isFetching}
                        onClick={() => save('Print')}
                      >
                        <Printer size={16} />
                        {t('Print')}
                      </Button>
                    )}
                    {canExport && (
                      <>
                        {centre && (
                          <>
                            <Button
                              variant="outline"
                              disabled={empty || busy || query.isFetching}
                              onClick={() => save('PDF')}
                            >
                              <FileDown size={16} />
                              PDF
                            </Button>
                            <Button
                              variant="outline"
                              disabled={empty || busy || query.isFetching}
                              onClick={() => save('Excel')}
                            >
                              <Sheet size={16} />
                              Excel
                            </Button>
                          </>
                        )}
                        <Button
                          variant="outline"
                          disabled={empty || busy || query.isFetching}
                          onClick={() => save('CSV')}
                        >
                          {t('Export CSV')}
                        </Button>
                      </>
                    )}
                  </div>
                  {(notice || busy) && <small role="status">{t(busy ? 'Loading' : notice)}</small>}
                  <article ref={sheet} id="report" className={centre ? 'cr-sheet' : 'cr-legacy'}>
                    <div className="cr-heading">
                      <div>
                        <h2>{branch.name}</h2>
                        <p>
                          {t(title)} {centre && ' · ' + t(group)}
                        </p>
                      </div>
                      <div>
                        {dates}
                        {centre && <small>Asia/Colombo · LKR</small>}
                      </div>
                    </div>
                    {centre ? (
                      <>
                        <div className="cr-totals">
                          {(
                            [
                              ['Net sales', money(totals.net / 100), TrendingUp],
                              ['Gross sales', money(totals.gross / 100), Wallet],
                              ['Refunds', money(totals.refunds / 100), Undo2],
                              ['Total receipts', String(totals.bills), ReceiptText],
                            ] as const
                          ).map(([key, value, Icon]) => (
                            <div key={key}>
                              <span>
                                <Icon size={15} />
                                {t(key)}
                              </span>
                              <b>{value}</b>
                            </div>
                          ))}
                        </div>
                        {lines.length > 0 && (
                          <table>
                            <thead>
                              <tr>
                                {headers.map((h) => (
                                  <th scope="col" key={h}>
                                    {h}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {lines.map((v, i) => (
                                <tr key={i}>
                                  <th scope="row">{label(v.label)}</th>
                                  {[
                                    v.bills,
                                    money(v.gross / 100),
                                    money(v.refunds / 100),
                                    money(v.net / 100),
                                  ].map((value, j) => (
                                    <td key={j} data-label={headers[j + 1]}>
                                      {value}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                        <small>{t('Refunds are deducted on the date of approval.')}</small>
                      </>
                    ) : (
                      <div className="scroll">
                        <table>
                          <thead>
                            <tr>
                              {keys.map((k) => (
                                <th key={k}>{t(k)}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {rows.map((r, i) => (
                              <tr key={i}>
                                {keys.map((k) => {
                                  const v = String(r[k] ?? '—')
                                  return (
                                    <td key={k}>
                                      {/^\d{4}-\d\d-\d\dT/.test(v) ? date(v) + ' ' + time(v) : v}
                                    </td>
                                  )
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {paged && (records.length > 100 || cursors.length > 0) && (
                      <div className="cr-tools">
                        <small>{t('Print current page · Export all pages')}</small>
                        <Button
                          variant="outline"
                          disabled={busy || !cursors.length}
                          onClick={() => setCursors(cursors.slice(0, -1))}
                        >
                          {t('Previous')}
                        </Button>
                        <Button
                          variant="outline"
                          disabled={busy || records.length <= 100}
                          onClick={() => setCursors([...cursors, { at: rows[99].at, num: rows[99].num }])}
                        >
                          {t('Next')}
                        </Button>
                      </div>
                    )}
                    {empty && <Empty />}
                  </article>
                </div>
              )
            }}
          </Load>
        )}
      </section>
    </>
  )
}
