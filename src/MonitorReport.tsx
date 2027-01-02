import { useEffect, useState } from 'react'
import { Button, Modal, printBlock, Brand } from './ui'
import { t } from './i18n'
import { date, day, money } from './api'
import {
  actionName,
  columns,
  metric,
  stamp,
  sum,
  warnings,
  type Event,
  type Summary,
  type Review,
  type Worker,
  type Period,
} from './monitor'
import type { Props } from './types'
import { exportFile } from './exportFile'
import { download } from './ReceiptShare'
type ReportProps = Props & {
  ids: string[]
  period: Period
  title: string
  heading: string
  tab: number
  data?: Summary
  events?: Event[]
  staff?: Worker[]
  names: Map<string, string>
  reviews?: Review[]
  close: () => void
}
export default function MonitorReport({
  ids,
  period,
  title,
  heading,
  tab,
  data,
  events,
  staff,
  names,
  reviews,
  close,
  run,
  branch,
}: ReportProps) {
  const [kind, set] = useState(heading),
    [busy, wait] = useState(''),
    [error, show] = useState(false),
    [task] = useState(() => new AbortController())
  useEffect(() => () => task.abort(), [task])
  const sites = data?.centres || []
  const templates: Record<string, string> = {
    'Financial performance':
      'name bills gross refunds net average discount expenses collected outstanding variance cogs profit margin',
    'Inventory today':
      'name items units low empty_stock expired d30 d60 d90 purchase retail received adjustments transferred',
    Refunds: 'name bills returned refunds rate gross net',
    'Clinic performance': 'name visits completed cancelled registrations returning_patients services',
  }
  const keys = (templates[kind] || 'name district bills gross refunds net growth active').split(' ')
  let rows: (string | number)[][] = [
    keys.map((k) => t(columns[k])),
    ...sites.map((c) =>
      keys.map((k) => {
        const v = metric(c, k)
        return typeof v === 'string' && /^-?[0-9,]+\.\d\d$/.test(v) ? Number(v.replaceAll(',', '')) : v
      }),
    ),
  ]
  if (tab === 2)
    rows = [
      ['Date', 'Centre', 'Staff', 'Role', 'Action', 'Result', 'Invoice', 'Amount'].map(t),
      ...(events || []).map((e) => [
        stamp(e.at),
        names.get(e.branch) || t('Platform'),
        e.employee || '—',
        t(e.role || 'System'),
        actionName(e),
        t(e.result === 'ok' ? 'Success' : 'Failed'),
        e.invoice ?? '',
        e.amount ?? '',
      ]),
    ]
  if (tab === 3)
    rows = [
      [
        'Centre',
        'Employee number',
        'Staff',
        'Role',
        'Bills',
        'Gross sales',
        'Discounts',
        'Failed actions',
      ].map(t),
      ...(staff || []).map((w) => [
        w.centre,
        w.code || '',
        w.employee,
        t(w.role),
        w.bills || 0,
        w.gross || 0,
        w.discount || 0,
        w.failures || 0,
      ]),
    ]
  if (tab === 4)
    rows = [
      ['Centre', 'Alert', 'Severity', 'Status'].map(t),
      ...sites
        .flatMap(warnings)
        .map((a) => [
          a.centre.name,
          t(a.label),
          t(a.critical ? 'Critical' : 'Review'),
          t(reviews?.find((r) => r.kind === a.kind && r.branch === a.centre.id)?.decision || 'Open'),
        ]),
    ]
  const now = stamp(new Date().toISOString()),
    range = date(period.from) + ' – ' + date(period.to),
    note = tab === 2 || tab === 3 ? t('Current page only') : t('Selected centres')
  const output = 'ceylon-clinic-' + day()
  const top = sites.slice(0, 5),
    max = Math.max(1, ...top.map((c) => Math.abs(c.net)))
  const metadata = [
    ['Ceylon Clinic', t(kind), title, 'LKR'],
    [range, branch.label, now, note],
  ]
  async function save(format: string) {
    wait(format)
    show(false)
    try {
      if (
        !(await run(
          format === 'Print' ? 'print' : 'export',
          {
            kind: 'Audit & performance',
            format,
            ...period,
          },
          branch.id || (ids.length === 1 ? ids[0] : null),
        ))
      )
        throw Error()
      task.signal.throwIfAborted()
      if (format === 'Print') {
        printBlock('mon-paper')
        return
      }
      const file =
        format === 'PDF'
          ? await (
              await import('./receiptPdf')
            ).tablePdf(document.getElementById('mon-paper')!, output + '.pdf', task.signal)
          : await exportFile([...metadata, ...rows], output, format === 'Excel', task.signal)
      task.signal.throwIfAborted()
      download(file)
    } catch {
      show(true)
    } finally {
      wait('')
    }
  }
  return (
    <Modal title="Export report" close={close}>
      <div className="stack mon-form">
        <p>
          {title} · {range}
          <br />
          <small>
            {note} · {rows.length - 1} {t('Rows')}
          </small>
        </p>
        {tab < 2 && (
          <select
            disabled={!!busy}
            aria-label={t('Report')}
            value={kind}
            onChange={(e) => set(e.target.value)}
          >
            {[heading, ...Object.keys(templates)].map((k) => (
              <option key={k} value={k}>
                {t(k)}
              </option>
            ))}
          </select>
        )}
        <div className="mon-filters">
          {['PDF', 'Excel', 'CSV', 'Print'].map((k) => (
            <Button
              key={k}
              disabled={!!busy || rows.length < 2 || (tab === 4 && !reviews)}
              variant={k === 'PDF' ? 'default' : 'outline'}
              onClick={() => save(k)}
            >
              {busy === k ? t('Loading') : t(k)}
            </Button>
          ))}
        </div>
        {error && <p role="alert">{t('Export failed. Please retry.')}</p>}
        <div className="mon-paper-holder" aria-hidden>
          <div className="mon-paper" id="mon-paper">
            <div className="row">
              <Brand />
              {sites.length === 1 && sites[0].logo && <img width="42" alt="" src={sites[0].logo} />}
            </div>
            <h2>
              {title} · {t(kind)}
            </h2>
            <p>
              {range} · {note} · LKR
            </p>
            <p>
              {t('Generated by')} {branch.label} · {now}
            </p>
            {tab < 2 && (
              <>
                <h3>
                  {t('Net sales')} · LKR {money(sum(sites, 'net'))}
                </h3>
                {top.map((c) => (
                  <div key={c.id} className="mon-print-bar">
                    <span>{c.name}</span>
                    <span>
                      <i
                        style={{
                          width: (Math.abs(c.net) * 100) / max + '%',
                          background: c.net < 0 ? '#c24a55' : '#008577',
                        }}
                      />
                    </span>
                    <b>{money(c.net)}</b>
                  </div>
                ))}
              </>
            )}
            <table>
              <thead>
                <tr>
                  {rows[0].map((h, i) => (
                    <th key={i}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(1).map((r, i) => (
                  <tr key={i}>
                    {r.map((v, j) => (
                      <td key={j}>{v}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="receipt-end">{t('Confidential')} · Ceylon Clinic</div>
          </div>
        </div>
      </div>
    </Modal>
  )
}
