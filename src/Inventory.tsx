import { Retail } from './Retail'
import { AdminStock } from './AdminStock'
import { useState, useEffect, useRef } from 'react'
import { Boxes, Plus, PackageCheck, ClipboardList, AlertTriangle, ArrowRightLeft } from 'lucide-react'
import { t } from './i18n'
import { day, date, money, useData } from './api'
import type { Stock, Item, Props, StockDocument, Batch, Run } from './types'
import { Button, Modal, Form, Tag, Heading, Load } from './ui'
import { Medicines, type Selection } from './Medicines'
import { ProductForm, Label } from './Product'
import { Goods } from './Goods'
import { Grid } from './StockGrid'
import {
  inventoryRows,
  reportNames,
  stockState,
  batchState,
  daysLeft,
  categories,
  cents,
  type Row,
} from './stockMath'
import './inventory.css'

function Metrics({
  data,
  warning,
  navigate,
}: {
  data: Stock
  warning: number
  navigate: (s: string) => void
}) {
  const products = data.items.filter((i) => !i.service)
  const active = products.filter((i) => i.active)
  const warnings = new Map(active.map((i) => [i.id, Number(i.details?.warning || warning)]))
  const eligible = data.batches.filter(
    (a) => a.state === 'Available' && daysLeft(a) >= 0 && warnings.has(a.item),
  )
  const cost = eligible.reduce((n, a) => n + a.qty * cents(a.cost), 0)
  const retail = active.reduce((n, i) => n + i.stock * cents(i.price), 0)
  const metrics = [
    ['Total products', products.length, 'All items'],
    ['Active items', active.length, 'All items'],
    ['Available units', active.reduce((n, i) => n + i.stock, 0), 'Batch management'],
    ['Low stock', active.filter((i) => i.stock && i.stock <= i.reorder).length, 'Low stock'],
    ['Out of stock', active.filter((i) => !i.stock).length, 'Out of stock'],
    [
      'Expiring soon',
      eligible.filter((a) => a.qty && daysLeft(a) <= warnings.get(a.item)!).length,
      'Expiring soon',
    ],
    ['Expired', data.batches.filter((a) => a.qty && daysLeft(a) < 0).length, 'Expired stock'],
    ...['Quarantine', 'Recalled'].map((s) => [
      s,
      data.batches.filter((a) => a.qty && a.state === s).length,
      s,
    ]),
    ['Inventory cost', money(cost / 100), 'Reports'],
    ['Retail value', money(retail / 100), 'Reports'],
    ['Potential profit', money((retail - cost) / 100), 'Reports'],
  ] as const
  return (
    <div className="inventory-metrics">
      {metrics.map(([name, value, tab], i) => (
        <button key={name} onClick={() => navigate(String(tab))}>
          <small>{t(String(name))}</small>
          <strong>
            {i >= 9 && <small>LKR </small>}
            {value}
          </strong>
        </button>
      ))}
    </div>
  )
}
const navigation = [
  'Overview',
  'All items',
  'Medicine catalogue',
  'Batch management',
  'Other products',
  'Services',
  'Category report',
  'Stock in',
  'Stock out',
  'Stock adjustments',
  'Stock transfers',
  'Low stock',
  'Expiring soon',
  'Expired stock',
  'Returns',
  'Stock history',
  'Stock count',
  'Reports',
  'Out of stock',
  'Quarantine',
  'Recalled',
]
const kinds: Record<string, string> = {
  'Stock out': 'Issue',
  'Stock adjustments': 'Adjustment',
  'Stock count': 'Count',
  Returns: 'Return',
}
function Move({ a, i, run, close, kind }: { a: Batch; i: Item; run: Run; close: () => void; kind: string }) {
  const request = useRef(crypto.randomUUID())
  const [type, select] = useState(kind)
  return (
    <Modal title="Stock movement" close={close}>
      <p>
        {i.item_no} · {i.name} · {a.lot} · {a.qty} {t(i.unit)}
      </p>
      <select value={type} aria-label={t('Action')} onChange={(e) => select(e.target.value)}>
        {['Issue', 'Adjustment', 'Count', 'Return', 'Quarantine', 'Disposal'].map((k) => (
          <option key={k} value={k}>
            {t(k)}
          </option>
        ))}
      </select>
      <Form
        key={type}
        fields={[
          ...(type === 'Quarantine'
            ? []
            : [
                [
                  'qty',
                  type === 'Count' ? 'Physical count' : type === 'Adjustment' ? 'Signed change' : 'Units',
                  'number',
                ] as import('./ui').Field,
              ]),
          [
            'cause',
            'Reason',
            [
              'Physical count',
              'Damaged product',
              'Expired product',
              'Missing stock',
              'Supplier return',
              'Internal consumption',
              'Promotional samples',
              'Opening stock',
              'Data correction',
              'Other',
            ],
          ],
          ['note', 'Explanation', 'textarea'],
          ['confirmed', 'Confirm', 'checkbox'],
        ]}
        save={async (x) => {
          if (
            type !== 'Quarantine' &&
            (!Number.isInteger(+String(x.qty)) || (type !== 'Adjustment' && Number(x.qty) < 0))
          )
            throw Error('Invalid quantity')
          const ok = await run('document', {
            kind: type,
            state: 'Completed',
            inventory_request: request.current,
            payload: {
              batch: a.id,
              expected: a.qty,
              qty: Number(x.qty || 0),
              reason: x.cause + ' · ' + x.note,
            },
          })
          if (ok) close()
          return ok
        }}
        submit={['Adjustment', 'Count'].includes(type) ? 'Request approval' : 'Confirm'}
      />
    </Modal>
  )
}

