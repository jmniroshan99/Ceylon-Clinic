import { useRef, useState } from 'react'
import { CheckCircle2, PackagePlus } from 'lucide-react'
import { date, day, money } from './api'
import { t } from './i18n'
import { Button, Find, Modal, Tag } from './ui'
import { useMedicineSearch, type Selection } from './Medicines'
import { matchesItem, units } from './stockMath'
import { catalogueDefaults, previousReceipt } from './stockDefaults'
import type { Item, Run, Stock } from './types'

type Target = { item: Item } | { entry: Selection }
type Result = { item: string; number: string; reference: string; stock: number }
type Props = {
  data: Stock
  run: Run
  branch: string
  browse: (query: string) => void
  initial?: Target
  close: () => void
}

export function AdminStock({ data, run, branch, browse, initial, close }: Props) {
  const [query, search] = useState('')
  const [target, pick] = useState<Target | undefined>(initial)
  const [saved, setSaved] = useState<Result>()
  const [busy, setBusy] = useState(false)
  const q = query.trim()
  const [offset, advance] = useState(0)
  const lookup = useMedicineSearch(q, '', !target && q.length >= 2, offset)
  const items = data.items.filter((i) => !i.service && !i.retail_key)
  const received =
    saved && items.find((i) => i.id === saved.item && i.active && !data.blocked.includes(i.item_no))
  const linked = new Set(items.map((i) => i.nmra_id))
  const hits = new Set(lookup.results.map(({ m }) => lookup.data?.snapshot + ':' + m.rows[0]))
  const existing = items.filter(
    (i) => i.active && (matchesItem(i, q) || (!!i.nmra_id && hits.has(i.nmra_id))),
  )
  const catalogue = lookup.results.filter(({ m }) => !linked.has(lookup.data?.snapshot + ':' + m.rows[0]))
  const [limit, expand] = useState(8)
  function reset() {
    pick(undefined)
    setSaved(undefined)
    search('')
    advance(0)
    expand(8)
  }
  function choose(i: Item) {
    return (
      <button
        type="button"
        key={i.id}
        className="stock-choice"
        onClick={() => pick({ item: i })}
        disabled={data.blocked.includes(i.item_no)}
      >
        <span>
          <strong>{i.name}</strong>
          <small>
            {i.item_no} · {i.strength} · LKR {money(i.price)}
          </small>
        </span>
        <Tag>{data.blocked.includes(i.item_no) ? t('Catalogue hold') : i.stock + ' ' + t(i.unit)}</Tag>
      </button>
    )
  }
  const variants = target && 'entry' in target ? items.filter((i) => i.nmra_id === target.entry.id) : []
  return (
    <Modal
      title="Add stock"
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="quick-stock stack">
        <small>
          {t('Branch')} · {branch}
        </small>
        {saved ? (
          <div role="status" className="stack">
            <h2 className="flex items-center gap-2">
              <CheckCircle2 />
              {t('Stock added')}
            </h2>
            <strong>
              {saved.number} · {saved.reference}
            </strong>
            <p>
              {t('Available units')} · {saved.stock}
            </p>
            {received && (
              <Button
                onClick={() => {
                  pick({ item: received })
                  setSaved(undefined)
                }}
              >
                {t('Same product, new batch')}
              </Button>
            )}
            <Button variant="outline" onClick={reset}>
              {t('Add another product')}
            </Button>
            <Button variant="outline" onClick={close}>
              {t('Done')}
            </Button>
          </div>
        ) : !target ? (
          <>
            <Button variant="outline" onClick={() => browse(query)}>
              {t('Other products')} →
            </Button>
            <Find
              value={query}
              set={(v) => {
                search(v)
                advance(0)
                expand(8)
              }}
              placeholder="Name, generic, item number or barcode"
            />
            <div>
              <b>
                {t('Branch stock')} ({existing.length})
              </b>
              {existing.slice(0, limit).map(choose)}
              {existing.length > limit && (
                <Button variant="ghost" onClick={() => expand(limit + 8)}>
                  {t('Show more')}
                </Button>
              )}
              {!existing.length && q.length < 2 && (
                <p>{t('Search the medicine catalogue or add a product first.')}</p>
              )}
            </div>
            {q.length >= 2 && (
              <div>
                <b>
                  {t('Medicine catalogue')} ({catalogue.length})
                </b>
                {lookup.isError ? (
                  <Button onClick={() => lookup.refetch()}>{t('Retry')}</Button>
                ) : !lookup.data ? (
                  <small>{t('Loading')}</small>
                ) : !catalogue.length && !existing.length ? (
                  <p>{t('No matching medicines')}</p>
                ) : null}
                {catalogue.slice(0, limit).map(({ m }) => {
                  const held = data.blocked.includes(m.number)
                  return (
                    <button
                      type="button"
                      key={m.number}
                      className="stock-choice"
                      disabled={!!m.flags.length || held}
                      onClick={() =>
                        pick({ entry: { id: lookup.data!.snapshot + ':' + m.rows[0], medicine: m } })
                      }
                    >
                      <span>
                        <strong>{m.brand || m.generic}</strong>
                        <small>
                          {m.number} · {m.reg} · {m.generic}
                        </small>
                        <small>
                          {m.manufacturer} · {m.form}
                        </small>
                      </span>
                      {held || m.flags.length ? (
                        <Tag tone="amber">{t(held ? 'Catalogue hold' : 'Review only')}</Tag>
                      ) : (
                        <PackagePlus size={18} />
                      )}
                    </button>
                  )
                })}
                {lookup.hasMore && catalogue.length <= limit && (
                  <Button variant="ghost" onClick={() => advance(offset + 25)}>
                    {t('Next')}
                  </Button>
                )}
                {offset > 0 && (
                  <Button variant="ghost" onClick={() => advance(offset - 25)}>
                    {t('Previous')}
                  </Button>
                )}
                {catalogue.length > limit && (
                  <Button variant="ghost" onClick={() => expand(limit + 8)}>
                    {t('Show more')}
                  </Button>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            {variants.length ? (
              <div>
                <b>{t('Select the pack variant')}</b>
                {variants.filter((i) => i.active).map(choose)}
                {!variants.some((i) => i.active) && <p>{t('Inactive')}</p>}
              </div>
            ) : (
              <BatchForm target={target} data={data} run={run} saved={setSaved} busy={busy} lock={setBusy} />
            )}
            <Button disabled={busy} variant="ghost" onClick={() => pick(undefined)}>
              {t('Change product')}
            </Button>
          </>
        )}
      </div>
    </Modal>
  )
}

function BatchForm({
  target,
  data,
  run,
  saved,
  busy,
  lock,
}: {
  target: Target
  data: Stock
  run: Run
  saved: (v: Result) => void
  busy: boolean
  lock: (v: boolean) => void
}) {
  const item = 'item' in target ? target.item : undefined
  const entry = 'entry' in target ? target.entry : undefined
  const med = entry?.medicine
  const defaults = catalogueDefaults(med)
  const [previous] = useState(() => item && previousReceipt(data, item.id))
  const [quantity, setQuantity] = useState('')
  const [unit, pickUnit] = useState(item?.unit || defaults.unit)
  const [factor, setFactor] = useState(item?.sealed ? item.strip * item.box : 1)
  const [cost, setCost] = useState(previous?.cost.toFixed(2) ?? '')
  const [error, warn] = useState('')
  const request = useRef(crypto.randomUUID())
  const count = Number(quantity) * factor
  const pack = item ? item.strip * item.box : 1
  return (
    <form
      className="stack"
      autoComplete="off"
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy) return
        const form = Object.fromEntries(new FormData(e.currentTarget))
        if (!Number.isSafeInteger(count) || count <= 0 || count > 2147483647) {
          warn('Invalid quantity')
          return
        }
        lock(true)
        warn('')
        try {
          const result = await run<Result>(
            'receive',
            {
              ...form,
              item: item?.id,
              nmra_id: entry?.id,
              price: item?.price ?? form.price,
              qty: count,
              unit,
              cost,
              quick: true,
              checked: form.checked === 'on',
              inventory_request: request.current,
            },
            undefined,
            (msg) => {
              warn(msg)
              request.current = crypto.randomUUID()
            },
          )
          if (result) saved(result)
        } finally {
          lock(false)
        }
      }}
    >
      <div className="medicine-note">
        <strong>{item?.name || med?.brand || med?.generic}</strong>
        <small>
          {item?.item_no || med?.number} ·{' '}
          {item ? [item.strength, item.form].filter(Boolean).join(' · ') : med?.reg}
        </small>
        {med && (
          <p>
            {med.generic} · {med.manufacturer} · {med.pack}
          </p>
        )}
        {item && (
          <p>
            {t('Available')} {item.stock} {t(item.unit)} · LKR {money(item.price)} / {t(item.unit)}
          </p>
        )}
        {(item?.rx || (med && !['I', 'IIA'].includes(med.schedule.replaceAll(' ', '')))) && (
          <Tag tone="amber">{t('Pharmacist approval required for sale')}</Tag>
        )}
        {(defaults.unit || defaults.strength) && (
          <small>{t('Check the suggested values against the label.')}</small>
        )}
        {previous && (
          <small>
            {t('Last unit cost')} · LKR {money(previous.cost)} · {previous.reference} · {date(previous.at)}
          </small>
        )}
      </div>
      <fieldset className="quick-fields" disabled={busy}>
        {med && (
          <>
            <label>
              {t('Strength')}
              <input name="strength" defaultValue={defaults.strength} required maxLength={160} />
            </label>
            <label>
              {t('Unit')}
              <select required value={unit} onChange={(e) => pickUnit(e.target.value)}>
                <option value="">{t('Select')}</option>
                {units.map((u) => (
                  <option key={u} value={u}>
                    {t(u)}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <label>
          {t('Batch')}
          <input name="lot" maxLength={80} required autoComplete="off" />
        </label>
        <label>
          {t('Expiry')}
          <input name="expiry" type="date" min={day()} required />
        </label>
        <label>
          {t('Quantity')} {factor === 1 && unit ? ' · ' + t(unit) : ''}
          <input
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            required
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </label>
        {item && pack > 1 && (
          <label>
            {t('Selling unit')}
            <select disabled={item.sealed} value={factor} onChange={(e) => setFactor(Number(e.target.value))}>
              <option value={1}>{t(unit)}</option>
              {item.strip > 1 && item.box > 1 && (
                <option value={item.strip}>
                  {t('Strip')} × {item.strip}
                </option>
              )}
              <option value={pack}>
                {t('Box')} × {pack}
              </option>
            </select>
          </label>
        )}
        <label>
          {t('Unit cost')} · LKR {unit && '/ ' + t(unit)}
          <input
            type="number"
            inputMode="decimal"
            min={0}
            step=".01"
            required
            value={cost}
            onChange={(e) => setCost(e.target.value)}
          />
        </label>
        {med && (
          <>
            <label>
              {t('Unit price')} · LKR
              <input name="price" type="number" min=".01" step=".01" required />
            </label>
            <label>
              {t('Price ceiling')} · LKR ({t('Optional')})
              <input name="ceiling" type="number" min=".01" step=".01" />
            </label>
            <label>
              {t('Barcode')} ({t('Optional')})<input name="barcode" placeholder={med.number} maxLength={80} />
            </label>
          </>
        )}
      </fieldset>
      {count > 0 && (
        <div className="row">
          <b>
            {t('Stock')} · {item?.stock || 0} + {count} → {(item?.stock || 0) + count} {t(unit)}
          </b>
          {cost !== '' && <b>LKR {money(Number(cost) * count)}</b>}
        </div>
      )}
      <label className="check">
        <input type="checkbox" name="checked" disabled={busy} required />
        {t('I verified the strength, unit, batch, expiry, quantity, cost and price limits.')}
      </label>
      {error && <p role="alert">{t(error)}</p>}
      <Button disabled={busy}>
        <PackagePlus size={17} />
        {t('Confirm stock')}
      </Button>
    </form>
  )
}
