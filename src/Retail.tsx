import { useState, type FormEvent } from 'react'
import { Boxes, ShieldCheck, PackagePlus, ClipboardCheck } from 'lucide-react'
import { date, day, money, useData, useDebounced } from './api'
import { t } from './i18n'
import { Button, Load, Modal, Tag, Empty } from './ui'
import type { Stock, Item, Run, Input } from './types'
import { Grid } from './StockGrid'
import { categories, type Row } from './stockMath'
import manifest from '../catalogue/sources.json'
import './retail.css'

type Variant = {
  variant: string
  unit: string
  gtin?: string
  tracking: string
  undated: boolean
  details: Record<string, string>
}
type Ref = {
  variants?: Variant[]
  code: string
  label: string
  category: string
  family: string
  unit: string
  source: string
  attrs: Record<string, string>
  page?: number
  review: string
  classification?: string
  review_until?: string
  enabled: boolean
  adopted: boolean
  conflict: boolean
  requested: boolean
}
type Directory = { rows: Ref[]; requests?: string[]; team?: { name: string; uid: string }[] }
type Context = {
  sites?: { id: string; name: string }[]
  run: Run
  branch?: string
  role?: string
  data?: Stock
}
const sources: Record<string, string> = {
  Template: 'Generic template',
  MD: 'NMRA · Medical devices',
  BPA: 'NMRA · Borderline A',
  BPB: 'NMRA · Borderline B',
  COS: 'NMRA · Cosmetics',
}
const groups: Record<string, string> = { ...categories, SRV: 'Services' }
const options = (v: string[]) =>
  v.map((k) => (
    <option key={k} value={k}>
      {t(k)}
    </option>
  ))
