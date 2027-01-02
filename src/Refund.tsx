import { useState } from 'react'
import { Button, Modal } from './ui'
import { money } from './api'
import { t } from './i18n'
import { cents, partialAmount, previousUnits, type Transaction } from './transactionMath'
import type { Run } from './types'

export function Refund({
  sale,
  kind,
  run,
  close,
}: {
  sale: Transaction
  kind: string
  run: Run
  close: () => void
}) {
  const partial = kind === 'Partial refund',
    approve = kind === 'Approve refund'
  const [key] = useState(() => crypto.randomUUID())
  const [qty, setQty] = useState(sale.lines.map((l) => (partial ? 0 : l.qty)))
  const [reason, setReason] = useState(''),
    [notes, setNotes] = useState('')
  const [review, setReview] = useState(approve),
    [busy, setBusy] = useState(false)
  const used = previousUnits(sale)
  const amount = partial ? partialAmount(sale, qty) : sale.total
  const detail = approve ? sale.refund_reason : [t(reason), notes.trim()].filter(Boolean).join(' · ')
  const valid =
    !!reason &&
    (reason !== 'Other' || !!notes.trim()) &&
    (!partial || (amount > 0 && cents(amount) + cents(sale.refunded) < cents(sale.total)))
  async function submit() {
    if (busy || (!approve && !valid)) return
    setBusy(true)
    const result = partial
      ? await run('cash_entry', { id: key, kind, amount, sale: sale.id, reason: detail, quantities: qty })
      : await run(approve ? 'reverse' : 'refund', { id: sale.id, reason: detail })
    if (result) close()
    setBusy(false)
  }
  return (
    <Modal title={kind} close={close}>
      <div className="tx-refund stack">
        <b>
          #{sale.num} · {t('Total')} LKR {money(sale.total)}
        </b>
        {sale.lines.map((l, i) =>
          review && !qty[i] ? null : (
            <div key={i} className="row">
              <span>
                {l.name}
                <small>
                  {l.qty} × {money(l.price)} · {t('Discount')} {money(l.discountAmount || 0)}
                </small>
              </span>
              {review || !partial ? (
                <b>× {qty[i]}</b>
              ) : (
                <label>
                  {t('Quantity')} · {l.qty - used[i]} {t('Available')}
                  <input
                    type="number"
                    min={0}
                    max={l.qty - used[i]}
                    step={1}
                    value={qty[i]}
                    onChange={(e) => {
                      const n = Number(e.target.value)
                      if (Number.isInteger(n) && n >= 0 && n <= l.qty - used[i])
                        setQty(qty.map((v, k) => (i === k ? n : v)))
                    }}
                  />
                </label>
              )}
            </div>
          ),
        )}
        <strong>
          {t('Refund')} · LKR {money(amount)}
        </strong>
        {review ? (
          <>
            <p>{detail}</p>
            <p>{t(approve ? 'Confirm full reversal and quarantine' : 'Requires separate admin approval')}</p>
            <div className="row">
              {!approve && (
                <Button variant="outline" disabled={busy} onClick={() => setReview(false)}>
                  {t('Back')}
                </Button>
              )}
              <Button variant="danger" disabled={busy} onClick={submit}>
                {t(approve ? 'Approve refund' : 'Request refund')}
              </Button>
            </div>
          </>
        ) : (
          <>
            <label>
              {t('Reason')}
              <select
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value)
                  setNotes('')
                }}
              >
                <option value="">{t('Select')}</option>
                {['Billing error', 'Damaged item', 'Customer return', 'Other'].map((v) => (
                  <option value={v} key={v}>
                    {t(v)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('Notes')}
              <input
                value={notes}
                maxLength={Math.max(0, 117 - t(reason).length)}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>
            {partial && amount + sale.refunded >= sale.total && <small>{t('Check refund amount')}</small>}
            <Button disabled={!valid} onClick={() => setReview(true)}>
              {t('Review')}
            </Button>
          </>
        )}
      </div>
    </Modal>
  )
}
