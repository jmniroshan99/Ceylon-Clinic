import { useState, useRef } from 'react'
import type { Stock, StockDocument, Run, GoodsLine, DocumentData, Item } from './types'
import { Button, Modal } from './ui'
import { t } from './i18n'
import { day, money } from './api'
import { totalUnits, cents } from './stockMath'
export function Goods({
  data,
  doc,
  product,
  run,
  close,
  canEdit,
}: {
  data: Stock
  doc?: StockDocument
  product?: Item
  run: Run
  close: () => void
  canEdit: boolean
}) {
  const choices = data.items.filter((i) => i.active && !i.service && !i.retail_key)
  const line = (i?: Item): GoodsLine => ({
    item: i?.id || '',
    lot: '',
    expiry: '',
    made: '',
    boxes: 0,
    strips: 0,
    pieces: 0,
    bonus: 0,
    amount: 0,
    discount: 0,
    checked: false,
    strip: i?.strip || 1,
    box: i?.box || 1,
    unit: i?.unit || '',
    price: i?.price || 0,
  })
  const [head, update] = useState<DocumentData>(
    doc?.payload ?? { paid: 0, invoice_date: day(), received_date: day(), method: 'Cash' },
  )
  const [lines, change] = useState<GoodsLine[]>(doc?.payload.lines ?? [line(product)])
  const [error, warn] = useState(''),
    [busy, lock] = useState(false)
  const request = useRef(crypto.randomUUID())
  const total = lines.reduce((n, l) => n + cents(l.amount) - cents(l.discount), 0) / 100
  const readOnly = !canEdit || (!!doc && doc.state !== 'Draft')
  function edit(index: number, patch: Partial<GoodsLine>) {
    change(lines.map((v, i) => (index === i ? { ...v, ...patch } : v)))
  }
  async function send(state: string) {
    if (busy || readOnly) return
    if (state === 'Completed' && !confirm(t('Confirm receipt and update stock?'))) return
    lock(true)
    const ok = await run('document', {
      id: doc?.id,
      kind: 'GRN',
      state,
      payload: { ...head, lines },
      inventory_request: request.current,
    })
    lock(false)
    if (ok) close()
  }
  return (
    <Modal title="Goods received note" close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void send((e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') || 'Pending')
        }}
      >
        <fieldset disabled={readOnly || busy} className="stack">
          <div className="form">
            <label>
              {t('Supplier')}
              <select
                required
                value={head.supplier || ''}
                onChange={(e) => update({ ...head, supplier: e.target.value, purchase: '' })}
              >
                <option value="">{t('Select')}</option>
                {data.suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('Purchase order')}
              <select
                value={head.purchase || ''}
                onChange={(e) => update({ ...head, purchase: e.target.value })}
              >
                <option value="">—</option>
                {data.orders
                  .filter(
                    (p) =>
                      p.supplier === head.supplier &&
                      ((p.approved_by && !p.received) || p.id === head.purchase),
                  )
                  .map((p) => (
                    <option value={p.id} key={p.id}>
                      {p.code} · {p.description}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              {t('Invoice')}
              <input
                required
                value={head.invoice || ''}
                onChange={(e) => update({ ...head, invoice: e.target.value })}
              />
            </label>
            <label>
              {t('Invoice date')}
              <input
                type="date"
                required
                max={head.received_date}
                value={head.invoice_date}
                onChange={(e) => update({ ...head, invoice_date: e.target.value })}
              />
            </label>
            <label>
              {t('Received date')}
              <input
                type="date"
                required
                max={day()}
                value={head.received_date}
                onChange={(e) => update({ ...head, received_date: e.target.value })}
              />
            </label>
          </div>
          {!data.suppliers.length && <p role="alert">{t('Add a supplier in Purchasing first.')}</p>}
          {lines.map((l, index) => {
            const i = choices.find((v) => v.id === l.item)
            const count = totalUnits(l)
            return (
              <div className="medicine-note stack" key={index}>
                <div className="row">
                  <strong>
                    #{index + 1} · {count} {t(l.unit)} · LKR {money(l.amount - l.discount)} · {t('Unit cost')}{' '}
                    {money(count ? (l.amount - l.discount) / count : 0)}
                  </strong>
                  {lines.length > 1 && (
                    <button
                      type="button"
                      className="link"
                      onClick={() => change(lines.filter((_, j) => index !== j))}
                    >
                      {t('Remove')}
                    </button>
                  )}
                </div>
                <select
                  required
                  aria-label={t('Product')}
                  value={l.item}
                  onChange={(e) => edit(index, line(choices.find((v) => v.id === e.target.value)))}
                >
                  <option value="">{t('Select')}</option>
                  {choices.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.item_no} · {item.name} · {item.strength}
                    </option>
                  ))}
                </select>
                {i && (
                  <small>
                    {i.generic} · {i.strength} · {t('Price')} {money(i.price)} · 1 {t('Box')} = {l.box} ×{' '}
                    {l.strip} {t(l.unit)}
                  </small>
                )}
                <div className="form">
                  <label>
                    {t('Batch')}
                    <input required value={l.lot} onChange={(e) => edit(index, { lot: e.target.value })} />
                  </label>
                  <label>
                    {t('Manufactured')}
                    <input
                      type="date"
                      max={day()}
                      value={l.made}
                      onChange={(e) => edit(index, { made: e.target.value })}
                    />
                  </label>
                  <label>
                    {t('Expiry')}
                    <input
                      type="date"
                      required
                      min={day()}
                      value={l.expiry}
                      onChange={(e) => edit(index, { expiry: e.target.value })}
                    />
                  </label>
                  {(['boxes', 'strips', 'pieces', 'bonus', 'amount', 'discount'] as const).map((k) => (
                    <label key={k}>
                      {t(
                        {
                          boxes: 'Boxes',
                          strips: 'Strips',
                          pieces: 'Loose units',
                          bonus: 'Bonus units',
                          amount: 'Line cost',
                          discount: 'Discount (LKR)',
                        }[k],
                      )}
                      <input
                        required
                        type="number"
                        min="0"
                        step={['amount', 'discount'].includes(k) ? '0.01' : '1'}
                        value={l[k]}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => edit(index, { [k]: Number(e.target.value) })}
                      />
                    </label>
                  ))}
                </div>
                <label className="check">
                  <input
                    type="checkbox"
                    required
                    checked={l.checked}
                    onChange={(e) => edit(index, { checked: e.target.checked })}
                  />
                  {t('I checked the pack, strength, schedule, price and recalls.')}
                </label>
              </div>
            )
          })}
          <button className="link" type="button" onClick={() => change([...lines, line()])}>
            + {t('Add line')}
          </button>
          <div className="form">
            <label>
              {t('Payment')}
              <select value={head.method} onChange={(e) => update({ ...head, method: e.target.value })}>
                {['Cash', 'Bank', 'Card', 'LankaQR', 'Credit'].map((m) => (
                  <option value={m} key={m}>
                    {t(m)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('Paid')}
              <input
                required
                type="number"
                step=".01"
                min="0"
                max={total}
                value={head.paid}
                onChange={(e) => update({ ...head, paid: +e.target.value })}
              />
            </label>
            {!readOnly && (
              <label>
                {t('Invoice')} · PDF/PNG/JPG ≤ 80 KB
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (!f) return
                    if (f.size > 80000 || !['application/pdf', 'image/jpeg', 'image/png'].includes(f.type)) {
                      warn('File too large')
                      return
                    }
                    const reader = new FileReader()
                    reader.onload = () => {
                      update((h) => ({ ...h, attachment: String(reader.result), attached: true }))
                      warn('')
                    }
                    reader.readAsDataURL(f)
                  }}
                />
              </label>
            )}
          </div>
        </fieldset>
        {doc?.payload.attached && (
          <button
            type="button"
            className="link"
            onClick={async () => {
              const out = await run<{ attachment: string }>('invoice_file', { id: doc.id })
              if (
                out?.attachment &&
                /^data:(application\/pdf|image\/(jpeg|png));base64,/.test(out.attachment)
              ) {
                const a = document.createElement('a')
                a.download = doc.code
                a.href = out.attachment
                a.click()
              }
            }}
          >
            {t('Download invoice')}
          </button>
        )}
        {error && <p role="alert">{t(error)}</p>}
        <div className="row">
          <strong>
            {t('Total')} · LKR {money(total)}
          </strong>
          <span>
            {t('Outstanding')} · {money(total - (head.paid || 0))}
          </span>
        </div>
        {!readOnly && (
          <div className="row">
            <Button disabled={busy || !!error} type="button" variant="outline" onClick={() => send('Draft')}>
              {t('Save draft')}
            </Button>
            <Button disabled={busy || !!error} variant="outline" value="Pending">
              {t('Pending approval')}
            </Button>
            <Button disabled={busy || !!error} value="Completed">
              {t('Complete receipt')}
            </Button>
          </div>
        )}
      </form>
    </Modal>
  )
}
