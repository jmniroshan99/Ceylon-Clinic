import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, ChevronDown, Plus } from 'lucide-react'
import { Button, Find, Tag } from './ui'
import { t } from './i18n'
import { date } from './api'
import type { Item } from './types'
import registerUrl from './nmra.generated.json?url'

export interface Medicine {
  number: string
  rows: number[]
  reg: string
  generic: string
  brand: string
  form: string
  pack: string
  container: string
  manufacturer: string
  country: string
  agent: string
  registered: string
  schedule: string
  kind: string
  dossier: string
  flags: ('registration' | 'schedule' | 'brand')[]
}
interface Register {
  snapshot: string
  url: string
  entries: Medicine[]
}
export type Selection = { id: string; medicine: Medicine }
export const recallUrl =
  'https://www.nmra.gov.lk/announcements/public-safty-notifications-medicines-recall-and-revocation-database-since-2020'
export const priceUrl = 'https://www.nmra.gov.lk/pages/price-controls'
const reasons = {
  brand: 'Brand conflicts with other entries',
  registration: 'Check registration number',
  schedule: 'Schedule requires review',
}
const size = 25
const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]/g, '')
async function loadRegister(): Promise<Register> {
  const response = await fetch(registerUrl)
  if (!response.ok) throw Error()
  const data = await response.json()
  if (!data.entries?.length || !data.snapshot) throw Error()
  return data
}
export function useMedicineSearch(query: string, filter = '', enabled = true) {
  const register = useQuery({
    queryKey: ['nmra', registerUrl],
    queryFn: loadRegister,
    staleTime: Infinity,
    enabled,
  })
  const index = useMemo(
    () =>
      register.data?.entries.map((m) => ({
        m,
        text: [m.number, m.reg, m.brand, m.generic, m.manufacturer, m.form, m.country, m.agent, m.dossier]
          .map(normalize)
          .join(' '),
      })) ?? [],
    [register.data],
  )
  const results = useMemo(() => {
    if (!enabled) return []
    const tokens = query.trim().split(/\s+/).map(normalize).filter(Boolean)
    if (query.trim() && !tokens.length) return []
    return index.filter(
      ({ m, text }) =>
        (!filter || (filter === 'local' ? m.country === 'SRI LANKA' : m.flags.length > 0)) &&
        tokens.every((s) => text.includes(s)),
    )
  }, [index, query, filter, enabled])
  return { data: register.data, isError: register.isError, refetch: register.refetch, results }
}
export function Medicines({
  quick,
  blocked,
  platform,
  receive,
  add,
  items = [],
  inspect,
  initial = '',
}: {
  quick?: (selection: Selection) => void
  blocked?: string[]
  platform?: boolean
  receive?: (selection: Selection) => void
  add?: (selection: Selection) => void
  items?: Item[]
  inspect?: (i: Item) => void
  initial?: string
}) {
  const [query, search] = useState(initial)
  const [filter, adjust] = useState('')
  const [page, go] = useState(0)
  const { data, isError, refetch, results } = useMedicineSearch(query, filter)
  if (isError)
    return (
      <div role="alert">
        {t('Could not load the register')} <Button onClick={() => refetch()}>{t('Retry')}</Button>
      </div>
    )
  if (!data) return <p role="status">{t('Loading')}</p>
  const start = page * size
  return (
    <div className="stack medicines">
      <div className="row">
        <div>
          <h2>{t('Sri Lanka medicine register')}</h2>
          <small>
            {t('NMRA snapshot')} · {date(data.snapshot)} · {data.entries.length.toLocaleString('en-GB')}{' '}
            {t('entries')}
          </small>
        </div>
        <div className="flex gap-4 flex-wrap">
          <a className="link" href={data.url} target="_blank" rel="noreferrer">
            {t('Source file')} <ExternalLink size={14} />
          </a>
          <a className="link" href={priceUrl} target="_blank" rel="noreferrer">
            {t('Price ceiling')} <ExternalLink size={14} />
          </a>
          <a className="link" href={recallUrl} target="_blank" rel="noreferrer">
            {t('Check recalls')} <ExternalLink size={14} />
          </a>
        </div>
      </div>
      <div className="medicine-tools">
        <Find
          value={query}
          set={(v) => {
            search(v)
            go(0)
          }}
          placeholder="Search brand, generic, strength, manufacturer or registration"
        />
        <select
          aria-label={t('Filter medicines')}
          value={filter}
          onChange={(e) => {
            adjust(e.target.value)
            go(0)
          }}
        >
          <option value="">{t('All entries')}</option>
          <option value="local">{t('Made in Sri Lanka')}</option>
          <option value="review">{t('Review only')}</option>
        </select>
      </div>
      <p className="medicine-note">
        {t('Reference only. Verify current registration, label and recalls before use.')}{' '}
        {!receive && !quick && !platform && t('A pharmacist can receive stock.')}
      </p>
      {results.length ? (
        <>
          <div className="row">
            <small aria-live="polite">
              {start + 1}–{Math.min(results.length, start + size)} / {results.length.toLocaleString('en-GB')}
            </small>
            <div className="flex gap-4">
              <button className="link" disabled={!page} onClick={() => go(page - 1)}>
                {t('Previous')}
              </button>
              <button className="link" disabled={start + size >= results.length} onClick={() => go(page + 1)}>
                {t('Next')}
              </button>
            </div>
          </div>
          <div>
            {results.slice(start, start + size).map(({ m }) => {
              const id = data.snapshot + ':' + m.rows[0]
              const linked = items.filter((i) => i.nmra_id === id)
              return (
                <div className="medicine-row" key={id}>
                  <details>
                    <summary>
                      <ChevronDown size={16} />
                      <span>
                        <b className="item-code">{m.number}</b>
                        <strong>
                          {m.flags.includes('brand') ? t('Check brand') : m.brand || t('Generic name')}
                        </strong>
                        <small>{m.generic}</small>
                      </span>
                      <span>
                        {m.manufacturer}
                        <small>{m.country}</small>
                      </span>
                      <span>
                        {m.reg}
                        {inspect && !linked.length && <small>{t('Stock')} · 0</small>}
                        {linked.map((i) => (
                          <small key={i.id}>
                            {i.item_no} · {i.stock} {t(i.unit)} · {i.rack} {i.shelf}
                          </small>
                        ))}
                        <small>
                          {t('Schedule')} {m.schedule || '—'}
                        </small>
                      </span>
                    </summary>
                    <dl>
                      {[
                        ['Brand', m.brand],
                        ['Form', m.form],
                        ['Pack size', m.pack],
                        ['Packaging', m.container],
                        ['Agent', m.agent],
                        ['Registration date', date(m.registered)],
                        ['Registration type', m.kind],
                        ['Dossier', m.dossier],
                        ['Source row', m.rows.join(', ')],
                      ].map(([label, v]) => (
                        <div key={label}>
                          <dt>{t(label)}</dt>
                          <dd>{v || '—'}</dd>
                        </div>
                      ))}
                    </dl>
                    {m.flags.map((f) => (
                      <p key={f} className="medicine-note">
                        {t(reasons[f])}
                      </p>
                    ))}
                  </details>
                  {m.flags.length ? (
                    <Tag tone="amber">{t('Review only')}</Tag>
                  ) : (
                    <div className="catalogue-actions">
                      {inspect &&
                        linked.map((i) => (
                          <button key={i.id} className="link" onClick={() => inspect(i)}>
                            {t('Details')} · {i.item_no}
                          </button>
                        ))}
                      {quick &&
                        (blocked?.includes(m.number) ? (
                          <Tag tone="amber">{t('Catalogue hold')}</Tag>
                        ) : (
                          <Button onClick={() => quick({ id, medicine: m })}>
                            <Plus size={15} />
                            {t('Add stock')}
                          </Button>
                        ))}
                      {add && (
                        <Button variant="outline" onClick={() => add({ id, medicine: m })}>
                          {t(linked.length ? 'Add variant' : 'Add to inventory')}
                        </Button>
                      )}
                      {receive && (
                        <Button variant="outline" onClick={() => receive({ id, medicine: m })}>
                          <Plus size={15} />
                          {t('Receive')}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </>
      ) : (
        <p role="status">{t('No matching medicines')}</p>
      )}
    </div>
  )
}
