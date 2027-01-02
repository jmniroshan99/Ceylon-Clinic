import { useState } from 'react'
import Papa from 'papaparse'
import { Button, Modal } from './ui'
import { rpc, date, day, time } from './api'
import { download } from './ReceiptShare'
import { t } from './i18n'
import type { Props, Input } from './types'
import { cents, shiftLabels, shiftValues, type ShiftSummary } from './transactionMath'

type ReportRow = {
  invoice?: string
  num: number
  at: string
  method: string
  status: string
  cash: number
  other: number
  balance: number
  total: number
  refund: number
}
type Result = { rows: ReportRow[]; shifts?: ShiftSummary[] }
const kinds = ['Sales', 'Daily summary', 'Shift report', 'Payment collections', 'Refund report']
type Cell = string | number
function makeRows(kind: string, { rows, shifts }: Result): [string[], Cell[][]] {
  if (kind === 'Shift report')
    return [
      ['Opened', 'Closed', ...shiftLabels],
      (shifts || []).map((s) => [
        date(s.opened) + ' ' + time(s.opened),
        s.closed ? date(s.closed) + ' ' + time(s.closed) : '—',
        ...shiftValues(s).map((x) => x ?? '—'),
      ]),
    ]
  if (kind === 'Payment collections') {
    const methods = new Map<string, number>()
    const add = (key: string, value: number) => {
      if (value) methods.set(key, (methods.get(key) || 0) + cents(value))
    }
    for (const r of rows) {
      add('Cash', r.cash)
      add(r.method, r.other)
    }
    return [['Payment', 'Amount'], [...methods].map(([method, n]) => [method, n / 100])]
  }
  if (kind === 'Daily summary') {
    const groups = new Map<string, number[]>()
    for (const r of rows) {
      const k = day(new Date(r.at))
      const v = groups.get(k) || [0, 0, 0, 0, 0, 0]
      v[0]++
      ;[r.total, r.refund, r.cash, r.other, r.balance].forEach((a, i) => (v[i + 1] += cents(a)))
      groups.set(k, v)
    }
    return [
      ['Date', 'Receipts', 'Total', 'Refunds', 'Cash', 'Non-cash', 'Balance'],
      [...groups].map(([k, [n, ...amounts]]) => [k, n, ...amounts.map((v) => v / 100)]),
    ]
  }
  const selected =
    kind === 'Refund report' ? rows.filter((r) => r.refund > 0 || r.status === 'Refund requested') : rows
  return [
    ['Invoice', 'Date', 'Payment', 'Status', 'Total', 'Refunds', 'Cash', 'Non-cash', 'Balance'],
    selected.map((r) => [
      r.invoice || '#' + r.num,
      date(r.at) + ' ' + time(r.at),
      r.method,
      r.status,
      r.total,
      r.refund,
      r.cash,
      r.other,
      r.balance,
    ]),
  ]
}

// Compact landscape PDF. Only de-identified report columns enter this document.
async function pdf(title: string, headers: string[], rows: Cell[][], name: string) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib')
  const doc = await PDFDocument.create(),
    font = await doc.embedFont(StandardFonts.Helvetica)
  const ink = rgb(0.09, 0.17, 0.26),
    teal = rgb(0, 0.4, 0.36)
  const clean = (v: Cell) => (typeof v === 'number' ? String(v) : v.replace(/[^\x20-\x7e]/g, '-'))
  const widths = headers.map(
    (h, i) =>
      rows.reduce(
        (max, row) => Math.max(max, font.widthOfTextAtSize(clean(row[i]), 10)),
        font.widthOfTextAtSize(h, 10),
      ) + 16,
  )
  const ratio = 790 / widths.reduce((a, b) => a + b, 0),
    size = Math.min(10, 10 * ratio)
  for (let start = 0; start < rows.length; start += 26) {
    const page = doc.addPage([842, 595])
    page.drawText(clean(title) + '    /    LKR    /    ' + (start / 26 + 1), {
      x: 26,
      y: 552,
      font,
      size: 14,
      color: teal,
    })
    ;[headers, ...rows.slice(start, start + 26)].forEach((row, j) => {
      let x = 26
      if (j % 2 === 0)
        page.drawRectangle({ x, y: 514 - j * 18, width: 790, height: 18, color: rgb(0.94, 0.97, 0.97) })
      row.forEach((v, i) => {
        page.drawText(clean(v), { x: x + 4, y: 519 - j * 18, font, size, color: j ? ink : teal })
        x += widths[i] * ratio
      })
    })
  }
  download(new File([new Uint8Array(await doc.save())], name + '.pdf', { type: 'application/pdf' }))
}

export function ReportDialog({
  branch,
  run,
  filters,
  close,
}: {
  branch: Props['branch']
  run: Props['run']
  filters: Input
  close: () => void
}) {
  const [kind, setKind] = useState(kinds[0]),
    [busy, lock] = useState(false),
    [notice, setNotice] = useState('')
  async function save(format: string) {
    if (busy) return
    lock(true)
    setNotice('')
    try {
      if (!(await run('export', { mode: format, kind }))) return
      const data = await rpc<Result>('stock', branch.id, { ...filters, receipts: 'page', report: true, kind })
      const [head, rows] = makeRows(kind, data)
      if (!rows.length) {
        setNotice('No records yet')
        return
      }
      const name = branch.slug + '-' + kind + '-' + day()
      const body = [
        head.map(t),
        ...rows.map((row) =>
          row.map((v) =>
            typeof v === 'string' &&
            [
              'Cash',
              'Card',
              'Debit card',
              'Credit card',
              'Bank',
              'LankaQR',
              'Other QR',
              'Customer credit',
              'Pending',
              'Paid',
              'Partially paid',
              'Refund requested',
              'Refunded',
              'Reversed',
              'Partially refunded',
            ].includes(v)
              ? t(v)
              : v,
          ),
        ),
      ]
      if (format === 'Excel') {
        const { default: write } = await import('write-excel-file/browser')
        await write(
          body.map((row) =>
            row.map((value) =>
              typeof value === 'number' ? { value, type: Number } : { value, type: String },
            ),
          ),
        ).toFile(name + '.xlsx')
      } else if (format === 'CSV') {
        download(
          new File(['\ufeff' + Papa.unparse(body, { escapeFormulae: true })], name + '.csv', {
            type: 'text/csv',
          }),
        )
      } else
        await pdf(
          branch.slug + ' / ' + kind + ' / ' + (filters.from || '...') + ' - ' + (filters.to || '...'),
          head,
          rows,
          name,
        )
      setNotice('Report ready')
    } catch {
      setNotice('Export failed. Please retry.')
    } finally {
      lock(false)
    }
  }
  return (
    <Modal title="Export" close={close}>
      <p>{t('Filtered receipts')} · LKR</p>
      <label>
        {t('Report')}
        <select
          disabled={busy}
          value={kind}
          onChange={(e) => {
            setKind(e.target.value)
            setNotice('')
          }}
        >
          {kinds.map((k) => (
            <option key={k} value={k}>
              {t(k)}
            </option>
          ))}
        </select>
      </label>
      {kind === 'Shift report' && <small>{t('Includes whole shifts containing matching receipts.')}</small>}
      <div className="tx-tools">
        {['PDF', 'Excel', 'CSV'].map((f) => (
          <Button key={f} disabled={busy} onClick={() => save(f)}>
            {f}
          </Button>
        ))}
      </div>
      <small role="status">{t(notice)}</small>
    </Modal>
  )
}
