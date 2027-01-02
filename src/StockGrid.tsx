import { useMemo, useState, useEffect, type ReactNode } from 'react'
import { ArrowUpDown, Download, Printer, Columns3 } from 'lucide-react'
import { Button, Empty, Find, printBlock, Tag } from './ui'
import { t } from './i18n'
import { money, useDebounced } from './api'
const financial = new Set([
  'Cost',
  'Price',
  'Value',
  'Retail',
  'Sales',
  'Profit',
  'Potential profit',
  'Paid',
  'Outstanding',
  'Total',
  'expired',
  'expiring',
  'value',
])
function display(key: string, v: Row[string]) {
  return typeof v === 'number' && financial.has(key) ? money(v) : (v ?? '—')
}
import type { Run } from './types'
import type { Row } from './stockMath'
import { exportFile } from './exportFile'
import { download as saveFile } from './ReceiptShare'
import { flushSync } from 'react-dom'

export function Grid({
  rows,
  run,
  title,
  action,
  scope = 'stock',
  placeholder = 'Search products or batches',
  initial = '',
}: {
  rows: Row[]
  run: Run
  title: string
  action?: (row: Row) => ReactNode
  scope?: string
  placeholder?: string
  initial?: string
}) {
  const key = 'columns:' + scope + ':' + title
  const [q, change] = useState(initial),
    [page, go] = useState(0),
    [limit, set] = useState(25),
    [sort, order] = useState(''),
    [reverse, flip] = useState(false)
  const [hidden, hide] = useState<string[]>(() => JSON.parse(localStorage.getItem(key) || '[]'))
  const cols = useMemo(
    () => [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((k) => !k.startsWith('_')),
    [rows],
  )
  const shown = cols.filter((c) => !hidden.includes(c))
  const term = useDebounced(q).trim().toLowerCase()
  const filtered = useMemo(() => {
    const list = term
      ? rows.filter((r) => Object.values(r).join(' ').toLowerCase().includes(term))
      : [...rows]
    if (sort)
      list.sort(
        (a, b) =>
          (reverse ? -1 : 1) *
          (typeof a[sort] === 'number' && typeof b[sort] === 'number'
            ? Number(a[sort]) - Number(b[sort])
            : String(a[sort] ?? '').localeCompare(String(b[sort] ?? ''), undefined, { numeric: true })),
      )
    return list
  }, [term, rows, sort, reverse])
  const current = Math.max(0, Math.min(page, Math.ceil(filtered.length / limit) - 1))
  const updating = term !== q.trim().toLowerCase()
  const [printing, prepare] = useState(false)
  const print = async () => {
    if (term !== q.trim().toLowerCase()) return
    if (await run('print')) {
      flushSync(() => prepare(true))
      try {
        printBlock('stock-report')
      } finally {
        prepare(false)
      }
    }
  }
  useEffect(() => {
    const hot = (e: KeyboardEvent) => {
      if (document.querySelector('.modal')) return
      if (e.key === 'F2') {
        e.preventDefault()
        document.querySelector<HTMLInputElement>('.inventory input[type=search]')?.focus()
      }
      if (e.ctrlKey && e.key === 'p') {
        e.preventDefault()
        void print()
      }
    }
    window.addEventListener('keydown', hot)
    return () => window.removeEventListener('keydown', hot)
  })
  const [preparing, setPreparing] = useState(false)
  const [failed, setFailed] = useState(false)
  async function download(xlsx: boolean) {
    if (preparing || term !== q.trim().toLowerCase()) return
    if (!(await run('export'))) return
    const body = [shown.map(t), ...filtered.map((r) => shown.map((c) => r[c] ?? ''))]
    setPreparing(true)
    setFailed(false)
    try {
      saveFile(await exportFile(body, title, xlsx))
    } catch {
      setFailed(true)
    } finally {
      setPreparing(false)
    }
  }
  function table(list: Row[], paper = false) {
    return (
      <table className="stock-table">
        <thead>
          <tr>
            {shown.map((c) => (
              <th key={c}>
                {paper ? (
                  t(c)
                ) : (
                  <button
                    onClick={() => {
                      flip(sort === c && !reverse)
                      order(c)
                      go(0)
                    }}
                  >
                    {t(c)} {sort === c ? reverse ? '↓' : '↑' : <ArrowUpDown size={12} />}
                  </button>
                )}
              </th>
            ))}
            {action && !paper && <th />}
          </tr>
        </thead>
        <tbody>
          {list.map((r, n) => (
            <tr key={String(r._id ?? n)}>
              {shown.map((c) => (
                <td key={c} data-label={t(c)}>
                  {c === 'Status' ? (
                    <Tag
                      tone={
                        r[c] === 'Available'
                          ? 'green'
                          : ['Expired', 'Recalled', 'Critical', 'Out of stock'].includes(String(r[c]))
                            ? 'red'
                            : 'amber'
                      }
                    >
                      {t(String(r[c]))}
                    </Tag>
                  ) : c === 'Item No.' ? (
                    <b className="item-code">{r[c]}</b>
                  ) : c === 'Product' ? (
                    <strong>{r[c]}</strong>
                  ) : c === 'Unit' ? (
                    t(String(r[c]))
                  ) : (
                    display(c, r[c])
                  )}
                </td>
              ))}
              {action && !paper && <td className="stock-actions">{action(r)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    )
  }
  return (
    <div className="stack">
      {failed && <p role="alert">{t('Export failed. Please retry.')}</p>}
      {(updating || preparing) && <small role="status">{t('Loading')}</small>}
      <div className="inventory-tools">
        <Find
          value={q}
          set={(s) => {
            change(s)
            go(0)
          }}
          placeholder={placeholder}
        />
        <details className="columns">
          <summary aria-label={t('Columns')}>
            <Columns3 size={16} />
            {t('Columns')}
          </summary>
          <div>
            {cols.map((c) => (
              <label className="check" key={c}>
                <input
                  type="checkbox"
                  checked={shown.includes(c)}
                  disabled={shown.length === 1 && shown.includes(c)}
                  onChange={() => {
                    const next = shown.includes(c) ? [...hidden, c] : hidden.filter((v) => v !== c)
                    hide(next)
                    localStorage.setItem(key, JSON.stringify(next))
                  }}
                />
                {t(c)}
              </label>
            ))}
          </div>
        </details>
        <Button
          variant="outline"
          disabled={updating || preparing || !filtered.length}
          onClick={() => download(false)}
        >
          <Download size={15} /> CSV
        </Button>
        <Button
          variant="outline"
          disabled={updating || preparing || !filtered.length}
          onClick={() => download(true)}
        >
          Excel
        </Button>
        <Button variant="outline" disabled={updating || !filtered.length} onClick={print}>
          <Printer size={15} />
          {t('Print')} / PDF
        </Button>
      </div>
      {filtered.length ? (
        <>
          <div className="scroll">{table(filtered.slice(current * limit, (current + 1) * limit))}</div>
          <div className="row">
            <small>
              {current * limit + 1}–{Math.min(filtered.length, (current + 1) * limit)} / {filtered.length}
            </small>
            <div className="flex items-center gap-3">
              <select
                aria-label={t('Rows per page')}
                value={limit}
                onChange={(e) => {
                  set(+e.target.value)
                  go(0)
                }}
              >
                {[10, 25, 50, 100].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
              <button className="link" disabled={!current} onClick={() => go(current - 1)}>
                {t('Previous')}
              </button>
              <button
                className="link"
                disabled={(current + 1) * limit >= filtered.length}
                onClick={() => go(current + 1)}
              >
                {t('Next')}
              </button>
            </div>
          </div>
        </>
      ) : (
        <Empty />
      )}
      {printing && (
        <div hidden>
          <div id="stock-report">
            <h2>{t(title)}</h2>
            {table(filtered, true)}
          </div>
        </div>
      )}
    </div>
  )
}