function Summary({ row: r }: { row: Ref }) {
  const a = r.attrs
  return (
    <div className="rc-summary">
      <small>
        {r.code} · {t(groups[r.category])} {r.family !== groups[r.category] && ' / ' + t(r.family)}
      </small>
      <strong>{r.label}</strong>
      {a.schedule && (
        <small>
          {a.schedule} · {a.issued} · {a.term}
        </small>
      )}
      {a.brand && a.brand !== r.label && <small>{a.brand}</small>}
      {a.manufacturer && <span>{[a.manufacturer, a.country, a.form].filter(Boolean).join(' · ')}</span>}
      {a.compatible && (
        <b>
          {t('Compatible with')} · {a.compatible}
        </b>
      )}
      <small>
        {r.page ? (
          <a
            className="link"
            href={manifest.find((v) => v.id === r.source)?.page}
            rel="noopener noreferrer"
            target="_blank"
          >
            {t(sources[r.source])} ↗
          </a>
        ) : (
          t(sources[r.source])
        )}
        {r.page ? ' · p. ' + r.page + ' / ' + a.row : ''} {a.validTo && ' · ' + date(a.validTo)}
      </small>
    </div>
  )
}
function classes(r: Ref) {
  if (r.category === 'SRV') return ['Service']
  if (r.source === 'MD' || r.category === 'DEV') return ['Device']
  if (r.source === 'COS' || r.category === 'COS') return ['Cosmetic']
  if (r.source.startsWith('BP')) return ['Borderline']
  if (r.family === 'Convenience') return ['Food']
  if (['SUP', 'VIT'].includes(r.category)) return ['Borderline', 'Food']
  return ['General', 'Device', 'Cosmetic', 'Internal']
}
function Review({ row, submit }: { row: Ref; submit: (x: Input) => void }) {
  const [decision, set] = useState('Released'),
    [kind, change] = useState(row.classification || '')
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        submit({ ...fields(e), action: 'review', decision, classification: kind })
      }}
    >
      <p className="rc-info">
        {t('Verify the exact pack, classification, registration and recalls before release.')}
      </p>
      <div className="rc-fields">
        <label>
          {t('Decision')}
          <select value={decision} onChange={(e) => set(e.target.value)}>
            {options(['Released', 'Held', 'Archived'])}
          </select>
        </label>
        {decision === 'Released' && (
          <>
            <label>
              {t('Classification')}
              <select required value={kind} onChange={(e) => change(e.target.value)}>
                <option value="">{t('Select')}</option>
                {options(classes(row))}
              </select>
            </label>
            <label>
              {t('Review valid until')}
              <input
                name="expiry"
                type="date"
                min={day()}
                max={row.attrs.validTo}
                required={!['General', 'Internal'].includes(kind)}
              />
            </label>
          </>
        )}
      </div>
      <Evidence />
      <Button disabled={decision === 'Released' && !!(row.conflict || row.attrs.conflict)}>
        <ShieldCheck size={18} />
        {t('Save review')}
      </Button>
    </form>
  )
}
const fields = (e: FormEvent<HTMLFormElement>) => Object.fromEntries(new FormData(e.currentTarget))
function Evidence() {
  return (
    <label className="rc-field">
      {t('Evidence reference')}
      <input required minLength={4} maxLength={200} name="evidence" />
    </label>
  )
}
function Confirm() {
  return (
    <label className="rc-check">
      <input type="checkbox" required />
      {t('I verified the details and applicable approvals.')}
    </label>
  )
}
function Service({
  submit,
  role,
  team,
  row,
}: {
  submit: (x: Input) => void
  role?: string
  team: Directory['team']
  row: Ref
}) {
  const admin = role === 'Admin'
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        const form = fields(e)
        submit({ ...form, active: !!form.active, action: admin ? 'service' : 'perform' })
      }}
    >
      {admin && (
        <>
          <label className="rc-field">
            {t('Pharmacist')}
            <select name="practitioner" required>
              <option value="">{t('Select')}</option>
              {team?.map((v) => (
                <option value={v.uid} key={v.uid}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          <Evidence />
          <label className="rc-field">
            {t('Fee')} · LKR
            <input name="price" type="number" required min={0} step="0.01" />
          </label>
          <label className="rc-check">
            <input type="checkbox" name="active" defaultChecked={row.enabled} />
            {t('Active')}
          </label>
        </>
      )}
      <Confirm />
      <Button>{t(admin ? 'Save' : 'Record service')}</Button>
    </form>
  )
}
type Picked = Context & { row: Ref; submit: (x: Input) => void }
function Intake({ row, data, role, submit }: Picked) {
  const existing = data!.items.filter((i) => i.retail_key === row.code)
  const [id, pick] = useState(existing.length === 1 ? existing[0].id : '')
  const item = existing.find((i) => i.id === id)
  const choices =
    row.variants?.filter(
      (v) => !existing.some((i) => i.variant?.toLowerCase() === v.variant.toLowerCase()),
    ) || []
  const shared = choices.find((v) => v.variant === id)
  return (
    <>
      <label className="rc-field">
        {t('Variant')}
        <select value={id} onChange={(e) => pick(e.target.value)}>
          <option value="">{t(role === 'Admin' ? 'New variant' : 'Select')}</option>
          {role === 'Admin' &&
            choices.map((v) => (
              <option value={v.variant} key={v.variant}>
                {t('Shared variant')} · {v.variant}
              </option>
            ))}
          {existing.map((i) => (
            <option key={i.id} value={i.id}>
              {i.item_no} · {i.variant}
            </option>
          ))}
        </select>
      </label>
      {(item || role === 'Admin') && (
        <Receive key={id} row={row} shared={shared} item={item} submit={submit} data={data} role={role} />
      )}
    </>
  )
}
function Receive({
  row: r,
  item: i,
  shared,
  data,
  submit,
  role,
}: Omit<Picked, 'run'> & { item?: Item; shared?: Variant }) {
  const [track, setTrack] = useState(i?.tracking || shared?.tracking || 'Lot'),
    [undated, setDate] = useState(i?.undated || shared?.undated || false)
  const [unit, setUnit] = useState(i?.unit || shared?.unit || r.unit),
    [count, setCount] = useState(''),
    [factor, setFactor] = useState('1')
  const last =
    i &&
    data!.batches
      .filter((b) => b.item === i.id)
      .sort((a, b) => (b.received_at || '').localeCompare(a.received_at || ''))[0]
  const [cost, setCost] = useState(last ? String(last.cost) : '')
  const serial = /serial/i.test(track),
    lot = track.includes('Lot')
  const qty = serial ? 1 : Number(count) * Number(factor)
  const [edit, revise] = useState(role === 'Admin' && i?.active === false)
  const durable =
    ['Device', 'General'].includes(r.classification || '') &&
    (r.category === 'EQP' ||
      /thermometer|monitor|meter|weighing scale|nebulis|nebuliz|crutch|wheelchair|wheel chair|walking stick|walking frame|commode chair|shower chair|pump|oximeter|scissors|tweezers|organiser|tablet cutter/i.test(
        r.label,
      )) &&
    !/diaper|nappies|strip|glove|sterile|lancet|syringe|condom|solution|wipe|dressing|test kit|catheter|lubricant|cream|gel|mask|bandage|swab/i.test(
      r.label,
    )
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        const f = fields(e)
        submit({
          ...f,
          action: edit ? 'revise' : 'receive',
          tracking: track,
          item: i?.id,
          variant: i?.variant || f.variant,
          price: edit ? f.price : (i?.price ?? f.price),
          unit,
          undated,
          internal: !!f.internal,
          active: edit ? !!f.active : undefined,
          count: serial ? 1 : count,
          factor: serial ? 1 : factor,
          cost,
        })
      }}
    >
      {i && role === 'Admin' && (
        <button type="button" className="link" onClick={() => revise(!edit)}>
          {t(edit ? 'Add stock' : 'Edit product')}
        </button>
      )}
      <div className="rc-fields">
        {!i && (
          <>
            <label>
              {t('Variant name')}
              <input
                name="variant"
                defaultValue={shared?.variant}
                readOnly={!!shared}
                required
                maxLength={100}
                placeholder={t('Model, size or pack')}
              />
            </label>
            <label>
              {t('Sale unit')}
              <input
                required
                maxLength={32}
                readOnly={!!shared}
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
              />
            </label>
            <label>
              {t('Tracking')}
              <select disabled={!!shared} value={track} onChange={(e) => setTrack(e.target.value)}>
                {options(['Lot', 'Quantity', 'Serial', 'Lot + serial'])}
              </select>
            </label>
            <label>
              {t('Manufacturer barcode')}
              <input
                name="barcode"
                inputMode="numeric"
                defaultValue={shared?.gtin || r.attrs.gtin}
                readOnly={!!shared}
                pattern="[0-9]{8}|[0-9]{12,14}"
              />
            </label>
          </>
        )}
      </div>
      {!i && (
        <details>
          <summary>{t('Optional details')}</summary>
          <div className="rc-fields">
            {Object.entries({
              brand: 'Brand',
              manufacturer: 'Manufacturer',
              size: 'Size',
              colour: 'Colour',
              pack: 'Pack contents',
              model: 'Model',
              material: 'Material',
              dimensions: 'Dimensions',
              storage: 'Storage',
              compatible: 'Compatible with',
              terms: 'Warranty terms',
            }).map(([k, v]) => (
              <label key={k}>
                {t(v)}
                <input
                  name={k}
                  maxLength={100}
                  defaultValue={shared?.details[k] || r.attrs[k]}
                  readOnly={!!shared || !!r.attrs[k]}
                />
              </label>
            ))}
            <label>
              {t('Warranty months')}
              <input type="number" name="warranty" min={0} max={600} />
            </label>
            {['sterile', 'singleUse'].map((k) => (
              <label key={k}>
                {t(k === 'sterile' ? 'Sterile' : 'Single use')}
                <select name={k} defaultValue={shared?.details[k] || ''}>
                  <option value="">—</option>
                  {options(['Yes', 'No'])}
                </select>
              </label>
            ))}
          </div>
          <label className="rc-check">
            <input type="checkbox" name="internal" />
            {t('Internal use only')}
          </label>
        </details>
      )}
      {!i && durable && (
        <label className="rc-check">
          <input
            type="checkbox"
            disabled={!!shared}
            checked={undated}
            onChange={(e) => setDate(e.target.checked)}
          />
          {t('Confirmed non-expiring equipment')}
        </label>
      )}
      {!edit && (
        <>
          <div className="rc-fields">
            {lot && (
              <label>
                {t('Manufacturer lot')}
                <input name="lot" required maxLength={80} />
              </label>
            )}
            {serial && (
              <label>
                {t('Serial number')}
                <input name="serial" required maxLength={80} />
              </label>
            )}
            {!undated && (
              <label>
                {t('Expiry')}
                <input name="expiry" type="date" min={day()} required />
              </label>
            )}
            {!serial && (
              <>
                <label>
                  {t('Packs received')}
                  <input
                    type="number"
                    required
                    min={1}
                    value={count}
                    onChange={(e) => setCount(e.target.value)}
                  />
                </label>
                <label>
                  {t('Sale units per pack')}
                  <input
                    type="number"
                    required
                    min={1}
                    value={factor}
                    onChange={(e) => setFactor(e.target.value)}
                  />
                </label>
              </>
            )}
            <label>
              {t('Unit cost')} · LKR / {t(unit)}
              <input
                type="number"
                min={0}
                step=".01"
                required
                value={cost}
                onChange={(e) => setCost(e.target.value)}
              />
              {last?.received_at && (
                <small>
                  {t('Last cost')} · {date(last.received_at)}
                </small>
              )}
            </label>
          </div>
        </>
      )}
      <label className="rc-field">
        {t('Unit price')} · LKR / {t(unit)}
        <input
          type="number"
          min=".01"
          step=".01"
          required
          name="price"
          defaultValue={i?.price}
          readOnly={!!i && !edit}
        />
      </label>
      {(!i || edit) && (
        <details open={edit}>
          <summary>{t('Branch settings')}</summary>
          {edit && (
            <label className="rc-check">
              <input name="active" type="checkbox" defaultChecked={i?.active} />
              {t('Active')}
            </label>
          )}
          <div className="rc-fields">
            <label>
              {t('Supplier')}
              <select name="supplier" defaultValue={i?.supplier || ''}>
                <option value="">—</option>
                {data!.suppliers.map((s) => (
                  <option value={s.id} key={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('Tax (%)')}
              <input name="tax" type="number" min="0" max="100" step=".01" defaultValue={i?.local_tax} />
            </label>
            <label>
              {t('Price ceiling')}
              <input name="ceiling" type="number" min="0.01" step=".01" defaultValue={i?.ceiling} />
            </label>
            <label>
              {t('Reorder')}
              <input type="number" min={0} name="reorder" defaultValue={i?.reorder ?? 5} />
            </label>
            <label>
              {t('Rack')}
              <input name="rack" defaultValue={i?.rack} />
            </label>
            <label>
              {t('Shelf')}
              <input name="shelf" defaultValue={i?.shelf} />
            </label>
          </div>
        </details>
      )}
      {!edit && (
        <p className="rc-info" aria-live="polite">
          {t('Stock')} · {i?.stock || 0} + {qty} → {(i?.stock || 0) + qty} {t(unit)}
          <br />
          {t('Total cost')} · LKR {money(qty * Number(cost))}
        </p>
      )}
      <Confirm />
      <Button>
        <PackagePlus size={18} />
        {t(edit ? 'Save' : 'Confirm stock')}
      </Button>
    </form>
  )
}

function Dialog({
  row,
  team,
  close,
  ...ctx
}: Context & { row: Ref; team: Directory['team']; close: () => void }) {
  const [request, renew] = useState(() => crypto.randomUUID()),
    [busy, wait] = useState(false),
    [error, warn] = useState('')
  const [saved, done] = useState<{ reference: string; number: string; stock: number }>()
  const submit = async (x: Input) => {
    if (busy) return
    wait(true)
    warn('')
    try {
      const ok = await ctx.run<NonNullable<typeof saved>>(
        'retail',
        { ...x, code: row.code, checked: true, request },
        ctx.branch || null,
        warn,
      )
      if (ok) {
        if (x.action === 'receive') done(ok)
        else close()
      }
    } finally {
      wait(false)
    }
  }
  const detail = useData<Directory>(
    'retail',
    ctx.branch || null,
    { action: 'list', query: row.code },
    !!ctx.branch && row.category !== 'SRV',
  )
  const service = row.category === 'SRV'
  return (
    <Modal
      title={!ctx.branch ? 'Review' : service ? 'Services' : 'Add stock'}
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="stack rc">
        <Summary row={row} />
        {saved ? (
          <>
            <p className="rc-info">
              {saved.number} · {saved.reference} · {t('Stock')} {saved.stock}
            </p>
            <Button
              onClick={() => {
                renew(crypto.randomUUID())
                done(undefined)
              }}
            >
              {t('Same product, new batch')}
            </Button>
            <Button variant="outline" onClick={close}>
              {t('Add another product')}
            </Button>
          </>
        ) : (
          <fieldset className="stack" disabled={busy}>
            {!ctx.branch ? (
              <Review row={row} submit={submit} />
            ) : service ? (
              <Service row={row} team={team} role={ctx.role} submit={submit} />
            ) : (
              <Load query={detail}>
                {(v) =>
                  v.rows[0]?.code === row.code ? (
                    <Intake row={v.rows[0]} {...ctx} submit={submit} />
                  ) : (
                    <Empty />
                  )
                }
              </Load>
            )}
            {error && <p role="alert">{t(error)}</p>}
          </fieldset>
        )}
      </div>
    </Modal>
  )
}
function Pager({ page, go, more }: { page: number; go: (p: number) => void; more: boolean }) {
  return (
    <div className="row">
      <Button variant="outline" disabled={!page} onClick={() => go(page - 1)}>
        {t('Previous')}
      </Button>
      <b>{page + 1}</b>
      <Button variant="outline" disabled={!more} onClick={() => go(page + 1)}>
        {t('Next')}
      </Button>
    </div>
  )
}
function Report({ sites, branch, run, query, category }: Context & { query: string; category: string }) {
  const [from, start] = useState(day(new Date(Date.now() - 29 * 86400000))),
    [to, end] = useState(day())
  const [site, centre] = useState('')
  const [page, go] = useState(0),
    [detail, show] = useState(false)
  const valid = !!from && !!to && to >= from && Date.parse(to) - Date.parse(from) <= 365 * 86400000
  const result = useData<{ rows: Row[]; totals: Row[]; count: number }>(
    'retail',
    branch || null,
    { action: 'report', site, category, query, from, to, start: page * 100 },
    valid,
  )
  return (
    <>
      <div className="rc-fields">
        {sites && (
          <label>
            {t('Centre')}
            <select
              value={site}
              onChange={(e) => {
                centre(e.target.value)
                go(0)
              }}
            >
              <option value="">{t('All centres')}</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          {t('From')}
          <input
            type="date"
            value={from}
            onChange={(e) => {
              start(e.target.value)
              go(0)
            }}
          />
        </label>
        <label>
          {t('To')}
          <input
            type="date"
            value={to}
            onChange={(e) => {
              end(e.target.value)
              go(0)
            }}
          />
        </label>
      </div>
      <p>
        {t(
          'Current stock and period activity. Partial refunds are estimated by item. Exports cover this page.',
        )}
      </p>
      <label className="rc-check">
        <input
          type="checkbox"
          checked={detail}
          onChange={(e) => {
            show(e.target.checked)
            go(0)
          }}
        />
        {t('By item')}
      </label>
      {valid ? (
        <Load query={result}>
          {(v) => (
            <>
              <Grid
                key={String(detail) + page}
                title={t('Category report') + ' ' + from + ' - ' + to}
                scope={branch || 'owner'}
                run={run}
                rows={(detail ? v.rows : v.totals).map((r) => ({
                  Centre: r.centre,
                  Category: t(groups[String(r.category)] || String(r.category)),
                  ...(detail
                    ? {
                        'Item No.': r.item_no,
                        Product: r.name,
                        Supplier: r.supplier,
                        Stock: r.units,
                        Reorder: r.reorder,
                        Status:
                          r.category === 'SRV'
                            ? 'Service'
                            : !r.units
                              ? 'Out of stock'
                              : Number(r.units) <= Number(r.reorder)
                                ? 'Low stock'
                                : 'Available',
                        Received: r.received,
                        Movement: r.movement,
                        Sold: r.n,
                      }
                    : {}),
                  ...(!detail ? { 'Low stock': r.low } : {}),
                  Value: r.value,
                  Expired: r.expired,
                  'Expiring soon': r.due,
                  Purchases: r.purchases,
                  Sales: r.sales,
                  Refunds: r.refunds,
                  Profit: r.profit,
                }))}
              />
              {detail && <Pager page={page} go={go} more={(page + 1) * 100 < v.count} />}
            </>
          )}
        </Load>
      ) : (
        <p>{t('Check dates')}</p>
      )}
    </>
  )
}
export function Retail({ mode, initial = '', ...ctx }: Context & { mode: string; initial?: string }) {
  const service = mode === 'Services',
    report = mode === 'Category report'
  const [q, search] = useState(initial),
    [category, filter] = useState(service ? 'SRV' : ''),
    [review, queue] = useState(''),
    [source, origin] = useState(''),
    [page, go] = useState(0)
  const [chosen, pick] = useState<Ref>()
  const term = useDebounced(q.trim(), 240)
  const directory = useData<Directory>(
    'retail',
    ctx.branch || null,
    { action: 'list', query: term, category, source, review, start: page * 20, physical: !service },
    !report,
  )
  const change = (fn: (v: string) => void) => (e: { target: { value: string } }) => {
    go(0)
    fn(e.target.value)
  }
  return (
    <section className="stack rc">
      <div className="row">
        <h2 className="flex items-center gap-2">
          <Boxes size={22} />
          {t(mode)}
        </h2>
        {!report && <small>{t('Reference only. Verify before use.')}</small>}
      </div>
      <div className="rc-fields">
        <label>
          {t('Search')}
          <input
            type="search"
            placeholder={t('Name, model or reference')}
            value={q}
            onChange={change(search)}
          />
        </label>
        {!service && (
          <label>
            {t('Category')}
            <select value={category} onChange={change(filter)}>
              <option value="">{t('All items')}</option>
              {Object.entries(groups)
                .filter(([k]) => report || !['MED', 'SRV'].includes(k))
                .map(([k, v]) => (
                  <option key={k} value={k}>
                    {t(v)}
                  </option>
                ))}
            </select>
          </label>
        )}
        {!report && (
          <>
            <label>
              {t('Status')}
              <select value={review} onChange={change(queue)}>
                <option value="">{t('All statuses')}</option>
                {options(['Pending', 'Released', 'Held', 'Archived', 'Conflict'])}
              </select>
            </label>
            {!service && (
              <label>
                {t('Source')}
                <select value={source} onChange={change(origin)}>
                  <option value="">{t('All entries')}</option>
                  {Object.entries(sources).map(([k, v]) => (
                    <option key={k} value={k}>
                      {t(v)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
      </div>
      {report ? (
        <Report key={term + category} {...ctx} category={category} query={term} />
      ) : (
        <Load query={directory}>
          {(v) => (
            <>
              {!service && !!v.requests?.length && (
                <div className="rc-info">
                  {t('Stock requests')}{' '}
                  {v.requests.map((code) => (
                    <button
                      key={code}
                      className="link"
                      onClick={() => {
                        origin('')
                        filter('')
                        queue('')
                        search(code)
                        go(0)
                      }}
                    >
                      {code}
                    </button>
                  ))}
                </div>
              )}
              {!v.rows.length && <Empty />}
              {v.rows.slice(0, 20).map((r) => {
                const eligible = r.review === 'Released' && (!r.review_until || r.review_until >= day())
                return (
                  <article className="rc-row" key={r.code}>
                    <Summary row={r} />
                    <div className="rc-actions">
                      <Tag
                        tone={
                          r.conflict || r.attrs.conflict || r.review === 'Held'
                            ? 'red'
                            : eligible
                              ? 'green'
                              : 'amber'
                        }
                      >
                        {t(
                          r.conflict || r.attrs.conflict
                            ? 'Conflict'
                            : eligible && service && ctx.branch
                              ? r.enabled
                                ? 'Active'
                                : 'Inactive'
                              : r.review === 'Released' && !eligible
                                ? 'Expired'
                                : r.review,
                        )}
                      </Tag>
                      {(!ctx.branch ||
                        (eligible && (ctx.role === 'Admin' || (service ? r.enabled : r.adopted)))) && (
                        <Button
                          disabled={term !== q.trim()}
                          variant={ctx.branch ? 'default' : 'outline'}
                          onClick={() => pick(r)}
                        >
                          <ClipboardCheck size={16} />
                          {t(
                            !ctx.branch
                              ? 'Review'
                              : service
                                ? ctx.role === 'Admin'
                                  ? 'Settings'
                                  : 'Record service'
                                : 'Add stock',
                          )}
                        </Button>
                      )}
                    </div>
                  </article>
                )
              })}
              <Pager page={page} go={go} more={v.rows.length > 20} />
              {chosen && <Dialog row={chosen} {...ctx} team={v.team} close={() => pick(undefined)} />}
            </>
          )}
        </Load>
      )}
    </section>
  )
}
