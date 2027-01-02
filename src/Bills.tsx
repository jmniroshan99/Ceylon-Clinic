import { useState, useRef, useEffect, type ReactNode } from 'react'
import { Button, Form, Modal, Tag } from './ui'
import { t } from './i18n'
import { date, time, money } from './api'
import type { Draft, Waiting, Line, Stock, Run, Item } from './types'

export function useBills(
  data: Stock,
  run: Run,
  lines: Line[],
  cart: (v: Line[]) => void,
  discount: boolean,
  reduce: (v: boolean) => void,
  locked: boolean,
  uid: string,
  search: (q: string) => void,
  warn: (v: string) => void,
) {
  const [waiting, wait] = useState<Waiting[]>([])
  const [draft, setDraft] = useState<Draft>()
  const [buyer, setBuyer] = useState('')
  const [ticket, setTicket] = useState('')
  const [panel, setPanel] = useState('')
  const [mobile, toggle] = useState(false)
  const holdKey = useRef(crypto.randomUUID())
  const busy = useRef(false)
  const customer = data.buyers?.find((c) => c.id === buyer)
  const payload = {
    buyer: buyer || undefined,
    ticket: ticket || undefined,
    revision: draft?.revision,
    draft: draft?.id,
  }
  function reset(keep = false) {
    cart([])
    reduce(false)
    setBuyer('')
    setTicket('')
    setDraft(undefined)
    toggle(false)
    setPanel('')
    warn('')
    search('')
    if (!keep) wait([])
    holdKey.current = crypto.randomUUID()
  }
  async function hold() {
    const invalid = document.querySelector<HTMLInputElement>('.cartLine input:invalid')
    if (invalid) {
      invalid.reportValidity()
      return
    }
    if (locked || busy.current || !(lines.length + waiting.length) || !data.billing) return
    busy.current = true
    try {
      if (await run('hold_bill', { ...payload, id: draft?.id || holdKey.current, lines, waiting, discount }))
        reset()
    } finally {
      busy.current = false
    }
  }
  async function cancel(d?: Draft) {
    if (locked || !window.confirm(t('Cancel this bill?'))) return
    if (d && !(await run('cancel_bill', { id: d.id, revision: d.revision }))) return
    if (!d || d.id === draft?.id) reset()
  }
  function resume(d: Draft) {
    if (locked || lines.length || waiting.length || draft) return
    setDraft(d)
    const v = d.contents
    cart(v.lines)
    wait(v.waiting)
    reduce(v.discount)
    setBuyer(v.buyer || '')
    setTicket(v.ticket || '')
    setPanel('')
    search('')
    warn('')
  }
  function queue(v: Waiting, send: boolean) {
    if (locked) return
    if (!lines.some((l) => data.items.some((i) => i.id === l.item && i.item_no === v.number && !l.approval)))
      wait((old) => (old.some((i) => i.number === v.number) ? old : [...old, v]))
    if (send) void run('request_item', { number: v.number, kind: v.kind })
  }
  function added(i: Item) {
    wait((old) => old.filter((v) => v.number !== i.item_no))
  }
  function viewCustomer() {
    if (!locked && data.billing) {
      toggle(false)
      setPanel('Customer')
    }
  }
  const toolbar = data.billing && (
    <>
      <Button disabled={locked} variant="outline" onClick={() => setPanel('Held bills')}>
        {t('Held bills')} ({data.drafts.length})
      </Button>
      {panel && (
        <Modal title={panel} close={() => setPanel('')}>
          {panel === 'Held bills' ? (
            <>
              {(!!lines.length || !!waiting.length || !!draft) && (
                <p className="medicine-note">{t('Hold or clear the current bill first.')}</p>
              )}
              {!data.drafts.length && <p>{t('No records yet')}</p>}
              {data.drafts.map((d) => (
                <div className="list" key={d.id}>
                  <strong>
                    {data.buyers.find((c) => c.id === d.contents.buyer)?.label || t('Walk-in customer')}
                  </strong>
                  <small>
                    {date(d.changed)} · {time(d.changed)} · {d.id.slice(0, 8)}
                  </small>
                  <p>{[...d.contents.lines, ...d.contents.waiting].map((l) => l.name).join(', ')}</p>
                  <div className="till-tools">
                    <Button
                      disabled={!!lines.length || !!waiting.length || !!draft}
                      onClick={() => resume(d)}
                    >
                      {t('Resume')}
                    </Button>
                    <Button variant="outline" onClick={() => cancel(d)}>
                      {t('Cancel bill')}
                    </Button>
                  </div>
                </div>
              ))}
            </>
          ) : (
            <>
              <label>
                {t('Customer')}
                <select value={buyer} onChange={(e) => setBuyer(e.target.value)}>
                  <option value="">{t('Walk-in customer')}</option>
                  {data.buyers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <Button onClick={() => setPanel('')}>{t('Done')}</Button>
              <Form
                fields={[['label', 'Customer name']]}
                submit="Add customer"
                save={async (x) => {
                  const result = await run<{ id: string }>('new_buyer', x)
                  if (result) {
                    setBuyer(result.id)
                    setPanel('')
                  }
                }}
              />
            </>
          )}
        </Modal>
      )}
    </>
  )
  const header = data.billing && (
    <>
      <Button variant="outline" disabled={locked} onClick={viewCustomer}>
        {customer?.label || t('Walk-in customer')} · F6
      </Button>
      {!!data.tickets.length && (
        <details>
          <summary>
            {t('Consultation charges')} ({data.tickets.length})
          </summary>
          {data.tickets.map((v) => {
            const i = data.items.find((i) => i.id === v.item && i.active && i.service)
            return (
              i && (
                <Button
                  key={v.visit}
                  variant="outline"
                  disabled={locked || !!ticket || lines.some((l) => l.item === v.item)}
                  onClick={() => {
                    setTicket(v.visit)
                    cart([...lines, { item: i.id, name: i.name, qty: 1, price: i.price }])
                  }}
                >
                  #{v.token} · {date(v.at)} · {i.name} · {money(i.price)}
                </Button>
              )
            )
          })}
        </details>
      )}
      {ticket && (
        <Tag>
          {t('Consultation')} #{data.tickets.find((v) => v.visit === ticket)?.token || '—'}
        </Tag>
      )}
      {!!waiting.length && (
        <div className="waiting">
          <strong>
            {t('Pending cart')} ({waiting.length})
          </strong>
          <small>{t('Excluded from total')}</small>
          {waiting.map((v) => {
            const item = data.items.find((i) => i.item_no === v.number)
            const kind = item?.rx && item.stock ? 'review' : 'stock'
            const sent = data.requests.find(
              (q) => q.actor === uid && q.number === v.number && q.kind === kind && !q.completed,
            )
            const ready = item?.active && item.stock && !data.blocked.includes(v.number)
            return (
              <div key={v.number} className="list">
                <b>{v.name}</b>
                <small>
                  {v.number} ·{' '}
                  {t(
                    ready
                      ? item.rx
                        ? 'Pharmacist approval required'
                        : 'Available'
                      : sent
                        ? 'Requested'
                        : 'Out of stock',
                  )}
                </small>
                <div className="till-tools">
                  {!!ready && (
                    <Button
                      disabled={locked}
                      onClick={() => {
                        toggle(false)
                        search(v.number)
                        document.querySelector('.till-search')?.scrollIntoView()
                      }}
                    >
                      {t('Review product')}
                    </Button>
                  )}
                  {(!ready || item?.rx) && !sent && !data.blocked.includes(v.number) && (
                    <Button disabled={locked} onClick={() => queue({ ...v, kind }, true)}>
                      {t(kind === 'review' ? 'Request review' : 'Request stock')}
                    </Button>
                  )}
                  <Button
                    disabled={locked}
                    variant="ghost"
                    onClick={() => wait(waiting.filter((a) => a !== v))}
                  >
                    {t('Remove')}
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
  const footer = (
    <div className="till-tools">
      {data.billing && (
        <Button disabled={locked || !(lines.length + waiting.length)} variant="outline" onClick={hold}>
          {t('Hold bill')} · F4
        </Button>
      )}
      <Button
        disabled={locked || !(lines.length + waiting.length || draft)}
        variant="ghost"
        onClick={() => cancel(draft)}
      >
        {t('Clear bill')}
      </Button>
    </div>
  )
  return {
    draft,
    waiting,
    header,
    footer,
    toolbar,
    queue,
    added,
    hold,
    payload,
    buyer,
    customer,
    reset,
    mobile,
    toggle,
    viewCustomer,
    panel,
    ticket,
    setTicket,
  }
}

export function BillFrame({
  mobile,
  close,
  children,
}: {
  mobile: boolean
  close: () => void
  children: ReactNode
}) {
  return mobile ? (
    <Modal title="Current sale" close={close}>
      <section className="stack mobile-cart">{children}</section>
    </Modal>
  ) : (
    <section className="panel stack till-bill">{children}</section>
  )
}

export function Requests({
  data,
  run,
  go,
  route,
}: {
  route: (v: string) => void
  data: Stock
  run: Run
  go: (s: string) => void
}) {
  const open = data.requests?.filter((v) => !v.completed) || []
  if (!open.length) return null
  return (
    <section className="panel stack">
      <h2>
        {t('Cashier requests')} ({open.length})
      </h2>
      {open.map((v) => (
        <div className="row list" key={v.id}>
          <div>
            <Tag tone="amber">{t(v.kind === 'stock' ? 'Request stock' : 'Request review')}</Tag>{' '}
            <strong>{v.name}</strong>
            <small>
              {v.number} · {date(v.at)} {time(v.at)}
            </small>
          </div>
          <div className="till-tools">
            {v.kind === 'stock' && (
              <Button
                variant="outline"
                onClick={() => route((v.item ? 'All items' : 'Medicine catalogue') + ':' + v.number)}
              >
                {t('Review product')}
              </Button>
            )}
            {v.kind === 'review' && (
              <Button variant="outline" onClick={() => go('dispense')}>
                {t('Prescriptions')}
              </Button>
            )}
            <Button variant="outline" onClick={() => run('finish_request', { id: v.id })}>
              {t('Mark reviewed')}
            </Button>
          </div>
        </div>
      ))}
    </section>
  )
}

export function Quantity({
  qty,
  step,
  max,
  disabled,
  change,
}: {
  qty: number
  step: number
  max?: number
  disabled: boolean
  change: (qty: number) => void
}) {
  const [value, set] = useState(String(qty))
  useEffect(() => set(String(qty)), [qty])
  return (
    <input
      type="number"
      aria-label={t('Quantity')}
      value={value}
      required
      min={step}
      max={max}
      step={step}
      disabled={disabled}
      onChange={(e) => {
        const input = e.currentTarget
        set(input.value)
        if (input.value && input.validity.valid) change(Number(input.value))
      }}
      onBlur={(e) => {
        if (!e.currentTarget.validity.valid) e.currentTarget.reportValidity()
      }}
    />
  )
}
