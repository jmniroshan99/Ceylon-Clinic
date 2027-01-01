import { useState, type RefObject } from 'react'
import { Barcode, Plus, RefreshCw, LockKeyhole } from 'lucide-react'
import { money, date } from './api'
import { t } from './i18n'
import { Button, Tag } from './ui'
import { useMedicineSearch } from './Medicines'
import { tillSelection } from './stockMath'
import type { Item, Line, Stock } from './types'

type Props = {
  data: Stock
  items: Item[]
  query: string
  search: (value: string) => void
  input: RefObject<HTMLInputElement | null>
  lines: Line[]
  add: (i: Item, qty: number, approval?: string) => void
  pending: boolean
  refresh: () => Promise<boolean>
}

export function TillSearch({ data, items, query, search, input, lines, add, pending, refresh }: Props) {
  const [packs, setPacks] = useState<Record<string, number>>({})
  const [limit, more] = useState(12)
  const [referenceLimit, showMore] = useState(5)
  const [message, setMessage] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const q = query.trim()
  const showRegister = q.length >= 2
  const { data: register, results, isError, refetch } = useMedicineSearch(q, '', showRegister)
  const referenceIds = new Set(results.map(({ m }) => register?.snapshot + ':' + m.rows[0]))
  const linked = new Set(data.items.map((i) => i.nmra_id))
  const references = results.filter(({ m }) => !linked.has(register?.snapshot + ':' + m.rows[0]))
  const matching = new Set(items.map((i) => i.id))
  const products = showRegister
    ? data.items.filter(
        (i) => i.active !== false && (matching.has(i.id) || (!!i.nmra_id && referenceIds.has(i.nmra_id))),
      )
    : items
  const inCart = new Map<string, number>()
  for (const l of lines) inCart.set(l.item, (inCart.get(l.item) || 0) + l.qty)
  const remaining = (i: Item) => i.stock - (inCart.get(i.id) || 0)
  const pack = (i: Item) => (i.sealed ? i.box * i.strip : packs[i.id] || 1)
  const available = (i: Item) => i.service || remaining(i) >= pack(i)
  const rank = (i: Item) =>
    q && (i.barcode === q || i.item_no === q.toUpperCase()) ? -1 : i.rx ? 2 : available(i) ? 0 : 1
  const sorted = [...products].sort((a, b) => rank(a) - rank(b))
  const approvals = data.approvals.filter((a) => products.some((i) => i.id === a.item))
  function choose(i: Item) {
    if (i.rx) {
      setMessage('Pharmacist approval required')
      return
    }
    if (!available(i)) {
      setMessage('Insufficient eligible stock')
      return
    }
    setMessage('')
    add(i, pack(i))
  }
  function enter() {
    if (!q || pending) return
    const i = tillSelection(products, q)
    if (i) choose(i)
    else setMessage(products.length ? 'Choose a matching product below.' : '')
  }
  return (
    <section className="panel stack till-search">
      <div className="row">
        <h2>
          {t('Branch stock')} <small>({products.length})</small>
        </h2>
        <Button
          variant="outline"
          disabled={pending || refreshing}
          onClick={async () => {
            setRefreshing(true)
            try {
              setMessage((await refresh()) ? 'Stock refreshed' : 'Check connection and retry')
            } finally {
              setRefreshing(false)
            }
          }}
        >
          <RefreshCw size={15} />
          {t(refreshing ? 'Loading' : 'Refresh stock')}
        </Button>
      </div>
      <label className="search">
        <Barcode size={20} />
        <input
          autoFocus
          ref={input}
          type="search"
          value={query}
          disabled={pending}
          autoComplete="off"
          aria-label={t('Scan barcode or search products')}
          placeholder={t('Name, generic, item number or barcode')}
          onChange={(e) => {
            search(e.target.value)
            setMessage('')
            more(12)
            showMore(5)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              enter()
            }
          }}
        />
        <kbd>F2</kbd>
      </label>
      {message && (
        <p role="status" className="medicine-note">
          {t(message)}
        </p>
      )}
      {approvals.map((a) => {
        const i = products.find((v) => v.id === a.item)!
        return (
          <Button
            key={a.id}
            variant="outline"
            disabled={pending || lines.some((l) => l.approval === a.id) || remaining(i) < a.qty}
            onClick={() => {
              setMessage('')
              add(i, a.qty, a.id)
            }}
          >
            {t('Approved')} · #{a.token} · {i.name} {i.strength} × {a.qty}
          </Button>
        )
      })}
      {sorted.length ? (
        <div className="till-results">
          {sorted.slice(0, limit).map((i) => {
            const canAdd = !pending && !i.rx && available(i)
            return (
              <div key={i.id} className="till-item">
                <div className="till-description">
                  <strong>{i.name}</strong>
                  {i.generic && i.generic !== i.name && <small>{i.generic}</small>}
                  <small>
                    {[i.strength, i.form, i.item_no, i.barcode !== i.item_no ? i.barcode : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                  <div className="till-tags">
                    <Tag tone={i.service || remaining(i) > 0 ? 'green' : i.stock ? 'amber' : 'red'}>
                      {i.service
                        ? t('Service')
                        : i.stock
                          ? t(i.unit || 'Units') + ' · ' + t('Available') + ' ' + Math.max(0, remaining(i))
                          : t('Out of stock')}
                    </Tag>
                    {i.rx && (
                      <Tag tone="amber">
                        <LockKeyhole size={12} />
                        {t('Pharmacist approval required')}
                      </Tag>
                    )}
                  </div>
                </div>
                <div className="till-actions">
                  <b>LKR {money(i.price * pack(i))}</b>
                  {i.box * i.strip > 1 && !i.rx && (
                    <select
                      disabled={i.sealed || pending}
                      aria-label={i.item_no + ' ' + t('Selling unit')}
                      value={pack(i)}
                      onChange={(e) => setPacks({ ...packs, [i.id]: Number(e.target.value) })}
                    >
                      <option value="1">{t(i.unit || 'Units')}</option>
                      {i.strip > 1 && i.box > 1 && (
                        <option value={i.strip}>
                          {t('Strip')} × {i.strip}
                        </option>
                      )}
                      <option value={i.box * i.strip}>
                        {t('Box')} × {i.box * i.strip}
                      </option>
                    </select>
                  )}
                  {!i.rx && (
                    <Button disabled={!canAdd} onClick={() => choose(i)}>
                      <Plus size={16} />
                      {t('Add to bill')}
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
          {sorted.length > limit && (
            <Button variant="outline" onClick={() => more(limit + 12)}>
              {t('Show more')}
            </Button>
          )}
        </div>
      ) : (
        <p role="status" className="medicine-note">
          {t(q ? 'No matching product in this branch.' : 'No products have been added to this branch.')}{' '}
          {t('A pharmacist can receive stock.')}
        </p>
      )}
      {showRegister && isError && (
        <div role="alert">
          {t('Could not load the register')} <Button onClick={() => refetch()}>{t('Retry')}</Button>
        </div>
      )}
      {showRegister && !register && !isError && <small role="status">{t('Loading')}</small>}
      {!!references.length && register && (
        <div className="till-register">
          <div className="row">
            <strong>
              {t('Medicine catalogue')} · {references.length}
            </strong>
            <small>
              {t('NMRA snapshot')} · {date(register.snapshot)}
            </small>
          </div>
          <p>{t('Reference only. A pharmacist must receive stock before billing.')}</p>
          {references.slice(0, referenceLimit).map(({ m }) => (
            <div className="list" key={m.number}>
              <b className="item-code">
                {m.number} · {m.reg}
              </b>
              <strong>{m.flags.includes('brand') ? t('Check brand') : m.brand || m.generic}</strong>
              {m.brand && <small>{m.generic}</small>}
              <small>
                {m.manufacturer} · {m.form}
              </small>
              {!!m.flags.length && <Tag tone="amber">{t('Review only')}</Tag>}
            </div>
          ))}
          {references.length > referenceLimit && (
            <Button variant="outline" onClick={() => showMore(referenceLimit + 10)}>
              {t('Show more')}
            </Button>
          )}
        </div>
      )}
    </section>
  )
}
