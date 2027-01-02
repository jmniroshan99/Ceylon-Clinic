import { useEffect, useState, useRef, type ReactNode } from 'react'
import {
  ReceiptText,
  Clock3,
  Plus,
  RotateCw,
  Download,
  ChevronLeft,
  ChevronRight,
  Search,
  SlidersHorizontal,
  ChevronDown,
  X,
  Copy,
  Eye,
  Printer,
  Share2,
  Ellipsis,
  ChevronsUpDown,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Undo2,
  CircleDashed,
  Hourglass,
  RotateCcw,
  Banknote,
  ChartColumn,
  Wallet,
  CalendarDays,
  Mail,
  MessageCircle,
  History,
  ArrowLeftRight,
  FileDown,
  HandCoins,
} from 'lucide-react'
import { date, day, time, money, useData } from './api'
import { t } from './i18n'
import { Button, Modal, Form, Load } from './ui'
import { Receipt } from './Receipt'
import { CashAction } from './Payments'
import { Analytics, CashPanel, Metrics } from './TransactionPanels'
import { ReportDialog } from './TransactionReports'
import { Refund } from './Refund'
import { period, ranges, type ReceiptPage, type Transaction } from './transactionMath'
import type { Props } from './types'
import './transactions.css'

const states = [
  'Paid',
  'Partially paid',
  'Pending',
  'Refunded',
  'Partially refunded',
  'Refund requested',
  'Reversed',
]
const methods = [
  'Cash',
  'Card',
  'Debit card',
  'Credit card',
  'LankaQR',
  'Bank',
  'Other QR',
  'Split payment',
  'Customer credit',
]
const initial = { q: '', preset: 'All dates', from: '', to: '', payment: '', state: '', seller: '' }
function Status({ value }: { value: string }) {
  const index = states.indexOf(value)
  const Icon =
    [CheckCircle2, CircleDashed, Clock3, Undo2, RotateCcw, Hourglass, ArrowLeftRight][index] || Clock3
  return (
    <span className={'tx-state tone-' + index}>
      <Icon size={13} />
      {t(value)}
    </span>
  )
}
function Items({ sale: s }: { sale: Transaction }) {
  const [all, expand] = useState(false)
  const first = s.lines[0]?.name.split(' · ')[0]
  if (s.lines.length < 2)
    return (
      <span className="tx-product" title={s.lines[0]?.name}>
        {first}
      </span>
    )
  return (
    <button aria-expanded={all} className="tx-products" onClick={() => expand(!all)}>
      {all ? (
        s.lines.map((l, i) => (
          <span key={i}>
            {l.qty} × {l.name}
          </span>
        ))
      ) : (
        <span className="tx-product">{first}</span>
      )}
      <b>{all ? t('Show less') : '+' + (s.lines.length - 1) + ' ' + t('more')}</b>
    </button>
  )
}
function SaleHistory({ sale: s }: { sale: Transaction }) {
  return (
    <section id="sale-history">
      <div className="row">
        <b>{t('Transaction history')}</b>
        <Status value={s.status} />
      </div>
      <p>
        {date(s.at)} · {time(s.at)} — {t(s.payment)} · LKR {money(s.total)}
      </p>
      {s.handover && !s.reversed && (
        <p>
          {t('Pharmacist handover')} · {t(s.handover)}
        </p>
      )}
      {s.refund_rejections?.map((v) => (
        <p key={v.at}>
          {date(v.at)} {time(v.at)} · {t('Refund')} · {t('Rejected')} · {v.reason}
        </p>
      ))}
      {s.requested && (
        <p>
          {s.requested_at && date(s.requested_at) + ' ' + time(s.requested_at)} · {t('Refund requested')} ·{' '}
          {s.refund_reason}
        </p>
      )}
      {s.history.map((j) => (
        <div key={j.id}>
          {date(j.at)} {time(j.at)} · {t(j.kind)} · {money(j.amount)} ·{' '}
          {t(j.accepted === null ? 'Pending' : j.accepted ? 'Approved' : 'Rejected')}{' '}
          {j.decided && date(j.decided) + ' ' + time(j.decided)}
          <small>{j.reason}</small>
          {j.quantities?.map(
            (v, i) =>
              v > 0 && (
                <small key={i}>
                  {v} × {s.lines[i]?.name}
                </small>
              ),
          )}
        </div>
      ))}
      {s.reversed && (
        <p>
          {date(s.reversed)} {time(s.reversed)} · {t('Reversed')} · LKR {money(s.total)}
        </p>
      )}
    </section>
  )
}

