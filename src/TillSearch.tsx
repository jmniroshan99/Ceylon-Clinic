import { useEffect, useState, type RefObject } from 'react'
import { Star, Barcode, Plus, RefreshCw, LockKeyhole } from 'lucide-react'
import { money, date, useData, useDebounced } from './api'
import { t } from './i18n'
import { Button, Tag } from './ui'
import { useMedicineSearch } from './Medicines'
import { categories, tillSelection } from './stockMath'
import type { Run, Item, Line, Stock, Waiting } from './types'

type Props = {
  run?: Run
  queue: (v: Waiting, send: boolean) => void
  waiting: Waiting[]
  scope: string
  servicesOnly: boolean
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

export function TillSearch({
  run,
  data,
  items: localItems,
  query,
  search,
  input,
  lines,
  add,
  pending,
  refresh,
  queue,
  waiting,
  scope,
  servicesOnly,
}: Props) {
  const [packs, setPacks] = useState<Record<string, number>>({})
  const [limit, more] = useState(12)
  const [referenceLimit, showMore] = useState(5)
  const [message, setMessage] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const q = query.trim()
  const [filter, setFilter] = useState('')
  const [favorites, star] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(scope) || '[]')
    } catch {
      return []
    }
  })
  const sales =
    data.recent_items ?? data.sales.filter((v) => !v.reversed).flatMap((v) => v.lines.map((l) => l.item))
  const frequency = new Map<string, number>()
  if (data.frequent_items) data.frequent_items.forEach((id, i, items) => frequency.set(id, items.length - i))
  else for (const id of sales) frequency.set(id, (frequency.get(id) || 0) + 1)
  const [offset, move] = useState(0)
  const [catalogueOffset, browse] = useState(0)
  const [scan, submit] = useState('')
  const term = useDebounced(q, 200)
  const remote = !!data.moreItems && (!!q || !!filter || offset > 0)
  const ready = remote && (term === q || scan === q)
  const ids =
    filter === 'Favourites'
      ? favorites
      : filter === 'Recent' || filter === 'Frequent'
        ? [...frequency.keys()]
        : undefined
  const lookup = useData<{ items: Item[]; moreItems: boolean }>(
    'stock',
    scope.split(':')[2],
    { view: 'lookup', query: q, start: offset, ...(ids ? { ids } : { category: filter }) },
    ready,
  )
  const items = remote ? (ready ? (lookup.data?.items ?? []) : []) : localItems
  const showRegister = !servicesOnly && !scan && q.length >= 2
  function actions(v: Waiting, onBill = false) {
    if (!data.billing || servicesOnly) return null
    const sent = data.requests.some(
      (a) => !a.completed && a.number === v.number && a.kind === v.kind && a.actor === scope.split(':')[1],
    )
    return (
      <div className="till-tools">
        {!onBill && (
          <Button
            variant="outline"
            disabled={pending || waiting.some((a) => a.number === v.number)}
            onClick={() => queue(v, false)}
          >
            {t(waiting.some((a) => a.number === v.number) ? 'In pending cart' : 'Add to pending cart')}
          </Button>
        )}
        <Button disabled={pending || sent} onClick={() => queue(v, true)}>
          {t(sent ? 'Requested' : v.kind === 'stock' ? 'Request stock' : 'Request review')}
        </Button>
      </div>
    )
  }
  const {
    data: register,
    results,
    isError,
    refetch,
    hasMore,
  } = useMedicineSearch(q, '', showRegister, catalogueOffset)
  const referenceIds = new Set(results.map(({ m }) => register?.snapshot + ':' + m.rows[0]))
  const linked = new Set(data.items.map((i) => i.nmra_id))
  const references = results.filter(({ m }) => !linked.has(register?.snapshot + ':' + m.rows[0]))
  const matching = new Set(items.map((i) => i.id))
  const hits =
    showRegister && !remote
      ? data.items.filter(
          (i) => i.active !== false && (matching.has(i.id) || (!!i.nmra_id && referenceIds.has(i.nmra_id))),
        )
      : items
  const products = hits.filter(
    (i) =>
      !filter ||
      i.item_no === q.toUpperCase() ||
      i.barcode === q ||
      (filter === 'Favourites'
        ? favorites.includes(i.id)
        : filter === 'Recent' || filter === 'Frequent'
          ? frequency.has(i.id)
          : i.category === filter),
  )
  const inCart = new Map<string, number>()
  for (const l of lines) inCart.set(l.item, (inCart.get(l.item) || 0) + l.qty)
  const remaining = (i: Item) => i.stock - (inCart.get(i.id) || 0)
  const pack = (i: Item) => (i.sealed ? i.box * i.strip : packs[i.id] || 1)
  const available = (i: Item) => !data.blocked?.includes(i.item_no) && (i.service || remaining(i) >= pack(i))
  const rank = (i: Item) =>
    q && (i.barcode === q || i.item_no === q.toUpperCase()) ? -1 : i.rx ? 2 : available(i) ? 0 : 1
  const sorted = [...products].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (filter === 'Recent'
        ? sales.indexOf(a.id) - sales.indexOf(b.id)
        : filter === 'Frequent'
          ? (frequency.get(b.id) || 0) - (frequency.get(a.id) || 0)
          : 0),
  )
  const approvals = data.approvals.filter((a) => products.some((i) => i.id === a.item))
  function choose(i: Item) {
    if (!available(i)) {
      setMessage('Insufficient eligible stock')
      return
    }
    setMessage('')
    move(0)
    browse(0)
    add(i, pack(i))
  }
  useEffect(() => {
    if (!scan || pending || scan !== q) return
    if (lookup.isError) {
      submit('')
      setMessage('Check connection and retry')
      return
    }
    if (!lookup.data) return
    submit('')
    const i = tillSelection(lookup.data.items, scan)
    if (i) choose(i)
    else if (lookup.data.items.length) setMessage('Choose a matching product below.')
  }, [lookup.data, lookup.isError, scan, q, pending])
  function enter() {
    if (!q || pending) return
    if (remote) {
      move(0)
      submit(q)
      return
    }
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
            submit('')
            move(0)
            browse(0)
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
      <div className="till-tools">
        <select
          aria-label={t('Product filter')}
          value={filter}
          onChange={(e) => {
            move(0)
            submit('')
            setFilter(e.target.value)
            more(12)
          }}
        >
          <option value="">{t('All items')}</option>
          {[
            'Favourites',
            'Recent',
            'Frequent',
            ...(data.categories ?? new Set(data.items.map((i) => i.category).filter(Boolean))),
          ].map((k) => (
            <option key={k} value={k}>
              {t(categories[k] || k)}
            </option>
          ))}
        </select>
      </div>
      {message && (
        <p role="status" className="medicine-note">
          {t(message)}
        </p>
      )}
      {approvals.map((a) => {
        const i = products.find((v) => v.id === a.item)!
        const draft = lines.find((l) => l.item === i.id && !l.approval)
        return (
          <Button
            key={a.id}
            variant="outline"
            disabled={
              pending ||
              data.blocked?.includes(i.item_no) ||
              lines.some((l) => l.approval === a.id) ||
              remaining(i) + (draft?.qty || 0) < a.qty
            }
            onClick={() => {
              setMessage('')
              add(i, a.qty, a.id)
            }}
          >
            {t(draft ? 'Replace draft with approved quantity' : 'Approved')} · #{a.token} · {i.name}{' '}
            {i.strength} × {a.qty}
          </Button>
        )
      })}
      {remote && (!ready || lookup.isFetching) ? (
        <small role="status">{t('Loading')}</small>
      ) : remote && lookup.isError ? (
        <Button onClick={() => lookup.refetch()}>{t('Retry')}</Button>
      ) : sorted.length ? (
        <div className="till-results">
          {sorted.slice(0, limit).map((i) => {
            const canAdd = !pending && available(i)
            return (
              <div key={i.id} className="till-item">
                <div className="till-description">
                  <button
                    className="star"
                    aria-label={t('Favourite') + ' ' + i.name}
                    aria-pressed={favorites.includes(i.id)}
                    onClick={() => {
                      const next = favorites.includes(i.id)
                        ? favorites.filter((id) => id !== i.id)
                        : [...favorites, i.id]
                      star(next)
                      try {
                        localStorage.setItem(scope, JSON.stringify(next))
                      } catch {
                        /* private browsing */
                      }
                    }}
                  >
                    <Star size={17} fill={favorites.includes(i.id) ? 'currentColor' : 'none'} />
                  </button>
                  <strong>{i.name}</strong>
                  {i.compatibility && (
                    <small>
                      {t('Compatible with')} · {i.compatibility}
                    </small>
                  )}
                  {i.generic && i.generic !== i.name && <small>{i.generic}</small>}
                  <small>
                    {[i.strength, i.form, i.item_no, i.barcode !== i.item_no ? i.barcode : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                  <div className="till-tags">
                    {data.blocked?.includes(i.item_no) && <Tag tone="red">{t('Catalogue hold')}</Tag>}
                    {!i.stock &&
                      data.reasons?.[i.id]?.map((v) => (
                        <Tag key={v} tone="red">
                          {t(v)}
                        </Tag>
                      ))}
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
                        {t(data.cashier_payment ? 'Pharmacist handover' : 'Approval before payment')}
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
                  <Button disabled={!canAdd} onClick={() => choose(i)}>
                    <Plus size={16} />
                    {t('Add to bill')}
                  </Button>
                </div>
                {!data.blocked?.includes(i.item_no) &&
                  !i.service &&
                  (i.rx || !i.stock) &&
                  actions(
                    { name: i.name, number: i.item_no, kind: i.stock ? 'review' : 'stock' },
                    lines.some((l) => l.item === i.id && !l.approval),
                  )}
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
          {t(
            filter
              ? 'No matches for this filter'
              : q
                ? 'No matching product in this branch.'
                : 'No products have been added to this branch.',
          )}{' '}
          {!filter && !servicesOnly && t('A Centre Admin or pharmacist can receive stock.')}
        </p>
      )}
      {data.moreItems && (
        <div className="till-tools">
          {offset > 0 && (
            <Button
              variant="outline"
              onClick={() => {
                move(offset - 64)
                more(12)
              }}
            >
              {t('Previous')}
            </Button>
          )}
          {(remote ? lookup.data?.moreItems : true) && (
            <Button
              variant="outline"
              onClick={() => {
                move(offset + 64)
                more(12)
              }}
            >
              {t('Next')}
            </Button>
          )}
        </div>
      )}
      {showRegister && run && term === q && (
        <OtherMatches key={term} run={run} query={term} branch={scope.split(':')[2]} />
      )}
      {showRegister && isError && (
        <div role="alert">
          {t('Could not load the register')} <Button onClick={() => refetch()}>{t('Retry')}</Button>
        </div>
      )}
      {showRegister && !register && !isError && <small role="status">{t('Loading')}</small>}
      {showRegister && register && (catalogueOffset > 0 || hasMore) && (
        <div className="till-tools">
          {catalogueOffset > 0 && (
            <Button variant="outline" onClick={() => browse(catalogueOffset - 25)}>
              {t('Previous')}
            </Button>
          )}
          {hasMore && (
            <Button variant="outline" onClick={() => browse(catalogueOffset + 25)}>
              {t('Next')}
            </Button>
          )}
        </div>
      )}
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
          <p>{t('Reference only. Receive stock before billing.')}</p>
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
              <Tag tone="grey">{t('Catalogue only')}</Tag>
              {!!m.flags.length && <Tag tone="amber">{t('Review only')}</Tag>}
              {data.blocked?.includes(m.number) ? (
                <Tag tone="red">{t('Catalogue hold')}</Tag>
              ) : (
                actions({ number: m.number, name: m.brand || m.generic, kind: 'stock' })
              )}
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

function OtherMatches({ query, run, branch }: { query: string; run: Run; branch: string }) {
  const [start, go] = useState(0)
  const refs = useData<{
    rows: {
      label: string
      code: string
      requested: boolean
      adopted: boolean
      attrs: { compatible?: string; manufacturer?: string }
    }[]
  }>('retail', branch, { action: 'list', query, start })
  if (!refs.data?.rows.length) return null
  return (
    <section className="stack medicine-note">
      <b>
        {t('Other products')} · {t('Reference only. Verify before use.')}
      </b>
      {refs.data.rows.slice(0, 5).map((r) => (
        <div className="row" key={r.code}>
          <div style={{ overflowWrap: 'anywhere' }}>
            {r.label}
            <br />
            <small>{[r.code, r.attrs.manufacturer, r.attrs.compatible].filter(Boolean).join(' · ')}</small>
          </div>
          <Button
            variant="outline"
            disabled={r.requested}
            onClick={() => run('retail', { action: 'request', code: r.code }, branch)}
          >
            {t(r.requested ? 'Requested' : 'Request stock')}
          </Button>
        </div>
      ))}
      <div className="row">
        {start > 0 && (
          <button className="link" onClick={() => go(start - 5)}>
            {t('Previous')}
          </button>
        )}
        {refs.data.rows.length > 5 && (
          <button className="link" onClick={() => go(start + 5)}>
            {t('Next')}
          </button>
        )}
      </div>
    </section>
  )
}
