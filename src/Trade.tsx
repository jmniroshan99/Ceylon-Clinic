import { BillFrame, Quantity, Requests, useBills } from './Bills'
import { TillSummary, Journal, ReceiptCode, entryTotal, SaleAction, paymentStatus } from './Payments'
import './billing.css'
import { useState, useRef, useEffect } from 'react'
import Papa from 'papaparse'
import {
  Banknote,
  Minus,
  Plus,
  Printer,
  ShoppingCart,
  Trash2,
  ArrowRight,
  CreditCard,
  QrCode,
  Landmark,
} from 'lucide-react'
import { BusinessError, useData, money, date, time, day } from './api'
import { Button, Modal, Form, Find, Heading, Empty, Load, Tag, printBlock, type Field } from './ui'
import { t } from './i18n'
import { Inventory, Monitor } from './Inventory'
import { TillSearch } from './TillSearch'
import { matchesItem } from './stockMath'
import { catalogueDefaults } from './stockDefaults'
import { Medicines, recallUrl, type Selection } from './Medicines'
import type { Input, Stock, Sale, Line, Props, Item } from './types'
const batchFields: Field[] = [
  ['barcode', 'Barcode'],
  ['name', 'Product'],
  ['generic', 'Generic name'],
  ['strength', 'Strength'],
  ['form', 'Form'],
  ['price', 'Unit price', 'number'],
  ['cost', 'Unit cost', 'number'],
  ['ceiling', 'Price ceiling', 'number', '', true],
  ['reorder', 'Reorder level', 'number', 20],
  ['lot', 'Batch'],
  ['expiry', 'Expiry', 'date'],
  ['packs', 'Packs', 'number', 1],
  ['units', 'Units per pack', 'number', 1],
  ['rx', 'Prescription only', 'checkbox', false, true],
]
function Import({ receive }: { receive: (v: Input[]) => Promise<unknown> }) {
  const [rows, set] = useState<Input[]>([]),
    [error, warn] = useState('')
  const headers = batchFields.map((f) => f[0])
  return (
    <div className="stack">
      <a
        className="link"
        href={
          'data:text/csv;charset=utf-8,' +
          encodeURIComponent([...headers, 'ceiling_checked'].join(',') + '\n')
        }
        download="batch-template.csv"
      >
        {t('Download CSV template')}
      </a>
      <input
        type="file"
        accept=".csv"
        aria-label="CSV"
        onChange={(e) => {
          const f = e.target.files?.[0]
          set([])
          if (!f) return
          if (f.size > 120000) {
            warn('File too large')
            return
          }
          Papa.parse<Record<string, string>>(f, {
            header: true,
            skipEmptyLines: true,
            complete: ({ data, errors }) => {
              const bad = data.findIndex(
                (row, i) =>
                  headers.some((k) => k !== 'ceiling' && !row[k]) ||
                  (!!row.ceiling && row.ceiling_checked !== 'true') ||
                  !['true', 'false'].includes(row.rx) ||
                  Number(row.price) <= 0 ||
                  data.slice(0, i).some((a) => a.barcode === row.barcode && a.lot === row.lot),
              )
              if (bad >= 0 || errors.length || data.length > 100) {
                warn(bad >= 0 ? 'Invalid row ' + (bad + 2) : 'Check CSV format and limit to 100 rows')
                return
              }
              warn('')
              set(data)
            },
          })
        }}
      />
      {error && <p role="alert">{t(error)}</p>}
      {rows.map((v, i) => (
        <p key={i}>
          {String(v.name)} · {String(v.lot)} · {String(v.packs)} × {String(v.units)} · {String(v.price)}
        </p>
      ))}
      {!!rows.length && <Button onClick={() => receive(rows)}>{t('Receive stock')}</Button>}
    </div>
  )
}
function Receipt({
  sale,
  copy,
  branch,
  run,
  logo,
}: { sale: Sale; copy: boolean; logo?: string } & Pick<Props, 'branch' | 'run'>) {
  const [paper, size] = useState(localStorage.getItem('receipt-size') || '80mm')
  return (
    <>
      <select
        aria-label={t('Receipt size')}
        value={paper}
        onChange={(e) => {
          size(e.target.value)
          localStorage.setItem('receipt-size', e.target.value)
        }}
      >
        {['58mm', '80mm', 'A4'].map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
      <article id="receipt" className="receipt" data-paper={paper}>
        {logo?.startsWith('data:image/png;base64,') && <img alt="" src={logo} width="52" />}
        <h2>{branch.name}</h2>
        {sale.receipt_info && (
          <>
            <p>{sale.receipt_info.address}</p>
            <b>{sale.receipt_info.invoice}</b>
            <p>
              {t('Cashier')} · {sale.receipt_info.cashier}
            </p>
            <p>
              {t('Customer')} · {sale.receipt_info.customer || t('Walk-in customer')}
            </p>
          </>
        )}
        <strong>
          {t('Receipt')} #{sale.num} {copy && t('COPY')} {sale.reversed && t('Reversed')}
        </strong>
        <p>
          {date(sale.at)} · {time(sale.at)}
        </p>
        {sale.lines.map((l, i) => (
          <div className="row" key={i}>
            <span>
              {l.name}
              <small>
                {l.qty} {l.unit && t(l.unit)} × {money(l.price)}
                {l.reserved && <strong> · {t('Reserved at payment. Pharmacist handover required.')}</strong>}
              </small>
            </span>
            {money(l.qty * l.price)}
          </div>
        ))}
        {[
          ['Discount', sale.reduction],
          ['Tax', sale.tax],
          ['Total', sale.total],
          ['Cash', sale.tendered],
          [t(sale.method) + ' · ' + t('Recorded'), sale.other],
          ['Change', sale.tendered - sale.cash],
        ].map(([a, v], i) =>
          i === 4 && !v ? null : (
            <div className="row" key={i}>
              <strong>{t(String(a))}</strong>LKR {money(+v)}
            </div>
          ),
        )}
        {!!sale.credit && (
          <p>
            {t('Customer credit')} · LKR {money(sale.credit)}
          </p>
        )}
        {!!sale.returned && (
          <p>
            {t('Partial refund')} · LKR {money(sale.returned)}
          </p>
        )}
        <p>{t(sale.receipt_info?.header || branch.header || 'Thank you for visiting')}</p>
        <p>{sale.receipt_info?.footer}</p>
        <ReceiptCode code={String(sale.num)} />
      </article>
      <Button
        id="print-receipt"
        onClick={async () => {
          if (await run('print', { id: sale.id })) printBlock('receipt')
        }}
      >
        <Printer size={17} />
        {t('Print receipt')}
      </Button>
      <small>{t('Select Save as PDF in the print dialog to download.')}</small>
    </>
  )
}
export default function Trade(props: Props) {
  if (props.role === 'Super Admin') return <Monitor run={props.run} />
  return <BranchTrade key={props.branch.id} {...props} />
}
function BranchTrade(props: Props) {
  const query = useData<Stock>('stock', props.branch.id)
  // Keep an in-progress bill mounted if a manual stock refresh fails.
  if (query.data && (!query.isError || (props.page === 'pos' && !(query.error instanceof BusinessError))))
    return <Workspace {...props} data={query.data} refresh={async () => !(await query.refetch()).isError} />
  return <Load query={query}>{() => null}</Load>
}
function Workspace({
  data,
  branch,
  run,
  role,
  page,
  session,
  go,
  refresh,
}: Props & { data: Stock; refresh: () => Promise<boolean> }) {
  const [target, route] = useState('')
  const [saleDate, pickDate] = useState(''),
    [seller, pickSeller] = useState(''),
    [limit, more] = useState(30)
  const [catalogue, browse] = useState(data.batches?.length === 0)
  const [selection, pick] = useState<Selection>()
  const medicine = selection?.medicine
  const [mode, show] = useState(''),
    [selected, select] = useState(''),
    [q, search] = useState(''),
    [lines, cart] = useState<Line[]>([]),
    [sale, receipt] = useState<Sale>(),
    [discount, reduce] = useState(false),
    [method, choose] = useState('Cash'),
    [other, split] = useState(''),
    [cash, pay] = useState(''),
    [opening, setOpening] = useState('0'),
    [confirm, record] = useState(false),
    [warning, warn] = useState(''),
    [pending, lock] = useState<Input>()
  const key = useRef(crypto.randomUUID()),
    focus = useRef<HTMLInputElement>(null),
    shift = data.shifts[0]
  const pharmacy = role === 'Pharmacist',
    admin = role === 'Admin'
  const bills = useBills(data, run, lines, cart, discount, reduce, !!pending, session.uid, search, warn)
  const needsApproval = lines.some((l) => !l.approval && data.items.some((i) => i.id === l.item && i.rx))
  const quickPay = role === 'Cashier' && !!data.cashier_payment
  const blockedPayment = needsApproval && !quickPay
  const creditLeft = Math.max(
    0,
    Math.round(((bills.customer?.cap || 0) - (bills.customer?.debt || 0)) * 100) / 100,
  )
  const methods = (data.methods || ['Cash', 'Card', 'Bank', 'LankaQR']).filter(
    (m) => m !== 'Customer credit' || creditLeft > 0,
  )
  const watch =
    !!data.billing &&
    ((page === 'pos' && (needsApproval || !!bills.waiting.length)) || (page === 'stock' && pharmacy))
  useEffect(() => {
    if (!watch) return
    const tick = () => {
      if (!document.hidden && navigator.onLine) void refresh()
    }
    const timer = window.setInterval(tick, 30000)
    window.addEventListener('focus', tick)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', tick)
    }
  }, [watch, refresh])
  const approveRefund = (id: string) => admin && data.sales.find((v) => v.id === id)?.actor !== session.uid
  const name = (id: string) => data.items.find((i) => i.id === id)?.name
  const matches = (i: Item) => matchesItem(i, q) && i.active !== false
  const items = data.items.filter(matches)
  const receiptQuery = q.trim().toLowerCase().replace(/^#/, '')
  const receipts =
    page === 'sales'
      ? data.sales.filter(
          (s) =>
            (!saleDate || day(new Date(s.at)) === saleDate) &&
            (!seller || s.actor === seller) &&
            (s.receipt_info?.invoice.toLowerCase().includes(receiptQuery) ||
              s.receipt_info?.customer?.toLowerCase().includes(receiptQuery) ||
              String(s.num).includes(receiptQuery) ||
              s.lines.some((l) => l.name.toLowerCase().includes(receiptQuery))),
        )
      : []
  const staleBill =
    (!!bills.ticket &&
      !data.tickets?.some(
        (v) => v.visit === bills.ticket && lines.some((l) => l.item === v.item && l.qty === 1),
      )) ||
    lines.some((l) => {
      const item = data.items.find((i) => i.id === l.item)
      return (
        !item ||
        item.active === false ||
        data.blocked?.includes(item.item_no) ||
        item.price !== l.price ||
        (!item.rx && !!l.approval) ||
        (!!l.approval &&
          !data.approvals.some((a) => a.id === l.approval && a.item === l.item && a.qty === l.qty)) ||
        (!item.service &&
          lines.filter((line) => line.item === l.item).reduce((sum, line) => sum + line.qty, 0) > item.stock)
      )
    })
  const subtotal = lines.reduce((s, l) => s + Math.round(l.price * 100) * l.qty, 0),
    off = data.billing
      ? lines.reduce(
          (sum, l) =>
            sum +
            (discount || l.discount
              ? Math.round((Math.round(l.price * 100) * l.qty * Math.round(branch.discount * 100)) / 10000)
              : 0),
          0,
        )
      : discount
        ? Math.round((subtotal * branch.discount) / 100)
        : 0,
    fee = Math.round(((subtotal - off) * Math.round(branch.tax * 100)) / 10000),
    due = (subtotal - off + fee) / 100
  const amount = method === 'Cash' ? 0 : Number(other),
    change = (Math.round(Number(cash) * 100) + Math.round(amount * 100) - Math.round(due * 100)) / 100
  const expected = shift
    ? shift.float +
      entryTotal(data, shift.id) +
      data.sales.filter((s) => s.shift === shift.id && !s.reversed).reduce((n, s) => n + s.cash, 0)
    : 0
  const close = () => {
    key.current = crypto.randomUUID()
    show('')
    pick(undefined)
    warn('')
    focus.current?.focus()
  }
  const save = async (op: string, x: Input) => {
    const ok = await run(op, { ...x, inventory_request: key.current })
    if (ok) {
      key.current = crypto.randomUUID()
      close()
      if (op === 'receive') route('Batch management')
    }
    return ok
  }
  function setTender(next: string) {
    const part = next === 'Cash' ? 0 : next === 'Customer credit' ? Math.min(creditLeft, due) : due
    choose(next)
    split(String(part))
    pay(String(Math.round((due - part) * 100) / 100))
    record(false)
  }
  const review = (next = 'Cash') => {
    const invalid = document.querySelector<HTMLInputElement>('.cartLine input:invalid')
    if (invalid) {
      invalid.reportValidity()
      return
    }
    if (pending || staleBill || blockedPayment || !lines.length) return
    bills.toggle(false)
    if (!shift && !quickPay) {
      show('shift')
      return
    }
    setTender(next)
    setOpening('0')
    show('pay')
  }
  useEffect(() => {
    if (page !== 'pos') return
    function hot(e: KeyboardEvent) {
      if (e.key === 'F10' && (mode === 'receipt' || mode === 'copy')) {
        e.preventDefault()
        document.getElementById('print-receipt')?.click()
        return
      }
      if (mode || bills.panel || document.querySelector('.modal:not(:has(.mobile-cart))')) return
      if (e.key === 'F4' || e.key === 'F6') {
        e.preventDefault()
        if (e.key === 'F4') void bills.hold()
        else bills.viewCustomer()
        return
      }
      if (e.key === 'F2') {
        e.preventDefault()
        bills.toggle(false)
        requestAnimationFrame(() => focus.current?.focus())
      }
      if (e.key === 'F8' || e.key === 'F9') {
        e.preventDefault()
        review()
      }
    }
    window.addEventListener('keydown', hot)
    return () => window.removeEventListener('keydown', hot)
  })
  function add(i: Item, qty = i.sealed ? i.strip * i.box : 1, approval?: string, fromSearch = true) {
    if (pending || data.blocked?.includes(i.item_no) || i.active === false || (!i.rx && approval)) return
    if (approval) {
      if (lines.some((l) => l.approval === approval)) return
      const draft = lines.find((l) => l.item === i.id && !l.approval)
      if (draft) {
        if (
          !data.approvals.some((a) => a.id === approval && a.item === i.id && a.qty === qty) ||
          lines.filter((l) => l.item === i.id && l !== draft).reduce((n, l) => n + l.qty, qty) > i.stock
        )
          return
        cart(lines.map((l) => (l === draft ? { ...l, price: i.price, qty, approval } : l)))
        bills.added(i)
        warn('')
        search('')
        return
      }
    }
    const line = lines.find((l) => l.item === i.id && l.approval === approval)
    if (!i.service && lines.filter((l) => l.item === i.id).reduce((n, l) => n + l.qty, 0) + qty > i.stock) {
      warn('Insufficient eligible stock')
      return
    }
    warn('')
    if (qty > 0) bills.added(i)
    if (line && qty + line.qty <= 0 && data.tickets?.some((v) => v.visit === bills.ticket && v.item === i.id))
      bills.setTicket('')
    cart(
      line
        ? lines.map((l) => (l === line ? { ...l, qty: l.qty + qty } : l)).filter((l) => l.qty > 0)
        : [...lines, { item: i.id, name: i.name, price: i.price, qty, approval }],
    )
    if (!fromSearch) return
    search('')
    if (!window.matchMedia('(pointer: coarse)').matches) focus.current?.focus()
    else focus.current?.blur()
  }
  async function checkout() {
    if (!pending && (blockedPayment || staleBill)) return
    const payload = pending || {
      id: key.current,
      ...bills.payload,
      lines,
      cash: Number(cash),
      other: amount,
      method,
      confirmed: confirm,
      opening: quickPay && !shift ? Number(opening) : undefined,
      reserve: quickPay && needsApproval,
      expected: due,
      discount,
    }
    lock(payload)
    let rejected = false
    const result = await run<Sale>('checkout', payload, branch.id, (message) => {
      rejected = true
      lock(undefined)
      close()
      warn(message)
    })
    if (result) {
      lock(undefined)
      receipt(result)
      bills.reset(true)
      key.current = crypto.randomUUID()
      show('receipt')
    } else if (!rejected) warn('Check receipts before changing this sale. Retry uses the same request.')
  }
  const chosen = data.batches?.find((a) => a.id === selected)
  const heading: Record<string, string> = {
    pos: 'Point of sale',
    sales: 'Receipts',
    stock: 'Inventory',
    orders: 'Purchasing',
  }
  return (
    <>
      <Heading title={heading[page]} sub={branch.name}>
        {page === 'pos' && (
          <>
            {bills.toolbar}
            <Tag tone={shift ? 'green' : 'amber'}>{t(shift ? 'Shift open' : 'Shift closed')}</Tag>
            <Button variant="outline" onClick={() => show(shift ? 'close' : 'shift')}>
              {t(shift ? 'Close shift' : 'Open shift')}
            </Button>
          </>
        )}
        {page === 'stock' && pharmacy && (
          <>
            <Button variant="outline" onClick={() => show('csv')}>
              {t('Import CSV')}
            </Button>
            <Button onClick={() => show('receive')}>
              <Plus size={16} />
              {t('Receive stock')}
            </Button>
          </>
        )}
        {admin && branch.mode !== 'Pharmacy' && page === 'sales' && (
          <Button onClick={() => show('service')}>{t('Service fees')}</Button>
        )}
      </Heading>
      {page === 'pos' && data.billing && <TillSummary data={data} uid={session.uid} run={run} />}
      {page === 'pos' && !data.billing && (
        <p className="medicine-note">{t('Run 08-billing.sql to enable held bills and requests.')}</p>
      )}
      {page === 'stock' && pharmacy && <Requests route={route} data={data} run={run} go={go} />}
      {page === 'pos' && (
        <div className="pos">
          {!!(lines.length + bills.waiting.length) && (
            <Button className="bill-jump" onClick={() => bills.toggle(true)}>
              <ShoppingCart size={17} />
              <span aria-hidden="true">{lines.length + bills.waiting.length}</span>
              {t('View bill')} · LKR {money(due)}
            </Button>
          )}
          <TillSearch
            queue={bills.queue}
            waiting={bills.waiting}
            scope={'favorites:' + session.uid + ':' + branch.id}
            servicesOnly={role === 'Receptionist' || branch.mode === 'Clinic'}
            data={data}
            items={items}
            query={q}
            search={(v) => {
              search(v)
              warn('')
            }}
            input={focus}
            lines={lines}
            add={add}
            pending={!!pending}
            refresh={refresh}
          />
          <BillFrame mobile={bills.mobile} close={() => bills.toggle(false)}>
            <h2 className="flex gap-2 items-center">
              <ShoppingCart size={20} />
              {t('Current sale')}
            </h2>
            <small>
              {branch.label} · {date(day())} · {t('Draft')}{' '}
              {bills.draft?.id.slice(0, 8) || key.current.slice(0, 8)}
            </small>
            {bills.header}
            {!shift && (
              <p className="medicine-note">
                {t(quickPay ? 'Your first payment opens the shift.' : 'Open a shift before checkout.')}
              </p>
            )}
            {blockedPayment && role === 'Cashier' && (
              <p className="medicine-note">{t('Apply 12-cashier-payment.sql and refresh stock.')}</p>
            )}
            {!lines.length && !bills.waiting.length && <Empty text="Scan or select a product" />}
            {lines.map((l, i) => {
              const item = data.items.find((v) => v.id === l.item)
              const step = item?.sealed ? item.box * item.strip : 1
              return (
                <div className="cartLine" key={i}>
                  <strong>{l.name}</strong>
                  {item?.rx && !l.approval && (
                    <Tag tone="amber">{t(quickPay ? 'Pharmacist handover' : 'Approval before payment')}</Tag>
                  )}
                  <small>
                    {item?.item_no && item.item_no + ' · '}
                    {l.qty} × LKR {money(l.price)} {item?.unit && ' · ' + t(item.unit)}
                  </small>
                  {data.billing && branch.discount > 0 && (
                    <label className="check">
                      <input
                        type="checkbox"
                        disabled={!!pending || discount}
                        checked={discount || !!l.discount}
                        onChange={(e) =>
                          cart(lines.map((a) => (a === l ? { ...a, discount: e.target.checked } : a)))
                        }
                      />
                      {t('Discount')} {branch.discount}%
                    </label>
                  )}
                  <div className="row">
                    <div className="counter">
                      {item && !l.approval && (
                        <button
                          aria-label="Decrease"
                          disabled={!!pending || staleBill}
                          onClick={() => add(item, -step, undefined, false)}
                        >
                          <Minus size={15} />
                        </button>
                      )}
                      {item && !l.approval ? (
                        <Quantity
                          qty={l.qty}
                          step={step}
                          max={item.service ? undefined : item.stock}
                          disabled={!!pending || staleBill}
                          change={(n) => add(item, n - l.qty, undefined, false)}
                        />
                      ) : (
                        l.qty
                      )}
                      {item && !l.approval && (
                        <button
                          disabled={!!pending || staleBill}
                          aria-label="Increase"
                          onClick={() => add(item, step, undefined, false)}
                        >
                          <Plus size={15} />
                        </button>
                      )}
                    </div>
                    {money(l.qty * l.price)}
                    <button
                      disabled={!!pending}
                      aria-label="Remove"
                      onClick={() => {
                        cart(lines.filter((a) => a !== l))
                        if (data.tickets?.some((v) => v.visit === bills.ticket && v.item === l.item))
                          bills.setTicket('')
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              )
            })}
            {bills.footer}
            <div className="row">
              {t('Subtotal')}
              <b>{money(subtotal / 100)}</b>
            </div>
            {!!off && (
              <div className="row">
                {t('Discount')}
                <b>−{money(off / 100)}</b>
              </div>
            )}
            {branch.discount > 0 && (
              <label className="check">
                <input
                  type="checkbox"
                  disabled={!!pending}
                  checked={discount}
                  onChange={(e) => reduce(e.target.checked)}
                />
                {t('Discount')} {branch.discount}%
              </label>
            )}
            <div className="row">
              {t('Tax')}
              <strong>{money(fee / 100)}</strong>
            </div>
            <h2 className="row">
              {t('Total')}
              <span>LKR {money(due)}</span>
            </h2>
            {quickPay && !!lines.length && !pending && (
              <div className="pay-options" role="group" aria-label={t('Payment method')}>
                {[
                  'Cash',
                  'Card',
                  'LankaQR',
                  'Bank',
                  'Debit card',
                  'Credit card',
                  'Other QR',
                  'Customer credit',
                ]
                  .filter((v) => methods.includes(v))
                  .slice(0, 4)
                  .map((v) => {
                    const Icon =
                      v === 'Cash'
                        ? Banknote
                        : v.includes('QR')
                          ? QrCode
                          : v === 'Bank'
                            ? Landmark
                            : CreditCard
                    return (
                      <Button key={v} variant="outline" disabled={staleBill} onClick={() => review(v)}>
                        <Icon size={17} />
                        {t(v)}
                      </Button>
                    )
                  })}
              </div>
            )}
            {warning && <p role="alert">{t(warning)}</p>}
            {staleBill && !pending && (
              <p role="alert">
                {t('Stock, approval or price changed. Remove affected lines and add them again.')}
              </p>
            )}
            {pending ? (
              <>
                <Button onClick={checkout}>{t('Retry')}</Button>
                <Button variant="outline" onClick={() => go('sales')}>
                  {t('Check receipts')}
                </Button>
              </>
            ) : (
              <Button disabled={!lines.length || staleBill || blockedPayment} onClick={() => review()}>
                <Banknote size={19} />
                {blockedPayment
                  ? t('Select an approved prescription')
                  : t(shift || quickPay ? 'Checkout' : 'Open shift to check out') + ' · F8'}
              </Button>
            )}
          </BillFrame>
        </div>
      )}
      {page === 'sales' && (
        <section className="panel stack">
          {data.billing && <Journal data={data} run={run} admin={admin} uid={session.uid} />}
          <Find value={q} set={search} placeholder="Receipt number or product" />
          <div className="till-tools">
            <input
              aria-label={t('Date')}
              type="date"
              value={saleDate}
              onChange={(e) => pickDate(e.target.value)}
            />
            {admin && (
              <select aria-label={t('Cashier')} value={seller} onChange={(e) => pickSeller(e.target.value)}>
                <option value="">{t('All staff')}</option>
                {Object.entries(data.staff || {}).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </div>
          {receipts.length > limit && (
            <Button variant="outline" onClick={() => more(limit + 30)}>
              {t('Show more')}
            </Button>
          )}
          {!receipts.length && <Empty />}
          {receipts.slice(0, limit).map((s) => (
            <div className="row list" key={s.id}>
              <div className="receipt-info">
                <strong>
                  #{s.num} · {date(s.at)} {time(s.at)}
                </strong>
                {s.receipt_info && (
                  <small>
                    {s.receipt_info.invoice} · {s.receipt_info.cashier} ·{' '}
                    {s.receipt_info.customer || t('Walk-in customer')}
                  </small>
                )}
                <small>{s.lines.map((l) => l.name).join(', ')}</small>
              </div>
              <strong>LKR {money(s.total)}</strong>
              {!s.reversed && <Tag>{t(paymentStatus(s))}</Tag>}
              {data.billing && !s.reversed && <SaleAction data={data} sale={s} run={run} uid={session.uid} />}

              <Button
                variant="outline"
                onClick={() => {
                  receipt(s)
                  show('copy')
                }}
              >
                <Printer size={16} />
                {t('Receipt')}
              </Button>
              {branch.denied?.includes('Refund') ||
              data.journal?.some((j) => j.sale === s.id && j.accepted !== false) ? null : s.reversed ? (
                <Tag tone="red">{t('Reversed')}</Tag>
              ) : s.requested && !approveRefund(s.id) ? (
                <Tag>{t('Requested')}</Tag>
              ) : s.requested || !approveRefund(s.id) ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    select(s.id)
                    show('refund')
                  }}
                >
                  {t(approveRefund(s.id) ? 'Approve refund' : 'Request refund')}
                </Button>
              ) : (
                <small>{t(s.method)}</small>
              )}
            </div>
          ))}
        </section>
      )}
      {page === 'stock' && data.inventory_version && (
        <Inventory
          props={{ branch, run, role, page, session, go }}
          data={data}
          initial={target}
          onBrowse={() => route('')}
          receive={(entry) => {
            pick(entry)
            show('receive')
          }}
          manage={(id) => {
            select(id)
            show('batch')
          }}
        />
      )}
      {page === 'stock' && !data.inventory_version && (
        <section className="panel stack">
          <p className="medicine-note">{t('Run 06-inventory.sql to activate item management.')}</p>
          <div className="medicine-switch">
            <button aria-pressed={!catalogue} onClick={() => browse(false)}>
              {t('Branch stock')} · {data.batches.length}
            </button>
            <button aria-pressed={catalogue} onClick={() => browse(true)}>
              {t('Medicine catalogue')}
            </button>
          </div>
          {catalogue ? (
            <Medicines
              receive={
                pharmacy
                  ? (entry) => {
                      pick(entry)
                      show('receive')
                    }
                  : undefined
              }
            />
          ) : (
            <>
              <Find value={q} set={search} placeholder="Search products or batches" />
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      {['Product', 'Batch', 'Expiry', 'Stock', 'Cost', 'Price', 'Status', ''].map((s) => (
                        <th key={s}>{t(s)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.batches
                      .filter(
                        (a) =>
                          items.some((i) => i.id === a.item) || a.lot.toLowerCase().includes(q.toLowerCase()),
                      )
                      .map((a) => {
                        const i = data.items.find((i) => i.id === a.item)!
                        const status =
                          a.state !== 'Available'
                            ? a.state
                            : a.expiry < day()
                              ? 'Expired'
                              : a.expiry <= day(new Date(Date.now() + branch.warning * 86400000))
                                ? 'Expiring'
                                : i.stock <= i.reorder
                                  ? 'Low stock'
                                  : 'Available'
                        return (
                          <tr key={a.id}>
                            <td>
                              <strong>{i.name}</strong>
                              <small>
                                {i.barcode} · {i.form} {i.strength}
                              </small>
                            </td>
                            <td>{a.lot}</td>
                            <td>{date(a.expiry)}</td>
                            <td>{a.qty}</td>
                            <td>{money(a.cost)}</td>
                            <td>{money(i.price)}</td>
                            <td>
                              <Tag tone={status === 'Available' ? 'green' : 'amber'}>{t(status)}</Tag>
                            </td>
                            <td>
                              {pharmacy && (
                                <button
                                  className="link"
                                  onClick={() => {
                                    select(a.id)
                                    show('batch')
                                  }}
                                >
                                  {t('Manage')}
                                  <ArrowRight size={14} />
                                </button>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                  </tbody>
                </table>
              </div>
              {!data.batches.length && <Empty />}
            </>
          )}
        </section>
      )}
      {page === 'orders' && (
        <div className="two">
          <section className="panel stack">
            <h2>{t('Suppliers')}</h2>
            <Form fields={[['name', 'Name']]} save={(x) => run('supplier', x)} submit="Add supplier" />
            {data.suppliers.map((s) => (
              <p key={s.id}>{s.name}</p>
            ))}
          </section>
          <section className="panel stack">
            <h2>{t('Purchase orders')}</h2>
            <Form
              fields={[
                ['supplier', 'Supplier', data.suppliers.map((s) => [s.id, s.name])],
                ['description', 'Order details', 'textarea'],
              ]}
              save={(x) => run('order', x)}
              submit="Create order"
            />
            {data.orders.map((s) => (
              <div className="row list" key={s.id}>
                <div>
                  <b>
                    {s.code} · {data.suppliers.find((v) => v.id === s.supplier)?.name}
                  </b>
                  <p>
                    {s.description} · {t(s.received ? 'Received' : s.approved_by ? 'Approved' : 'Pending')}
                  </p>
                  {s.lines?.map((l, n) => (
                    <small key={n}>
                      {name(l.item)} × {l.qty}
                    </small>
                  ))}
                </div>
                {admin && data.inventory_version && !s.received && !s.approved_by && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      if (window.confirm(t('Approve') + ' ' + s.code + '?'))
                        void run('approve_order', { id: s.id })
                    }}
                  >
                    {t('Approve')}
                  </Button>
                )}
              </div>
            ))}
          </section>
        </div>
      )}
      {mode && (
        <Modal
          title={
            (
              {
                pay: 'Payment',
                shift: 'Open shift',
                close: 'Close shift',
                csv: 'Import CSV',
                receive: 'Receive stock',
                batch: 'Manage batch',
                receipt: 'Sale completed',
                copy: 'Receipt',
                refund: 'Refund',
                service: 'Service fees',
              } as Record<string, string>
            )[mode]
          }
          close={close}
        >
          {mode === 'shift' && (
            <Form
              fields={[['float', 'Opening cash', 'number', 0]]}
              save={(x) => save('shift', x)}
              submit="Open shift"
            />
          )}
          {mode === 'close' && (
            <>
              <p>
                {t('Expected cash')} · LKR {money(expected)}
              </p>
              <Form
                fields={[['counted', 'Cash counted', 'number']]}
                submit="Close shift"
                save={(x) => save('close', x)}
              />
            </>
          )}
          {mode === 'pay' && (
            <form
              className="form payment-form"
              onSubmit={(e) => {
                e.preventDefault()
                checkout()
              }}
            >
              <div className="row payment-total">
                <span>{t('Total')}</span>
                <h2>LKR {money(due)}</h2>
              </div>
              {quickPay && !shift && (
                <label className="opening-cash">
                  <span>
                    {t('Opening cash')} · LKR<small>{t('Your first payment opens the shift.')}</small>
                  </span>
                  <input
                    aria-label={t('Opening cash')}
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step=".01"
                    required
                    disabled={!!pending}
                    value={opening}
                    onChange={(e) => setOpening(e.target.value)}
                  />
                </label>
              )}
              {quickPay && needsApproval && (
                <p className="medicine-note">
                  {t('Payment reserves these items for pharmacist handover.')}{' '}
                  {lines
                    .filter((l) => !l.approval && data.items.some((i) => i.id === l.item && i.rx))
                    .map((l) => l.name)
                    .join(', ')}
                </p>
              )}
              {!!bills.waiting.length && (
                <p className="medicine-note">
                  {t('Excluded from total')} · {bills.waiting.map((v) => v.name).join(', ')}
                </p>
              )}
              <label>
                {t('Payment method')}
                <select disabled={!!pending} value={method} onChange={(e) => setTender(e.target.value)}>
                  {methods.map((m) => (
                    <option key={m} value={m}>
                      {t(m)}
                    </option>
                  ))}
                </select>
              </label>
              {method === 'Customer credit' && (
                <p>
                  {t('Available')} · LKR {money((bills.customer?.cap || 0) - (bills.customer?.debt || 0))}
                </p>
              )}
              {method !== 'Cash' && (
                <>
                  <label>
                    {t('Recorded amount')}
                    <input
                      type="number"
                      required
                      min="0.01"
                      inputMode="decimal"
                      max={method === 'Customer credit' ? Math.min(creditLeft, due) : due}
                      step=".01"
                      disabled={!!pending}
                      value={other}
                      onChange={(e) => {
                        split(e.target.value)
                        record(false)
                        pay(String(Math.max(0, Math.round((due - Number(e.target.value)) * 100) / 100)))
                      }}
                    />
                  </label>
                  <small>{t('For a split payment, enter the non-cash amount. The rest is cash.')}</small>
                  <label className="check">
                    <input
                      type="checkbox"
                      required
                      checked={confirm}
                      disabled={!!pending}
                      onChange={(e) => record(e.target.checked)}
                    />
                    {t(
                      method === 'Customer credit'
                        ? 'Confirm customer credit'
                        : 'Payment confirmed separately',
                    )}
                  </label>
                </>
              )}
              {(method === 'Cash' || amount < due) && (
                <>
                  <label>
                    {t('Cash tendered')}
                    <input
                      inputMode="decimal"
                      onFocus={(e) => e.target.select()}
                      autoFocus
                      required
                      type="number"
                      min="0"
                      step=".01"
                      disabled={!!pending}
                      value={cash}
                      onChange={(e) => pay(e.target.value)}
                    />
                  </label>
                  <div className="till-tools cash-keys">
                    <Button
                      type="button"
                      disabled={!!pending}
                      variant="outline"
                      onClick={() => pay(String(Math.max(0, Math.round((due - amount) * 100) / 100)))}
                    >
                      {t('Exact amount')}
                    </Button>
                    {[20, 50, 100, 500, 1000, 2000, 5000]
                      .filter((n) => n > Math.round((due - amount) * 100) / 100)
                      .slice(0, 4)
                      .map((n) => (
                        <Button
                          type="button"
                          key={n}
                          disabled={!!pending}
                          variant="outline"
                          onClick={() => pay(String(n))}
                        >
                          {n}
                        </Button>
                      ))}
                  </div>
                  <h2 className="row" aria-live="polite">
                    {t(change < 0 ? 'Outstanding' : 'Change')}
                    <span>LKR {money(Math.abs(change))}</span>
                  </h2>
                </>
              )}
              {warning && <p>{t(warning)}</p>}
              <Button
                disabled={
                  !pending &&
                  (change < -0.001 ||
                    staleBill ||
                    blockedPayment ||
                    !methods.includes(method) ||
                    (method !== 'Cash' && !confirm))
                }
              >
                {t(pending ? 'Retry' : 'Complete sale')}
              </Button>
            </form>
          )}
          {['receipt', 'copy'].includes(mode) && sale && (
            <Receipt logo={data.logo} branch={branch} run={run} sale={sale} copy={mode === 'copy'} />
          )}
          {mode === 'refund' && (
            <Form
              fields={[
                [
                  'confirm',
                  approveRefund(selected)
                    ? 'Confirm full reversal and quarantine'
                    : 'Confirm full refund request',
                  'checkbox',
                ],
              ]}
              save={() => save(approveRefund(selected) ? 'reverse' : 'refund', { id: selected })}
            />
          )}
          {mode === 'service' && (
            <Form
              fields={[
                ['barcode', 'Service code'],
                ['name', 'Service'],
                ['price', 'Price', 'number'],
              ]}
              save={(x) => save('service', x)}
            />
          )}
          {mode === 'receive' && (
            <>
              {medicine && (
                <div className="medicine-note">
                  <strong>
                    {medicine.brand || medicine.generic} · {medicine.reg}
                  </strong>
                  <p>
                    {medicine.generic} · {medicine.form}
                  </p>
                  <p>
                    {medicine.manufacturer} · {medicine.country} · {medicine.pack}
                  </p>
                  <p>
                    {t('Schedule')} {medicine.schedule} ·{' '}
                    <a className="link" target="_blank" rel="noreferrer" href={recallUrl}>
                      {t('Check recalls')}
                    </a>
                  </p>
                </div>
              )}
              <Form
                fields={[
                  ...batchFields
                    .filter(([key]) => !medicine || !['name', 'generic', 'form', 'rx'].includes(key))
                    .map((field): Field =>
                      medicine && field[0] === 'strength'
                        ? ['strength', 'Strength', 'text', catalogueDefaults(medicine).strength]
                        : field,
                    ),
                  ['ceiling_checked', 'Verify the price ceiling', 'checkbox', false, true],
                  ...(medicine && ['I', 'IIA'].includes(medicine.schedule.replaceAll(' ', ''))
                    ? [['rx', 'Prescription only', 'checkbox', true, true] as Field]
                    : []),
                  [
                    'purchase',
                    'Purchase order',
                    data.orders
                      .filter((p) => !p.received && (!data.inventory_version || p.approved_by))
                      .map((p) => [p.id, p.description]),
                    '',
                    true,
                  ],
                ]}
                save={async (x) => {
                  const item = medicine
                    ? {
                        ...x,
                        nmra_id: selection!.id,
                        name: (medicine.brand || medicine.generic) + ' · ' + medicine.reg,
                        generic: medicine.generic,
                        form: medicine.form,
                        rx: x.rx ?? true,
                      }
                    : x
                  if (
                    medicine &&
                    data.items.some(
                      (i) =>
                        i.barcode === x.barcode &&
                        (i.name !== item.name ||
                          i.generic !== item.generic ||
                          i.form !== item.form ||
                          i.strength !== x.strength),
                    )
                  )
                    throw Error('Catalogue conflict')
                  const ok = await save('receive', { items: [item] })
                  if (ok) {
                    browse(false)
                    search('')
                  }
                  return ok
                }}
              >
                {medicine && (
                  <>
                    {!['I', 'IIA'].includes(medicine.schedule.replaceAll(' ', '')) && (
                      <p>{t('Prescription check required')}</p>
                    )}
                    <label className="check col-span-full">
                      <input type="checkbox" required />
                      {t('I checked the pack, strength, schedule, price and recalls.')}
                    </label>
                  </>
                )}
              </Form>
            </>
          )}
          {mode === 'csv' && <Import receive={(items) => save('receive', { items })} />}
          {mode === 'batch' && chosen && (
            <>
              <p>
                {name(chosen.item)} · {chosen.lot} · {chosen.qty}
              </p>
              {!data.inventory_version && (
                <Form
                  fields={[
                    ['qty', 'Adjustment (+ or −)', 'number'],
                    ['reason', 'Reason'],
                  ]}
                  save={(x) => save('adjust', { ...x, id: selected })}
                  submit="Adjust stock"
                />
              )}
              <Form
                fields={[
                  [
                    'dest',
                    'Destination',
                    session.branches
                      .filter((v) => v.org === branch.org && v.id !== branch.id && v.role === 'Pharmacist')
                      .map((v) => [v.id, v.name]),
                  ],
                  ['qty', 'Units', 'number'],
                  ['reason', 'Reason'],
                ]}
                save={(x) => save('transfer', { ...x, id: selected })}
                submit="Transfer"
              />
              <Form
                fields={[['confirm', 'Confirm recall', 'checkbox']]}
                save={() => save('recall', { id: selected })}
                submit="Recall batch"
              />
            </>
          )}
        </Modal>
      )}
    </>
  )
}