export function Inventory({
  data,
  props,
  receive,
  manage,
  initial,
  onBrowse,
}: {
  data: Stock
  props: Props
  receive: (x?: Selection) => void
  manage: (id: string) => void
  initial: string
  onBrowse: () => void
}) {
  const { run, role, branch } = props,
    pharmacy = role === 'Pharmacist'
  const quick = role === 'Admin' && !!data.admin_stock
  function stockFor(i: Item) {
    if (i.retail_key) {
      go('Other products')
      choose(i.retail_key)
      return
    }
    pick(i)
    show('quick')
  }
  const [tab, open] = useState(initial || 'Overview'),
    [filter, choose] = useState(''),
    [cat, category] = useState(() => localStorage.getItem('stock-category:' + branch.id) || '')
  const [modal, show] = useState(''),
    [item, pick] = useState<Item>(),
    [batch, select] = useState<Batch>(),
    [doc, setDoc] = useState<StockDocument>(),
    [link, connect] = useState<Selection>()
  const [from, start] = useState(day(new Date(Date.now() - 29 * 86400000))),
    [to, end] = useState(day())
  const [report, view] = useState('Stock valuation')
  const close = () => {
    show('')
    pick(undefined)
    select(undefined)
    setDoc(undefined)
    connect(undefined)
  }
  const go = (v: string) => {
    close()
    open(v)
    choose('')
    onBrowse()
  }
  useEffect(() => {
    if (initial) {
      const [target, number] = initial.split(':')
      open(target)
      choose(number || '')
      onBrowse()
    }
  }, [initial])
  useEffect(() => {
    function hot(e: KeyboardEvent) {
      if (document.querySelector('.modal')) return
      if (e.key === 'F3') {
        e.preventDefault()
        show('product')
      }
      if (e.key === 'F4' && (pharmacy || quick)) {
        e.preventDefault()
        if (quick) show('quick')
        else receive()
      }
      if (e.key === 'F6') {
        e.preventDefault()
        go('Batch management')
      }
    }
    window.addEventListener('keydown', hot)
    return () => window.removeEventListener('keydown', hot)
  })
  const items = data.items.filter((i) => !i.service)
  const byId = new Map(items.map((i) => [i.id, i]))
  const find = (id: string) => byId.get(id)!
  const selected = items.filter((i) => !cat || i.category === cat)
  const batches = data.batches.filter(
    (a) =>
      (!cat || find(a.item).category === cat) &&
      (tab === 'Expiring soon'
        ? a.qty > 0 &&
          find(a.item).active &&
          a.state === 'Available' &&
          daysLeft(a) >= 0 &&
          daysLeft(a) <= Number(find(a.item).details?.warning || branch.warning)
        : tab === 'Expired stock'
          ? daysLeft(a) < 0 && a.qty > 0
          : ['Quarantine', 'Recalled'].includes(tab)
            ? a.state === tab
            : true),
  )
  const numbers = selected.filter((i) =>
    tab === 'Low stock'
      ? i.active && i.stock <= i.reorder
      : tab === 'Out of stock'
        ? i.active && !i.stock
        : true,
  )
  const showProducts = ['Overview', 'All items', 'Low stock', 'Out of stock', 'Stock in'].includes(tab)
  const products = numbers.map((i) => ({
    _id: i.id,
    _search: [i.aliases, i.variant, i.barcode, i.generic, i.strength, i.details?.brand, i.form].join(' '),
    'Item No.': i.item_no,
    Product: i.name,
    Stock: i.stock,
    Unit: i.unit,
    Price: i.price,
    Rack: [i.rack, i.shelf].join(' '),
    Reorder: i.reorder,
    Status: stockState(i),
  }))
  const rows =
    showProducts || ['Medicine catalogue', 'Stock history', 'Reports'].includes(tab)
      ? []
      : batches.map((a) => {
          const i = find(a.item)
          return {
            _id: a.id,
            _search: [i.aliases, i.variant, i.barcode, i.generic, i.form, i.strength].join(' '),
            'Item No.': i.item_no,
            Product: i.name,
            Batch: a.vendor_lot || (i.retail_key ? '—' : a.lot),
            Serial: a.serial,
            Reference: a.lot,
            Expiry: date(a.expiry),
            Stock: a.qty,
            Unit: i.unit,
            Cost: a.cost,
            Price: i.price,
            Status: batchState(a, i),
          }
        })
  const actions = (row: Row) => {
    const i = find(String(row._id))
    return (
      <div className="till-tools">
        {quick && i.active && !data.blocked.includes(i.item_no) && (
          <button className="link" onClick={() => stockFor(i)}>
            {t('Add stock')}
          </button>
        )}
        <button
          className="link"
          onClick={() => {
            pick(i)
            show('info')
          }}
        >
          {t('Details')}
        </button>
      </div>
    )
  }
  const handleBatch = (row: Row) => {
    const a = batches.find((v) => v.id === row._id)!
    return pharmacy ? (
      <div className="flex gap-3">
        <button
          className="link"
          onClick={() => {
            select(a)
            show('move')
          }}
        >
          {t(kinds[tab] || 'Stock movement')}
        </button>
        <button className="link" onClick={() => manage(a.id)}>
          {t('Manage')}
        </button>
      </div>
    ) : (
      <button
        className="link"
        onClick={() => {
          pick(find(a.item))
          show('info')
        }}
      >
        {t('Details')}
      </button>
    )
  }
  const docs = data.documents.filter((d) =>
    tab === 'Stock in'
      ? d.kind === 'GRN'
      : tab === 'Stock count'
        ? d.kind === 'Count'
        : tab === 'Returns'
          ? d.kind === 'Return'
          : d.kind !== 'GRN',
  )
  const documents = (
    <div className="stack">
      <div className="row">
        <h2>{t('Documents')}</h2>
        {pharmacy && tab === 'Stock in' && (
          <Button onClick={() => show('goods')}>
            <Plus size={15} />
            {t('Goods received note')}
          </Button>
        )}
      </div>
      {docs.length === 0 && <small>{t('No records yet')}</small>}
      {docs.map((d) => {
        const a = data.batches.find((a) => a.id === d.payload.batch)
        const canReview =
          d.state === 'Pending' &&
          (d.kind === 'GRN'
            ? pharmacy
            : d.actor !== props.session.uid && (!pharmacy || branch.inventory_access?.approvePharmacy))
        return (
          <div className="row list" key={d.id}>
            <div>
              <strong>
                {d.code} · {t(d.kind)}
              </strong>
              <small>
                {date(d.at)} · {data.staff[d.actor]} · {d.payload.invoice || d.payload.reason} {d.reversal}
              </small>
              {a && (
                <p>
                  {find(a.item).name} · {a.lot} · {d.payload.expected} →{' '}
                  {d.kind === 'Count'
                    ? d.payload.qty
                    : (d.payload.expected || 0) +
                      (['Return', 'Issue', 'Disposal'].includes(d.kind) ? -1 : 1) *
                        Number(d.payload.qty || 0)}
                </p>
              )}
              {d.payload.total != null && (
                <p>
                  LKR {money(d.payload.total)} · {t('Outstanding')} {money(d.payload.outstanding || 0)}
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-3 items-center">
              <Tag tone={d.state === 'Completed' ? 'green' : 'amber'}>{t(d.state)}</Tag>
              {d.kind === 'GRN' && (
                <button
                  className="link"
                  onClick={() => {
                    setDoc(d)
                    show('goods')
                  }}
                >
                  {t('Details')}
                </button>
              )}
              {canReview &&
                ['approve_document', 'reject_document'].map((op) => (
                  <button
                    key={op}
                    className="link"
                    onClick={() => {
                      if (confirm(t('Confirm') + ' ' + d.code + '?')) void run(op, { id: d.id })
                    }}
                  >
                    {t(op === 'approve_document' ? 'Approve' : 'Reject')}
                  </button>
                ))}
              {pharmacy && d.kind === 'GRN' && d.state === 'Completed' && (
                <button
                  className="link"
                  onClick={() => {
                    setDoc(d)
                    show('reverse')
                  }}
                >
                  {t('Reverse')}
                </button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )

  const gridProps = { run, scope: branch.id, title: tab, initial: filter }
  const reportTab = ['Stock history', 'Reports'].includes(tab)
  const needsMetrics =
    !!data.aggregated &&
    tab === 'Reports' &&
    [
      'Sales and profit',
      'Fast moving',
      'Slow moving',
      'Non-moving',
      'Stock valuation',
      'Low stock',
      'Current stock',
    ].includes(report)
  const needsLedger =
    !!data.aggregated &&
    (tab === 'Stock history' ||
      (tab === 'Reports' &&
        [
          'Stock history',
          'Item ledger',
          'Transfers',
          'User activity',
          'Stock count',
          'Stock adjustments',
          'Returns',
          'Price history',
        ].includes(report)))
  const ledger = useData<Pick<Stock, 'movements' | 'changes'>>(
    'stock',
    branch.id,
    { view: 'ledger', from, to },
    needsLedger && !!from && !!to && from <= to,
  )
  const metrics = useData<NonNullable<Stock['metrics']>>(
    'stock',
    branch.id,
    { view: 'metrics', from, to },
    needsMetrics && !!from && !!to && from <= to,
  )
  return (
    <div className="inventory stack">
      <section className="panel stack">
        <div className="row">
          <div className="stock-tabs">
            {navigation
              .slice(0, 7)
              .filter((v) => !pharmacy || v !== 'Category report')
              .map((v) => (
                <button key={v} aria-pressed={v === tab} onClick={() => go(v)}>
                  {t(v)}
                </button>
              ))}
          </div>
          <div className="flex gap-2 flex-wrap">
            <select value={tab} aria-label={t('Inventory section')} onChange={(e) => go(e.target.value)}>
              {navigation
                .filter((v) => !pharmacy || v !== 'Category report')
                .map((v) => (
                  <option key={v} value={v}>
                    {t(v)}
                  </option>
                ))}
            </select>
            {quick && (
              <Button onClick={() => show('quick')}>
                <PackageCheck size={17} />
                {t('Add stock')}
              </Button>
            )}
            <Button variant={quick ? 'outline' : 'default'} onClick={() => show('product')}>
              <Plus size={16} />
              {t('Add product')}
            </Button>
          </div>
        </div>
        {!pharmacy && !quick && (
          <p className="medicine-note">
            {t('Run 10-admin-stock.sql to enable Add stock for Centre Admins.')}
          </p>
        )}
        {tab === 'Overview' && (
          <>
            <Metrics data={data} warning={branch.warning} navigate={go} />
            <div className="stock-quick">
              {[
                [PackageCheck, 'Stock in'],
                [Boxes, 'Stock out'],
                [ClipboardList, 'Stock count'],
                [ArrowRightLeft, 'Stock transfers'],
                [AlertTriangle, 'Stock adjustments'],
              ].map(([Icon, name]) => {
                const Glyph = Icon as typeof Boxes
                return (
                  <Button key={String(name)} variant="outline" onClick={() => go(String(name))}>
                    <Glyph size={15} />
                    {t(String(name))}
                  </Button>
                )
              })}
              <Button variant="outline" onClick={() => go('Reports')}>
                {t('Reports')}
              </Button>
            </div>
            <div className="row">
              <h2>
                {t('Branch stock')} · {products.length}
              </h2>
              <button className="link" onClick={() => go('Stock history')}>
                {t('Stock history')} →
              </button>
            </div>
          </>
        )}
        {['Other products', 'Services', 'Category report'].includes(tab) ? (
          <Retail
            key={tab + filter}
            run={run}
            branch={branch.id}
            role={role}
            data={data}
            mode={tab}
            initial={filter}
          />
        ) : tab === 'Medicine catalogue' ? (
          <Medicines
            quick={
              quick
                ? (entry) => {
                    const variants = items.filter((i) => i.nmra_id === entry.id)
                    if (variants.length === 1 && variants[0].active) stockFor(variants[0])
                    else {
                      connect(entry)
                      show('quick')
                    }
                  }
                : undefined
            }
            blocked={data.blocked}
            key={filter}
            initial={filter}
            items={items}
            inspect={(i) => {
              pick(i)
              show('info')
            }}
            add={(entry) => {
              connect(entry)
              show('product')
            }}
            receive={
              pharmacy
                ? (entry) => {
                    const current = items.filter((i) => i.nmra_id === entry.id)
                    if (current.length === 1) {
                      pick(current[0])
                      show('goods')
                    } else if (current.length > 1) {
                      go('All items')
                      choose(entry.medicine.reg)
                    } else receive(entry)
                  }
                : undefined
            }
          />
        ) : reportTab ? (
          <>
            <div className="row">
              {tab === 'Reports' ? (
                <select aria-label={t('Report')} value={report} onChange={(e) => view(e.target.value)}>
                  {reportNames.map((s) => (
                    <option value={s} key={s}>
                      {t(s)}
                    </option>
                  ))}
                </select>
              ) : (
                <h2>{t(tab)}</h2>
              )}
              <div className="range">
                <input
                  type="date"
                  aria-label={t('From date')}
                  value={from}
                  max={to}
                  onChange={(e) => start(e.target.value)}
                />
                <input
                  type="date"
                  aria-label={t('To date')}
                  value={to}
                  min={from}
                  onChange={(e) => end(e.target.value)}
                />
              </div>
            </div>
            {!from || !to || from > to ? (
              <p>{t('Check date range')}</p>
            ) : needsLedger && !ledger.data ? (
              <Load query={ledger}>{() => null}</Load>
            ) : needsMetrics && !metrics.data ? (
              <Load query={metrics}>{() => null}</Load>
            ) : (
              <Grid
                key={tab + report + filter}
                {...gridProps}
                title={tab === 'Reports' ? report : tab}
                rows={inventoryRows(
                  {
                    ...data,
                    ...(needsLedger ? ledger.data : {}),
                    metrics: needsMetrics ? metrics.data : undefined,
                  },
                  tab === 'Reports' ? report : tab,
                  from,
                  to,
                  branch.warning,
                )}
              />
            )}
          </>
        ) : (
          <>
            {['Stock in', 'Stock adjustments', 'Stock count', 'Returns'].includes(tab) && documents}
            {tab === 'Returns' && (
              <p className="medicine-note">
                {t('Customer refunds are quarantined through Receipts. Use Return for supplier returns.')}
              </p>
            )}
            <div className="row">
              <select
                aria-label={t('Category')}
                value={cat}
                onChange={(e) => {
                  category(e.target.value)
                  localStorage.setItem('stock-category:' + branch.id, e.target.value)
                }}
              >
                <option value="">{t('All categories')}</option>
                {Object.entries(categories).map(([k, v]) => (
                  <option key={k} value={k}>
                    {t(v)}
                  </option>
                ))}
              </select>
            </div>
            {showProducts ? (
              <Grid key={tab + filter} {...gridProps} rows={products} action={actions} />
            ) : (
              <Grid key={tab + filter} {...gridProps} rows={rows} action={handleBatch} />
            )}
          </>
        )}
      </section>
      {modal === 'quick' && quick && (
        <AdminStock
          browse={(v) => {
            go('Other products')
            choose(v)
          }}
          branch={branch.name}
          data={data}
          run={run}
          initial={item ? { item } : link ? { entry: link } : undefined}
          close={close}
        />
      )}
      {modal === 'info' && item && (
        <Modal title="Product details" close={close}>
          <h2>
            {item.item_no} · {item.name}
          </h2>
          {item.retail_key ? (
            <p>
              {[
                item.retail_key,
                item.tracking && t(item.tracking),
                item.compatibility,
                item.warranty_months ? t('Warranty months') + ' ' + item.warranty_months : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          ) : (
            <p>
              {item.generic} · {item.strength} {item.form}
            </p>
          )}
          <p>
            {item.barcode} · {item.stock} {t(item.unit)} · {item.rack} {item.shelf}
          </p>
          <p>
            {!item.retail_key && (
              <>
                1 {t('Box')} = {item.box} × {item.strip}
              </>
            )}{' '}
            {t(item.unit)} · LKR {money(item.price)}
          </p>
          {data.batches
            .filter((a) => a.item === item.id)
            .map((a) => (
              <div key={a.id} className="row">
                <b>
                  {[
                    a.serial && t('Serial') + ' ' + a.serial,
                    a.vendor_lot && t('Lot') + ' ' + a.vendor_lot,
                    !a.serial && !a.vendor_lot && a.lot,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </b>{' '}
                {date(a.expiry)} · {a.qty} {t(item.unit)}
                <Tag>{t(batchState(a, item))}</Tag>
                <small>
                  {t('Markup')} {a.cost ? ((item.price / a.cost - 1) * 100).toFixed(1) + '%' : '—'} ·{' '}
                  {t('Margin')} {((1 - a.cost / item.price) * 100).toFixed(1)}%
                </small>
              </div>
            ))}
          <div className="stock-quick">
            {!item.retail_key && <Button onClick={() => show('product')}>{t('Edit product')}</Button>}
            {quick && item.active && !data.blocked.includes(item.item_no) && (
              <Button onClick={() => stockFor(item)}>{t('Add stock')}</Button>
            )}
            {pharmacy && item.active && (
              <Button onClick={() => (item.retail_key ? stockFor(item) : show('goods'))}>
                {t('Receive')}
              </Button>
            )}
            <Button variant="outline" onClick={() => show('label')}>
              {t('Print barcode')}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                go('Stock history')
                choose(item.item_no)
              }}
            >
              {t('Stock history')}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                go('Batch management')
                choose(item.item_no)
              }}
            >
              {t('Batch management')}
            </Button>
            <Button variant="outline" onClick={() => show('purchase')}>
              {t('Create purchase request')}
            </Button>
          </div>
        </Modal>
      )}
      {modal === 'purchase' && item && (
        <Modal title="Create purchase request" close={close}>
          <Form
            fields={[
              ['supplier', 'Supplier', data.suppliers.map((s) => [s.id, s.name]), item.supplier],
              ['qty', 'Units', 'number', item.replenish],
              ['description', 'Order details', 'text', item.item_no + ' · ' + item.name],
            ]}
            save={async (x) => {
              if (!Number.isInteger(Number(x.qty)) || Number(x.qty) <= 0) throw Error('Invalid quantity')
              const ok = await run('order', {
                supplier: x.supplier,
                description: x.description,
                lines: [{ item: item.id, qty: Number(x.qty) }],
              })
              if (ok) close()
              return ok
            }}
          />
        </Modal>
      )}
      {modal === 'product' && (
        <ProductForm
          item={item}
          link={link}
          run={run}
          stock={data}
          pharmacy={pharmacy}
          canPrice={branch.inventory_access?.pricePharmacy}
          close={() => go('All items')}
        />
      )}
      {modal === 'label' && item && <Label item={item} run={run} close={close} />}
      {modal === 'goods' && (
        <Goods
          run={run}
          data={data}
          product={item}
          doc={doc}
          canEdit={pharmacy && (!doc || doc.actor === props.session.uid)}
          close={() => go('Stock in')}
        />
      )}
      {modal === 'move' && batch && (
        <Move run={run} a={batch} i={find(batch.item)} kind={kinds[tab] || 'Issue'} close={close} />
      )}
      {modal === 'reverse' && doc && (
        <Modal title="Reverse" close={close}>
          <Form
            fields={[
              ['reason', 'Reason'],
              ['confirm', 'Confirm', 'checkbox'],
            ]}
            save={async (x) => {
              const ok = await run('reverse_grn', { id: doc.id, ...x })
              if (ok) close()
              return ok
            }}
          />
        </Modal>
      )}
    </div>
  )
}

export function Monitor({ run }: { run: Run }) {
  const [mode, setMode] = useState('Overview')
  const [from, start] = useState(day(new Date(Date.now() - 29 * 86400000))),
    [to, end] = useState(day())
  const [filters, set] = useState<Record<string, string>>({})
  const [add, show] = useState(false),
    [target, select] = useState(''),
    [link, connect] = useState<Selection>()
  const [editing, edit] = useState<Item>(),
    [view, display] = useState('All items')
  const query = useData<Row[]>('platform_stock', null, { from, to }, mode === 'Overview')
  const history = useData<Row[]>(
    'platform_stock',
    null,
    { from, to, view: view === 'Stock history' ? 'movements' : view },
    view === 'Stock history' || view === 'Purchase orders',
  )
  const centres = useData<{ centres: { id: string; name: string; active: boolean; mode: string }[] }>(
    'overview',
    null,
    { from, to },
  )
  const include = (v: Row) => Object.entries(filters).every(([k, value]) => !value || v[k] === value)
  const rows = (query.data || []).filter(include)
  const ranked = rows.filter((r) => Number(r.sold) > 0).sort((a, b) => Number(b.sold) - Number(a.sold))
  const visible =
    view === 'Fast moving'
      ? ranked.slice(0, 20)
      : view === 'Slow moving'
        ? ranked.reverse().slice(0, 20)
        : view === 'Non-moving'
          ? rows.filter((r) => !Number(r.sold))
          : view === 'Review activity'
            ? rows.filter((r) => Number(r.removals) >= 3)
            : rows
  const sum = (k: string) => rows.reduce((n, r) => n + cents(Number(r[k] || 0)), 0) / 100
  return (
    <div className="stack inventory">
      <Heading title="Inventory" sub="All centres">
        {mode === 'Overview' && (
          <div className="range">
            <input type="date" value={from} max={to} onChange={(e) => start(e.target.value)} />
            <input type="date" min={from} value={to} onChange={(e) => end(e.target.value)} />
          </div>
        )}
      </Heading>
      <div className="stock-tabs">
        {['Overview', 'Other products', 'Services', 'Category report'].map((v) => (
          <button key={v} aria-pressed={mode === v} onClick={() => setMode(v)}>
            {t(v)}
          </button>
        ))}
      </div>
      {mode !== 'Overview' ? (
        <section className="panel">
          <Retail sites={centres.data?.centres} key={mode} mode={mode} run={run} />
        </section>
      ) : (
        <>
          <section className="panel stack">
            <div className="inventory-tools">
              {['organisation', 'district', 'branch', 'category', 'supplier'].map((k) => (
                <select key={k} aria-label={t(k)} onChange={(e) => set({ ...filters, [k]: e.target.value })}>
                  <option value="">{t(k)}</option>
                  {[...new Set(query.data?.map((v) => v[k]).filter(Boolean))].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              ))}
            </div>
            <div className="inventory-metrics">
              {Object.entries({
                'Total products': new Set(rows.map((v) => v.number)).size,
                'Inventory cost': money(sum('value')),
                'Low stock': rows.filter((v) => Number(v.stock) > 0 && Number(v.stock) <= Number(v.reorder))
                  .length,
                'Out of stock': rows.filter((v) => !v.stock).length,
                'Expiring soon': money(sum('expiring')),
                Expired: money(sum('expired')),
                Transfers: sum('transfers'),
                'Review activity': rows.filter((v) => Number(v.removals) >= 3).length,
              }).map(([k, v]) => (
                <div key={k}>
                  <small>{t(k)}</small>
                  <strong>{v}</strong>
                </div>
              ))}
            </div>
            <select aria-label={t('Report')} value={view} onChange={(e) => display(e.target.value)}>
              {[
                'All items',
                'Fast moving',
                'Slow moving',
                'Non-moving',
                'Review activity',
                'Stock history',
                'Purchase orders',
              ].map((v) => (
                <option key={v} value={v}>
                  {t(v)}
                </option>
              ))}
            </select>
            {view === 'Stock history' || view === 'Purchase orders' ? (
              <Load query={history}>
                {(data) => (
                  <Grid key={view} run={run} title={view} scope="owner" rows={data.filter(include)} />
                )}
              </Load>
            ) : (
              <Load query={query}>
                {() => (
                  <Grid
                    key={view}
                    run={run}
                    title={view}
                    scope="owner"
                    rows={visible.map(({ branch_id, ...v }) => ({
                      ...v,
                      _branch: branch_id,
                      Review: Number(v.removals) >= 3 ? t('3+ removals') : '—',
                    }))}
                    action={(row) => (
                      <button
                        className="link"
                        onClick={async () => {
                          const branch = String(row._branch)
                          const i = await run<Item>('platform_stock', { id: row._item }, branch)
                          if (i?.retail_key) {
                            setMode(i.service ? 'Services' : 'Other products')
                            return
                          }
                          if (i) {
                            select(branch)
                            edit(i)
                            show(true)
                          }
                        }}
                      >
                        {t('Edit product')}
                      </button>
                    )}
                  />
                )}
              </Load>
            )}
          </section>
          <section className="panel stack">
            <div className="row">
              <h2>{t('Medicine catalogue')}</h2>
              <select aria-label={t('Branch')} value={target} onChange={(e) => select(e.target.value)}>
                <option value="">{t('Select a centre')}</option>
                {centres.data?.centres
                  .filter((c) => c.active && c.mode !== 'Clinic')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
              <Button disabled={!target} onClick={() => show(true)}>
                {t('Add product')}
              </Button>
            </div>
            <p className="medicine-note">
              {t(
                'Select a centre to add products. Its Centre Admin can record delivered stock in Inventory.',
              )}
            </p>
            <Medicines
              platform
              add={
                target
                  ? (entry) => {
                      connect(entry)
                      show(true)
                    }
                  : undefined
              }
            />
          </section>
          {add && (
            <ProductForm
              run={run}
              branch={target}
              item={editing}
              pharmacy={false}
              link={link}
              close={() => {
                show(false)
                connect(undefined)
                edit(undefined)
              }}
            />
          )}
        </>
      )}
    </div>
  )
}
