import { useState, type ReactNode } from 'react'
import { Dialog } from 'radix-ui'
import { X, LoaderCircle, Inbox, ChevronDown, Languages, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from './components/ui/button'
import { t } from './i18n'
import type { UseQueryResult } from '@tanstack/react-query'
import type { Input } from './types'
export { Button }
export function Brand() {
  return (
    <div className="brand">
      <svg viewBox="0 0 42 42" width="40" height="40" aria-hidden>
        <rect width="42" height="42" rx="13" fill="#008477" />
        <path fill="white" d="M17 8h8v9h9v8h-9v9h-8v-9H8v-8h9z" />
        <path fill="#83e1b3" d="M27 15q0-8 9-8-1 8-9 8Z" />
      </svg>
      Ceylon Clinic
    </div>
  )
}
export function Language() {
  const { i18n } = useTranslation()
  return (
    <label className="language">
      <Languages size={17} />
      <select
        aria-label="Language"
        value={i18n.language}
        onChange={(e) => i18n.changeLanguage(e.target.value)}
      >
        <option value="en">English</option>
        <option value="si">සිංහල</option>
        <option value="ta">தமிழ்</option>
      </select>
      <ChevronDown size={14} />
    </label>
  )
}
export function Heading({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="heading">
      <div>
        <h1>{t(title)}</h1>
        {sub && <p>{t(sub)}</p>}
      </div>
      <div className="flex gap-2 items-center flex-wrap">{children}</div>
    </div>
  )
}
export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  return (
    <Dialog.Root open onOpenChange={(o) => !o && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="modal" aria-describedby={undefined}>
          <div className="row">
            <Dialog.Title>{t(title)}</Dialog.Title>
            <Dialog.Close aria-label={t('Close')}>
              <X />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export function Empty({ text = 'No records yet' }: { text?: string }) {
  return (
    <div className="empty">
      <Inbox />
      {t(text)}
    </div>
  )
}
export function Load<T>({ query, children }: { query: UseQueryResult<T>; children: (data: T) => ReactNode }) {
  if (query.isError)
    return (
      <div className="notice">
        {t(query.error.message)} <Button onClick={() => query.refetch()}>{t('Retry')}</Button>
      </div>
    )
  if (!query.data)
    return (
      <div className="empty">
        <LoaderCircle className="animate-spin" />
        {t('Loading')}
      </div>
    )
  return children(query.data)
}
export function Find({
  value,
  set,
  placeholder = 'Search',
}: {
  value: string
  set: (s: string) => void
  placeholder?: string
}) {
  return (
    <label className="search">
      <Search size={17} />
      <input
        type="search"
        placeholder={t(placeholder)}
        aria-label={t(placeholder)}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  )
}
export function Tag({ children, tone = 'green' }: { children: ReactNode; tone?: string }) {
  return <span className={'tag ' + tone}>{children}</span>
}
export type Field = [
  string,
  string,
  (string | string[] | [string, string][])?,
  (string | number | boolean)?,
  boolean?,
]
export function Form({
  fields,
  save,
  submit = 'Save',
  children,
}: {
  fields: Field[]
  save: (x: Input) => Promise<unknown>
  submit?: string
  children?: ReactNode
}) {
  const [busy, set] = useState(false),
    [error, show] = useState('')
  return (
    <form
      className="form"
      onSubmit={async (e) => {
        e.preventDefault()
        const form = e.currentTarget
        const data: Input = Object.fromEntries(new FormData(form))
        for (const [key, , kind] of fields) {
          if (kind === 'checkbox') data[key] = !!data[key]
          if (kind === 'datetime-local') data[key] = data[key] ? data[key] + '+05:30' : null
        }
        try {
          set(true)
          show('')
          if (await save(data)) form.reset()
        } catch (err) {
          show((err as Error).message)
        } finally {
          set(false)
        }
      }}
    >
      {fields.map(([key, label, kind = 'text', initial, optional]) => (
        <label key={key} className={kind === 'checkbox' ? 'check' : ''}>
          {t(label)}
          {Array.isArray(kind) ? (
            <select name={key} required={!optional} defaultValue={String(initial ?? '')}>
              <option value="">{t('Select')}</option>
              {kind.map((v) =>
                Array.isArray(v) ? (
                  <option key={v[0]} value={v[0]}>
                    {v[1]}
                  </option>
                ) : (
                  <option key={v} value={v}>
                    {t(v)}
                  </option>
                ),
              )}
            </select>
          ) : kind === 'textarea' ? (
            <textarea name={key} required={!optional} defaultValue={String(initial ?? '')} />
          ) : kind === 'checkbox' ? (
            <input name={key} type="checkbox" defaultChecked={!!initial} required={!optional} />
          ) : (
            <input
              name={key}
              type={kind}
              step={kind === 'number' ? 'any' : kind === 'datetime-local' ? 900 : undefined}
              required={!optional}
              defaultValue={String(initial ?? '')}
            />
          )}
        </label>
      ))}
      {children}
      {error && <p role="alert">{t(error)}</p>}
      <Button disabled={busy}>{t(submit)}</Button>
    </form>
  )
}
export function printBlock(id: string) {
  const node = document.getElementById(id)
  if (!node) return
  const copy = node.cloneNode(true) as HTMLElement
  copy.id = 'print-area'
  copy.querySelectorAll('button').forEach((e) => e.remove())
  document.body.append(copy)
  window.print()
  copy.remove()
}
