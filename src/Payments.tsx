import { useState, useRef } from 'react'
import { Button, Modal, Form, Tag, printBlock, type Field } from './ui'
import { money, date, time, day } from './api'
import { t } from './i18n'
import type { Sale, Stock, Run } from './types'
type Ledger = { data: Stock; uid: string; run: Run }
export const entryTotal = (data: Stock, id: string) =>
  data.journal
    ?.filter((j) => j.accepted && j.shift === id)
    .reduce((a, j) => a + (j.kind === 'Collection' ? j.amount : -j.amount), 0) || 0
export const paymentStatus = (s: Sale) =>
  s.reversed
    ? 'Refunded'
    : s.returned
      ? 'Partially refunded'
      : s.balance
        ? s.balance === s.total
          ? 'Pending'
          : 'Partially paid'
        : 'Paid'
export function CashAction({
  run,
  kind,
  sale,
  trigger,
  onClose,
}: {
  run: Run
  kind: string
  sale?: Sale
  trigger?: boolean
  onClose?: () => void
}) {
  const [open, show] = useState(!!trigger)
  const key = useRef(crypto.randomUUID())
  return (
    <>
      {!trigger && (
        <Button variant="outline" onClick={() => show(true)}>
          {t(kind)}
        </Button>
      )}
      {open && (
        <Modal
          title={kind}
          close={() => {
            show(false)
            onClose?.()
          }}
        >
          {sale && (
            <strong>
              #{sale.num} · LKR {money(sale.balance || sale.total)}
            </strong>
          )}
          <p>{t(kind === 'Collection' ? 'Cash received' : 'Requires separate admin approval')}</p>
          <Form
            fields={[
              ['amount', 'Amount', 'number'],
              ['reason', 'Reason'],
              ...(kind === 'Collection' ? [['confirmed', 'Confirm cash received', 'checkbox'] as Field] : []),
            ]}
            save={async (x) => {
              if (await run('cash_entry', { ...x, id: key.current, kind, sale: sale?.id })) {
                key.current = crypto.randomUUID()
                show(false)
                onClose?.()
              }
            }}
          />
        </Modal>
      )}
    </>
  )
}
export function SaleAction({ data, sale, run, uid }: Ledger & { sale: Sale }) {
  if (sale.requested) return null
  return (
    <>
      {!!sale.balance && (
        <b>
          {t('Outstanding')} · {money(sale.balance)}
        </b>
      )}
      {data.shifts.length > 0 &&
        sale.actor === uid &&
        ((sale.balance || 0) > 0 ? (
          <CashAction kind="Collection" run={run} sale={sale} />
        ) : (
          sale.total === sale.cash && <CashAction kind="Partial refund" sale={sale} run={run} />
        ))}
    </>
  )
}
function Totals({ sales }: { sales: Sale[] }) {
  const totals = new Map<string, number>()
  const sum = (k: string, v: number) => totals.set(k, (totals.get(k) || 0) + v)
  for (const s of sales) {
    if (s.reversed) {
      sum('Refunded', s.total)
      continue
    }
    sum('Net receipts', s.total - (s.returned || 0))
    sum('Cash', s.cash - (s.returned || 0))
    if (s.returned) sum('Partial refund', s.returned)
    if (s.other) sum(s.method, s.other)
    if (s.balance) sum('Outstanding', s.balance)
  }
  return (
    <>
      {[...totals].map(([k, v]) => (
        <div key={k} className="row">
          <span>{t(k)}</span>
          <strong>LKR {money(v)}</strong>
        </div>
      ))}
    </>
  )
}
export function TillSummary({ data, uid, run, cashier }: Ledger & { cashier: boolean }) {
  const today = cashier ? [] : data.sales.filter((s) => s.actor === uid && day(new Date(s.at)) === day())
  const requests = data.requests.filter((v) => v.actor === uid && !v.completed)
  return (
    <details className="till-summary">
      <summary>
        {cashier ? (
          t('Shift tools')
        ) : (
          <>
            {t('Today')} · {today.length} {t('Receipts')} · {requests.length} {t('Pending')}
          </>
        )}
      </summary>
      <div className="two">
        <div className="stack">
          <Totals sales={today} />
          {today.slice(0, 3).map((v) => (
            <small key={v.id}>
              #{v.num} · {time(v.at)} · {t(paymentStatus(v))} · {money(v.total)}
            </small>
          ))}
          {!!data.attempts?.length && (
            <details>
              <summary>{t('Recent attempts')}</summary>
              {data.attempts.map((v, i) => (
                <small key={i}>
                  {date(v.at)} · {time(v.at)} · {t(v.status)} · {v.entity?.slice(0, 8)}
                </small>
              ))}
            </details>
          )}
          {requests.map((q) => (
            <small key={q.id}>
              {q.number} · {q.name} · {t(q.kind === 'review' ? 'Request review' : 'Request stock')}
            </small>
          ))}
          {data.shifts.length > 0 && (
            <div className="till-tools">
              <CashAction run={run} kind="Expense" />
              <CashAction run={run} kind="Withdrawal" />
            </div>
          )}
        </div>
        <div>
          {!cashier &&
            data.closed.map((v) => {
              const sales = data.sales.filter((s) => s.shift === v.id)
              const expected =
                v.float +
                entryTotal(data, v.id) +
                sales.filter((s) => !s.reversed).reduce((a, s) => a + s.cash, 0)
              return (
                <details key={v.id}>
                  <summary>
                    {t('Shift closed')} · {date(v.closed)} {time(v.closed)}
                  </summary>
                  <article className="stack" id={'shift-' + v.id}>
                    <strong>
                      {t('Shift report')} · {date(v.opened)} {time(v.opened)} – {date(v.closed)}{' '}
                      {time(v.closed)}
                    </strong>
                    <Totals sales={sales} />
                    <p>
                      {t('Opening cash')} · {money(v.float)}
                    </p>
                    <p>
                      {t('Cash journal')} · {money(entryTotal(data, v.id))}
                    </p>
                    <p>
                      {t('Expected cash')} · {money(expected)}
                    </p>
                    <p>
                      {t('Cash counted')} · {money(v.counted)}
                    </p>
                    <b>
                      {t('Variance')} · {money(v.counted - expected)}
                    </b>
                    <Button
                      onClick={async () => {
                        if (await run('print', { id: v.id })) printBlock('shift-' + v.id)
                      }}
                    >
                      {t('Print')}
                    </Button>
                  </article>
                </details>
              )
            })}
        </div>
      </div>
    </details>
  )
}
export function Journal({
  data,
  admin,
  run,
  uid,
  expanded,
  denied = [],
}: Omit<Ledger, 'data'> & {
  data: Pick<Stock, 'journal' | 'buyers' | 'methods' | 'staff'> & { sales?: Sale[] }
  admin: boolean
  expanded?: boolean
  denied?: string[]
}) {
  const pending = data.journal.filter((j) => j.accepted === null)
  return (
    <>
      {admin && (
        <details>
          <summary>
            {t('Customer credit')} · LKR {money(data.buyers.reduce((n, c) => n + c.debt, 0))}
          </summary>
          {data.buyers.map((c) => (
            <div className="list" key={c.id}>
              <strong>
                {c.label} · {t('Outstanding')} {money(c.debt)}
              </strong>
              {!denied.includes('Edit') && data.methods.includes('Customer credit') && (
                <Form
                  fields={[['cap', 'Credit limit', 'number', c.cap]]}
                  save={(x) => run('credit_limit', { ...x, id: c.id })}
                />
              )}
            </div>
          ))}
        </details>
      )}
      <details open={expanded}>
        <summary>
          {t('Cash journal')} ({pending.length} {t('Pending')})
        </summary>
        {!data.journal.length && <small>{t('No records yet')}</small>}
        {data.journal.map((j) => (
          <div className="row list" key={j.id}>
            <div>
              <strong>
                {t(j.kind)} · {money(j.amount)}
              </strong>{' '}
              {j.sale &&
                '#' +
                  ((j as typeof j & { num?: number }).num ?? data.sales?.find((s) => s.id === j.sale)?.num)}
              <small>
                {date(j.at)} {time(j.at)} · {data.staff?.[j.actor]} · {j.reason}
              </small>
            </div>
            <Tag tone={j.accepted ? 'green' : 'amber'}>
              {t(j.accepted === null ? 'Pending' : j.accepted ? 'Approved' : 'Rejected')}
            </Tag>
            {admin &&
              !denied.includes('Approve') &&
              (j.kind !== 'Partial refund' || !denied.includes('Refund')) &&
              uid !== j.actor &&
              j.accepted === null &&
              [true, false].map((accept) => (
                <Button
                  variant="outline"
                  key={String(accept)}
                  onClick={() => run('decide_cash', { id: j.id, accept })}
                >
                  {t(accept ? 'Approve' : 'Reject')}
                </Button>
              ))}
          </div>
        ))}
      </details>
    </>
  )
}
