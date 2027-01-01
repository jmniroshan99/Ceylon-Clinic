import { useState, useRef, useEffect } from 'react'
import Papa from 'papaparse'
import {
  Banknote,
  Barcode,
  Minus,
  Plus,
  Printer,
  ShoppingCart,
  Trash2,
  Package,
  ArrowRight,
} from 'lucide-react'
import { useData, money, date, time, day } from './api'
import { Button, Modal, Form, Find, Heading, Empty, Load, Tag, printBlock, type Field } from './ui'
import { t } from './i18n'
import { Inventory, Monitor } from './Inventory'
import { matchesItem } from './stockMath'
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
function Receipt({ sale, copy, branch, run }: { sale: Sale; copy: boolean } & Pick<Props, 'branch' | 'run'>) {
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
        <h2>{branch.name}</h2>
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
                {l.qty} × {money(l.price)}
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
        <p>{branch.header === 'Thank you for visiting' ? t(branch.header) : branch.header}</p>
      </article>
      <Button
        onClick={async () => {
          if (await run('print', { id: sale.id })) printBlock('receipt')
        }}
      >
        <Printer size={17} />
        {t('Print receipt')}
      </Button>
    </>
  )
}
export default function Trade(props: Props) {
  if (props.role === 'Super Admin') return <Monitor run={props.run} />
  return <BranchTrade key={props.branch.id} {...props} />
}
function BranchTrade(props: Props) {
  const query = useData<Stock>('stock', props.branch.id)
  return <Load query={query}>{(data) => <Workspace {...props} data={data} />}</Load>
}
function Workspace({ data, branch, run, role, page, session, go }: Props & { data: Stock }) {
  const [target, route] = useState(''),
    [selling, unit] = useState<Record<string, number>>({})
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
    [confirm, record] = useState(false),
    [warning, warn] = useState(''),
    [pending, lock] = useState<Input>()
  const key = useRef(crypto.randomUUID()),
    focus = useRef<HTMLInputElement>(null),
    shift = data.shifts[0]
  const pharmacy = role === 'Pharmacist',
    admin = role === 'Admin'
  const approveRefund = (id: string) => admin && data.sales.find((v) => v.id === id)?.actor !== session.uid
  const name = (id: string) => data.items.find((i) => i.id === id)?.name
  const matches = (i: Item) => matchesItem(i, q) && i.active !== false
  const items = data.items.filter(matches)
  const subtotal = lines.reduce((s, l) => s + Math.round(l.price * 100) * l.qty, 0),
    off = discount ? Math.round((subtotal * branch.discount) / 100) : 0,
    fee = Math.round(((subtotal - off) * branch.tax) / 100),
    due = (subtotal - off + fee) / 100
  const amount = method === 'Cash' ? 0 : Number(other),
    change = Number(cash) + amount - due
  const expected = shift
    ? shift.float +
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
  const review = () => {
    if (lines.length && shift) {
      pay(String(due))
      split('')
      choose('Cash')
      record(false)
      show('pay')
    }
  }
  useEffect(() => {
    if (page !== 'pos') return
    function hot(e: KeyboardEvent) {
      if (mode) return
      if (e.key === 'F2') {
        e.preventDefault()
        focus.current?.focus()
      }
      if (e.key === 'F8') {
        e.preventDefault()
        review()
      }
    }
    window.addEventListener('keydown', hot)
    return () => window.removeEventListener('keydown', hot)
  })
  function add(i: Item, qty = selling[i.id] || (i.sealed ? i.strip * i.box : 1), approval?: string) {
    if (pending) return
    const line = lines.find((l) => l.item === i.id && l.approval === approval)
    if (line && approval) return
    if (!i.service && lines.filter((l) => l.item === i.id).reduce((n, l) => n + l.qty, 0) + qty > i.stock) {
      warn('Insufficient eligible stock')
      return
    }
    warn('')
    cart(
      line
        ? lines.map((l) => (l === line ? { ...l, qty: l.qty + qty } : l)).filter((l) => l.qty > 0)
        : [...lines, { item: i.id, name: i.name, price: i.price, qty, approval }],
    )
    search('')
    focus.current?.focus()
  }
  async function checkout() {
    const payload = pending || {
      id: key.current,
      lines,
      cash: Number(cash),
      other: amount,
      method,
      confirmed: confirm,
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
      cart([])
      reduce(false)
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
      {page === 'pos' && (
        <div className="pos">
          <section className="panel stack">
            <label className="search">
              <Barcode size={20} />
              <input
                autoFocus
                ref={focus}
                value={q}
                placeholder={t('Scan barcode or search products')}
                onChange={(e) => search(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const exact = items.filter(
                      (a) => !a.rx && (a.barcode === q || a.item_no === q.trim().toUpperCase()),
                    )
                    const i =
                      exact.length === 1
                        ? exact[0]
                        : !exact.length &&
                            items.length === 1 &&
                            !items[0].rx &&
                            /^\d+$/.test(q) &&
                            Number(items[0].item_no?.split('-')[1]) === Number(q)
                          ? items[0]
                          : null
                    if (i) add(i)
                    else warn('Check barcode or prescription approval')
                  }
                }}
              />
              <kbd>F2</kbd>
            </label>
            {data.approvals.map((a) => (
              <Button
                key={a.id}
                variant="outline"
                onClick={() =>
                  add(
                    data.items.find((i) => i.id === a.item)!,
                    a.qty,
                    a.id,
                  )
                }
              >
                {t('Approved')} · #{a.token} · {name(a.item)} × {a.qty}
              </Button>
            ))}
            <div className="products">
              {items
                .filter((i) => !i.rx)
                .map((i) => (
                  <div className="sale-option" key={i.id}>
                    <button
                      className="product"
                      disabled={(!i.service && !i.stock) || !!pending}
                      key={i.id}
                      onClick={() => add(i)}
                    >
                      <span className="row">
                        <Package size={19} />
                        <small>{i.service ? t('Service') : i.stock + ' ' + t('in stock')}</small>
                      </span>
                      <strong>{i.name}</strong>
                      <small>
                        {i.strength} {i.form} ·{' '}
                        {i.item_no && i.item_no !== i.barcode ? i.item_no + ' · ' : ''}
                        {i.barcode}
                      </small>
                      <b>LKR {money(i.price * (selling[i.id] || (i.sealed ? i.box * i.strip : 1)))}</b>
                    </button>
                    {i.box * i.strip > 1 && (
                      <select
                        disabled={i.sealed}
                        aria-label={i.item_no + ' ' + t('Selling unit')}
                        value={selling[i.id] || (i.sealed ? i.strip * i.box : 1)}
                        onChange={(e) => unit({ ...selling, [i.id]: +e.target.value })}
                      >
                        <option value="1">{t(i.unit)}</option>
                        {i.strip > 1 && i.box > 1 && (
                          <option value={i.strip}>
                            {t('Strip')} × {i.strip}
                          </option>
                        )}
                        <option value={i.box * i.strip}>
                          {t('Box')} × {i.strip * i.box}
                        </option>
                      </select>
                    )}
                  </div>
                ))}
            </div>
            {!items.some((i) => !i.rx) && <Empty text="No eligible products" />}
          </section>
          <section className="panel stack">
            <h2 className="flex gap-2 items-center">
              <ShoppingCart size={20} />
              {t('Current sale')}
            </h2>
            {!lines.length && <Empty text="Scan or select a product" />}
            {lines.map((l, i) => (
              <div className="cartLine" key={i}>
                <strong>{l.name}</strong>
                <div className="row">
                  <div className="counter">
                    {!l.approval && (
                      <button
                        aria-label="Decrease"
                        disabled={!!pending}
                        onClick={() =>
                          add(
                            data.items.find((i) => i.id === l.item)!,
                            -(data.items.find((v) => v.id === l.item)?.sealed
                              ? data.items.find((v) => v.id === l.item)!.box *
                                data.items.find((v) => v.id === l.item)!.strip
                              : 1),
                          )
                        }
                      >
                        <Minus size={15} />
                      </button>
                    )}
                    {l.qty}
                    {!l.approval && (
                      <button
                        disabled={!!pending}
                        aria-label="Increase"
                        onClick={() =>
                          add(
                            data.items.find((i) => i.id === l.item)!,
                            data.items.find((v) => v.id === l.item)?.sealed ? undefined : 1,
                          )
                        }
                      >
                        <Plus size={15} />
                      </button>
                    )}
                  </div>
                  {money(l.qty * l.price)}
                  <button
                    disabled={!!pending}
                    aria-label="Remove"
                    onClick={() => cart(lines.filter((a) => a !== l))}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            ))}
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
            {warning && <p role="alert">{t(warning)}</p>}
            {pending ? (
              <>
                <Button onClick={checkout}>{t('Retry')}</Button>
                <Button variant="outline" onClick={() => go('sales')}>
                  {t('Check receipts')}
                </Button>
              </>
            ) : (
              <Button disabled={!lines.length || !shift} onClick={review}>
                <Banknote size={19} />
                {t('Checkout')} · F8
              </Button>
            )}
          </section>
        </div>
      )}
      {page === 'sales' && (
        <section className="panel stack">
          <Find value={q} set={search} placeholder="Receipt number" />
          {!data.sales.length && <Empty />}
          {data.sales
            .filter((s) => String(s.num).includes(q))
            .map((s) => (
              <div className="row list" key={s.id}>
                <button
                  className="link"
                  onClick={() => {
                    receipt(s)
                    show('copy')
                  }}
                >
                  #{s.num} · {date(s.at)} {time(s.at)}
                </button>
                <strong>LKR {money(s.total)}</strong>
                {s.reversed ? (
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
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                checkout()
              }}
            >
              <h2>LKR {money(due)}</h2>
              <label>
                {t('Payment method')}
                <select
                  disabled={!!pending}
                  value={method}
                  onChange={(e) => {
                    choose(e.target.value)
                    split(String(due))
                    pay(e.target.value === 'Cash' ? String(due) : '0')
                    record(false)
                  }}
                >
                  {['Cash', 'Card', 'Bank', 'LankaQR'].map((m) => (
                    <option key={m} value={m}>
                      {t(m)}
                    </option>
                  ))}
                </select>
              </label>
              {method !== 'Cash' && (
                <>
                  <label>
                    {t('Recorded amount')}
                    <input
                      type="number"
                      required
                      min="0.01"
                      max={due}
                      step=".01"
                      disabled={!!pending}
                      value={other}
                      onChange={(e) => split(e.target.value)}
                    />
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      required
                      checked={confirm}
                      disabled={!!pending}
                      onChange={(e) => record(e.target.checked)}
                    />
                    {t('Payment confirmed separately')}
                  </label>
                </>
              )}
              <label>
                {t('Cash tendered')}
                <input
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
              <h2 className="row">
                {t('Change')}
                <span>LKR {money(change)}</span>
              </h2>
              {warning && <p>{t(warning)}</p>}
              <Button disabled={change < -0.001}>{t(pending ? 'Retry' : 'Complete sale')}</Button>
            </form>
          )}
          {['receipt', 'copy'].includes(mode) && sale && (
            <Receipt branch={branch} run={run} sale={sale} copy={mode === 'copy'} />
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
                  ...batchFields.filter(
                    ([key]) => !medicine || !['name', 'generic', 'form', 'rx'].includes(key),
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
