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
    approve = kind === 'Review refund'
  const pending = approve
    ? sale.history.find((j) => j.kind === 'Partial refund' && j.accepted === null)
    : undefined
  const [key] = useState(() => crypto.randomUUID())
  const [qty, setQty] = useState(
    () => pending?.quantities ?? sale.lines.map((l) => (partial || pending ? 0 : l.qty)),
  )
  const [reason, setReason] = useState(''),
    [notes, setNotes] = useState('')
  const [review, setReview] = useState(approve),
    [busy, setBusy] = useState(false)
  const used = previousUnits(sale)
  const amount = pending?.amount ?? (partial ? partialAmount(sale, qty) : sale.total)
  const detail = approve
    ? (pending?.reason ?? sale.refund_reason)
    : [t(reason), notes.trim()].filter(Boolean).join(' · ')
  const valid =
    !!reason &&
    (reason !== 'Other' || !!notes.trim()) &&
    (!partial || (amount > 0 && cents(amount) + cents(sale.refunded) < cents(sale.total)))
  async function submit(accept: boolean) {
    if (busy || (!approve && !valid) || (approve && !pending && (!sale.requested || sale.reversed))) return
    setBusy(true)
    let result
    if (pending) result = await run('decide_cash', { id: pending.id, accept })
    else if (approve)
      result = await run(accept ? 'reverse' : 'decide_cash', {
        id: sale.id,
        kind: 'Full refund',
        accept,
        requested_at: sale.requested_at ?? null,
      })
    else if (partial)
      result = await run('cash_entry', {
        id: key,
        kind,
        amount,
        sale: sale.id,
        reason: detail,
        quantities: qty,
      })
    else result = await run('refund', { id: sale.id, reason: detail })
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
            <p>
              {t(
                approve
                  ? pending
                    ? 'Partial refund'
                    : 'Confirm full reversal and quarantine'
                  : 'Requires separate admin approval',
              )}
            </p>
            <div className="row">
              {!approve && (
                <Button variant="outline" disabled={busy} onClick={() => setReview(false)}>
                  {t('Back')}
                </Button>
              )}
              {approve && (pending || sale.refund_rejections) && (
                <Button disabled={busy} variant="outline" onClick={() => submit(false)}>
                  {t('Reject')}
                </Button>
              )}
              <Button variant="danger" disabled={busy} onClick={() => submit(true)}>
                {t(approve ? 'Approve refund' : 'Send to centre admin')}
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