export function Transactions(props: Props & { legacy: ReactNode }) {
  const { role, session, branch, run, go } = props
  const cashier = role === 'Cashier',
    admin = role === 'Admin',
    allowed = (action: string) => !branch.denied?.includes(action)
  const [clock, tick] = useState(() => new Date()),
    today = day(clock)
  const [filter, setFilter] = useState(initial),
    [input, type] = useState(''),
    [focus, suggest] = useState(false)
  const [expanded, expand] = useState(false),
    [journal, ledger] = useState(false),
    [analytics, chart] = useState(false)
  const [page, move] = useState(0),
    [size, resize] = useState(10),
    [sort, order] = useState('at'),
    [asc, direction] = useState(false)
  const [action, show] = useState(''),
    [saleId, pick] = useState(''),
    [notice, notify] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const range = period(filter.preset, today, filter.from, filter.to)
  const invalid = !!(range.from && range.to && range.from > range.to)
  const params = { ...filter, ...range, q: filter.q.trim().replace(/^#/, '') }
  const query = useData<ReceiptPage>(
    'stock',
    branch.id,
    { ...params, page, size, sort, asc, analytics: !cashier && analytics, receipts: 'page', today },
    !invalid,
  )
  const journalQuery = useData('stock', branch.id, { receipts: 'journal' }, false)
  async function refresh() {
    const result = await query.refetch()
    if (result.isError) return
    if (journal && (await journalQuery.refetch()).isError) return
    notify('Refreshed')
  }
  const data = query.isError ? undefined : query.data
  const [recent, remember] = useState<Pick<ReceiptPage, 'today' | 'staff'>>()
  useEffect(() => {
    if (data?.receipts_version) remember({ today: data.today, staff: data.staff })
  }, [data])
  const snapshot = data || recent
  const sale = data?.sales.find((s) => s.id === saleId)
  const pages = Math.max(1, Math.ceil((data?.count || 0) / size))
  const hasNext = data?.hasMore ?? page + 1 < pages
  const apply = (update: Partial<typeof filter>) => {
    move(0)
    setFilter((old) => ({ ...old, ...update }))
  }
  function clear() {
    type('')
    apply(initial)
    suggest(false)
  }
  function open(s: Transaction, kind = 'view') {
    pick(s.id)
    show(kind)
    suggest(false)
  }
  function close() {
    show('')
    pick('')
  }
  function sortBy(col: string) {
    direction(sort === col ? !asc : col === 'num')
    order(col)
    move(0)
  }
  async function copy(s: Transaction) {
    try {
      await navigator.clipboard.writeText(s.receipt_info?.invoice || String(s.num))
      notify('Copied')
    } catch {
      notify('Copy failed')
    }
  }
  useEffect(() => {
    const timer = setInterval(() => tick(new Date()), 15000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => notify(''), 2300)
    return () => clearTimeout(id)
  }, [notice])
  useEffect(() => {
    if (input === filter.q) return
    const id = setTimeout(() => apply({ q: input }), 240)
    return () => clearTimeout(id)
  }, [input, filter.q])
  useEffect(() => {
    if (data && page && !data.sales.length) move(0)
  }, [page, data])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('.modal')) {
        if (e.key === 'F10') {
          e.preventDefault()
          document.getElementById('print-receipt')?.click()
        }
        return
      }
      if (
        e.key === 'F2' ||
        (e.key === '/' && !['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName))
      ) {
        e.preventDefault()
        search.current?.select()
        search.current?.focus()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  if (query.isError) return <Load query={query}>{() => null}</Load>
  if (data && !data.receipts_version)
    return (
      <>
        <small>{t('Install 13-receipts.sql to enable the dashboard.')}</small>
        {props.legacy}
      </>
    )
  function sortLabel(col: string, label: string) {
    const Icon = sort === col ? (asc ? ArrowUp : ArrowDown) : ChevronsUpDown
    return (
      <th scope="col" aria-sort={sort === col ? (asc ? 'ascending' : 'descending') : 'none'}>
        <button aria-label={t('Sort by') + ' ' + t(label)} onClick={() => sortBy(col)}>
          {t(label)}
          <Icon size={14} />
        </button>
      </th>
    )
  }
  function select(key: 'payment' | 'state' | 'seller', all: string, values: string[]) {
    return (
      <select aria-label={t(all)} value={filter[key]} onChange={(e) => apply({ [key]: e.target.value })}>
        <option value="">{t(all)}</option>
        {values.map((v) => (
          <option key={v} value={v}>
            {key === 'seller' ? snapshot?.staff?.[v] : t(v === 'Bank' ? 'Bank transfer' : v)}
          </option>
        ))}
      </select>
    )
  }
  const options = !!(filter.state || filter.seller || filter.payment || filter.preset !== initial.preset)
  const printable = allowed('Print')
  const canSell =
    role === 'Cashier' ||
    (role === 'Admin' && branch.inventory_access?.sellAdmin) ||
    (role === 'Pharmacist' && branch.inventory_access?.sellPharmacy) ||
    (role === 'Receptionist' && branch.take_payment)
  const own = sale?.actor === session.uid
  const refundable =
    sale && !sale.reversed && allowed('Refund') && sale.status !== 'Refund requested' && own && data?.canSell
  const adjustable = sale?.history.some((j) => j.accepted !== false)
  const partial =
    refundable &&
    data?.openShift &&
    sale.cash === sale.total &&
    (sale.lines.some((l) => l.qty > 1) || sale.lines.length > 1)
  const canReview =
    admin && !own && allowed('Refund') && allowed('Approve') && sale?.status === 'Refund requested'
  function refundActions(s: Transaction) {
    return (
      <>
        {partial && !s.history.some((j) => j.accepted && !j.quantities) && (
          <button onClick={() => open(s, 'Partial refund')}>
            <RotateCcw size={18} />
            {t('Partial refund')}
          </button>
        )}
        {refundable && !adjustable && (
          <button onClick={() => open(s, 'Request full refund')}>
            <Undo2 size={18} />
            {t('Request full refund')}
          </button>
        )}
        {canReview && (
          <button onClick={() => open(s, 'Review refund')}>
            <CheckCircle2 size={18} />
            {t('Review refund')}
          </button>
        )}
        {cashier && s.status === 'Refund requested' && <small>{t('Awaiting centre admin approval')}</small>}
      </>
    )
  }
  function menu(s: Transaction) {
    const item = (name: string, Icon: typeof Eye, kind = name) => (
      <button onClick={() => open(s, kind)}>
        <Icon size={18} />
        {t(name)}
      </button>
    )
    return (
      <Modal title="More options" close={close}>
        <div className="tx-menu">
          <b>
            #{s.num} · LKR {money(s.total)}
          </b>
          {item('View receipt', Eye, 'view')}
          {printable && (
            <>
              {item('Download PDF', FileDown, 'pdf')}
              {item('WhatsApp', MessageCircle)}
              {item('Gmail', Mail)}
            </>
          )}
          <button
            onClick={() => {
              void copy(s)
              close()
            }}
          >
            <Copy size={18} />
            {t('Copy invoice number')}
          </button>
          {item('Transaction history', History, 'history')}
          {!cashier &&
            own &&
            data?.openShift &&
            !!s.balance &&
            !s.requested &&
            !s.reversed &&
            allowed('Create') &&
            item('Collection', HandCoins)}
          <div>{refundActions(s)}</div>
        </div>
      </Modal>
    )
  }
  return (
    <div className="tx">
      <div className="tx-heading">
        <div>
          <h1>{t(cashier ? 'Previous bills' : 'Receipts & Transactions')}</h1>
          <p>
            {branch.name} <span>·</span> <Clock3 size={14} /> {date(today)} · {time(clock.toISOString())}
          </p>
        </div>
        <div className="tx-tools">
          <Button
            variant="outline"
            title={t('Refresh')}
            aria-label={t('Refresh')}
            disabled={query.isFetching || invalid}
            onClick={refresh}
          >
            <RotateCw size={16} className={query.isFetching ? 'animate-spin' : ''} />
            <span>{t('Refresh')}</span>
          </Button>
          {admin && (
            <Button
              variant="outline"
              onClick={() => {
                clear()
                apply({ state: 'Refund requested' })
              }}
            >
              <Undo2 size={16} />
              {t('Refund requests')}
              {snapshot?.today?.pending ? ' (' + snapshot.today.pending + ')' : ''}
            </Button>
          )}
          {admin && allowed('Export') && (
            <Button
              variant="outline"
              disabled={!data?.count || input !== filter.q}
              onClick={() => show('report')}
            >
              <Download size={16} />
              {t('Export')}
            </Button>
          )}
          {admin && branch.mode !== 'Pharmacy' && allowed('Create') && (
            <Button variant="outline" onClick={() => show('service')}>
              {t('Service fees')}
            </Button>
          )}
          {canSell && allowed('Create') && (
            <Button className="tx-new" onClick={() => go('pos')}>
              <Plus size={18} />
              {t('New sale')}
            </Button>
          )}
        </div>
      </div>
      {!cashier &&
        (snapshot?.today ? (
          <Metrics today={snapshot.today} />
        ) : (
          <div className="tx-placeholder" aria-busy={query.isFetching} />
        ))}
      <section className="tx-board">
        <div className="tx-search-row">
          <div
            className="tx-search"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) suggest(false)
            }}
          >
            <Search size={18} />
            <input
              type="search"
              ref={search}
              value={input}
              placeholder={t('Receipt number or product')}
              aria-label={t('Search receipts')}
              onFocus={() => suggest(true)}
              onChange={(e) => {
                type(e.target.value)
                suggest(true)
              }}
              maxLength={120}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault()
                  suggest(false)
                }
                if (e.key === 'Enter') {
                  suggest(false)
                  apply({ q: input })
                }
              }}
            />
            {input ? (
              <button
                aria-label={t('Clear search')}
                onClick={() => {
                  type('')
                  apply({ q: '' })
                  search.current?.focus()
                }}
              >
                <X size={18} />
              </button>
            ) : (
              <kbd>F2</kbd>
            )}
            {focus && input.trim() && input === filter.q && !!data?.sales.length && (
              <div className="tx-suggest">
                {data.sales.slice(0, 4).map((s) => (
                  <button key={s.id} onClick={() => open(s)}>
                    #{s.num} · {s.receipt_info?.customer || t('Walk-in customer')} · {s.lines[0]?.name} ·{' '}
                    {money(s.total)}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            className="tx-mobile-filter"
            aria-label={t('Filters')}
            aria-expanded={expanded}
            onClick={() => expand(!expanded)}
          >
            <SlidersHorizontal size={18} />
            {options && '•'}
          </button>
          <div className="tx-selects" data-expanded={expanded}>
            <select
              className="tx-mobile-sort"
              aria-label={t('Sort by')}
              value={sort + (asc ? '+' : '-')}
              onChange={(e) => {
                order(e.target.value.slice(0, -1))
                direction(e.target.value.endsWith('+'))
                move(0)
              }}
            >
              {Object.entries({ at: 'Date', total: 'Total', num: 'Receipt' }).flatMap(([k, v]) =>
                ['-', '+'].map((d) => (
                  <option key={k + d} value={k + d}>
                    {t(v)} {d === '-' ? '↓' : '↑'}
                  </option>
                )),
              )}
            </select>
            {select('payment', 'All payments', methods)}
            {select('state', 'All statuses', states)}
            {admin && select('seller', 'All staff', Object.keys(snapshot?.staff || {}))}
          </div>
        </div>
        <div className="tx-dates" data-expanded={expanded}>
          <CalendarDays size={16} />
          {ranges.map((v) => (
            <button key={v} aria-pressed={filter.preset === v} onClick={() => apply({ preset: v })}>
              {t(v)}
            </button>
          ))}
          <button className="tx-clear" disabled={!options && !input} onClick={clear}>
            {t('Clear filters')}
          </button>
        </div>
        {filter.preset === 'Custom range' && (
          <div className="tx-range">
            {(['from', 'to'] as const).map((k) => (
              <label key={k}>
                {t(k === 'from' ? 'From' : 'To')}
                <input type="date" value={filter[k]} onChange={(e) => apply({ [k]: e.target.value })} />
              </label>
            ))}
          </div>
        )}
        {invalid ? (
          <p role="alert">{t('Check date range')}</p>
        ) : !data ? (
          <div role="status" className="tx-loading">
            {t('Loading')}
          </div>
        ) : !data.sales.length ? (
          <div className="tx-empty">
            <ReceiptText size={32} />
            <strong>{t('No matching receipts')}</strong>
            <Button variant="outline" onClick={clear}>
              {t('Clear filters')}
            </Button>
          </div>
        ) : (
          <>
            <div className="tx-list" inert={input !== filter.q}>
              <table>
                <thead>
                  <tr>
                    {sortLabel('num', 'Receipt')}
                    {sortLabel('at', 'Date')}
                    <th>{t('Customer')}</th>
                    <th>{t('Items')}</th>
                    <th>{t('Payment')}</th>
                    {sortLabel('total', 'Total')}
                    <th>{t('Status')}</th>
                    <th>{t('Actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.sales.map((s) => {
                    const invoice = s.receipt_info?.invoice
                    const short = invoice?.split('-').slice(-2).join('-')
                    return (
                      <tr
                        key={s.id}
                        onClick={(e) => {
                          if (!(e.target as Element).closest('button')) open(s)
                        }}
                      >
                        <td>
                          <div className="tx-id">
                            <button onClick={() => open(s)}>#{s.num}</button>
                            <button
                              className="tx-icon"
                              title={t('Copy invoice number')}
                              aria-label={t('Copy invoice number')}
                              onClick={() => copy(s)}
                            >
                              <Copy size={14} />
                            </button>
                          </div>
                          {invoice && <small title={invoice}>{short}</small>}
                        </td>
                        <td>
                          {date(s.at)}
                          <small>{time(s.at)}</small>
                        </td>
                        <td>
                          {s.receipt_info?.customer || t('Walk-in customer')}
                          <small>{s.receipt_info?.cashier}</small>
                        </td>
                        <td>
                          <Items sale={s} />
                        </td>
                        <td>
                          <span className="tx-pay">
                            {s.payment === 'Cash' && <Banknote size={15} />}
                            {t(s.payment)}
                          </span>
                          {s.payment !== s.method && <small>{t(s.method)}</small>}
                        </td>
                        <td>
                          <strong>LKR {money(s.total)}</strong>
                          {!!s.balance && !s.reversed && (
                            <small>
                              {t('Balance')} {money(s.balance)}
                            </small>
                          )}
                        </td>
                        <td>
                          <Status value={s.status} />
                        </td>
                        <td>
                          <div className="tx-actions">
                            <button
                              title={t('View receipt')}
                              aria-label={t('Receipt')}
                              onClick={() => open(s)}
                            >
                              <Eye />
                            </button>
                            {printable && (
                              <>
                                <button
                                  title={t('Quick print')}
                                  aria-label={t('Quick print')}
                                  onClick={() => open(s, 'print')}
                                >
                                  <Printer />
                                </button>
                                <button
                                  title={t('Share receipt')}
                                  aria-label={t('Share receipt')}
                                  onClick={() => open(s, 'WhatsApp')}
                                >
                                  <Share2 />
                                </button>
                              </>
                            )}
                            <button
                              title={t('More options')}
                              aria-label={t('More options')}
                              onClick={() => open(s, 'menu')}
                            >
                              <Ellipsis />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {(!cashier || page > 0 || hasNext) && (
              <div className="tx-page">
                {!cashier && data.count !== undefined && (
                  <>
                    <span>
                      {page * size + 1}–{Math.min(data.count, (page + 1) * size)} / {data.count}
                    </span>
                    <select
                      aria-label={t('Rows per page')}
                      value={size}
                      onChange={(e) => {
                        resize(Number(e.target.value))
                        move(0)
                      }}
                    >
                      {[10, 25, 50, 100].map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                  </>
                )}
                <button disabled={!page} aria-label={t('Previous')} onClick={() => move(page - 1)}>
                  <ChevronLeft size={17} />
                </button>
                {!cashier && (
                  <>
                    {page + 1} / {pages}
                  </>
                )}
                <button disabled={!hasNext} aria-label={t('Next')} onClick={() => move(page + 1)}>
                  <ChevronRight size={17} />
                </button>
              </div>
            )}
          </>
        )}
      </section>
      {!cashier && (
        <section className="tx-extras">
          <button className="tx-cash-toggle" aria-expanded={journal} onClick={() => ledger(!journal)}>
            <Wallet size={19} />
            {t('Cash journal')}
            <ChevronDown size={16} />
          </button>
          {journal && <CashPanel {...props} />}
          <button aria-expanded={analytics} onClick={() => chart(!analytics)}>
            <ChartColumn size={19} />
            {t('Payment analytics')}
            <ChevronDown size={16} />
          </button>
          {analytics &&
            (data?.charts ? <Analytics charts={data.charts} admin={admin} /> : <small>{t('Loading')}</small>)}
        </section>
      )}
      {action === 'report' && <ReportDialog run={run} branch={branch} filters={params} close={close} />}
      {action === 'service' && (
        <Modal title="Service fees" close={close}>
          <Form
            fields={[
              ['barcode', 'Service code'],
              ['name', 'Service'],
              ['price', 'Price', 'number'],
            ]}
            save={async (x) => {
              const result = await run('service', x)
              if (result) close()
              return result
            }}
          />
        </Modal>
      )}
      {sale &&
        (action === 'menu' ? (
          menu(sale)
        ) : action === 'Collection' ? (
          <CashAction run={run} kind="Collection" sale={sale} trigger onClose={close} />
        ) : action.includes('refund') ? (
          <Refund kind={action} sale={sale} run={run} close={close} />
        ) : (
          <Modal title="Receipt" close={close}>
            <Receipt
              logo={data?.logo}
              branch={branch}
              run={run}
              sale={sale}
              action={action === 'view' ? undefined : action}
              copy
            />
            <SaleHistory sale={sale} />
            <div className="tx-menu">{refundActions(sale)}</div>
          </Modal>
        ))}
      {canSell && allowed('Create') && (
        <div className="tx-float">
          <Button onClick={() => go('pos')}>
            <Plus size={18} />
            {t('New sale')}
          </Button>
        </div>
      )}
      {notice && (
        <div className="toast" role="status">
          {t(notice)}
        </div>
      )}
    </div>
  )
}
