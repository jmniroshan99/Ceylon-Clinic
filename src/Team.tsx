import { useState } from 'react'
import {
  UserPlus,
  Users,
  UserCheck,
  UserMinus,
  Mail,
  Download,
  RefreshCw,
  ChevronRight,
  ShieldCheck,
  Ellipsis,
  ChevronLeft,
} from 'lucide-react'
import { local, date, time, useData, useDebounced, rpc } from './api'
import { Button, Heading, Load, Modal, Tag, Find, Empty } from './ui'
import { exportFile } from './exportFile'
import { t } from './i18n'
import type { Props, Run } from './types'
import StaffHandoff from './StaffHandoff'
import {
  loginEmail,
  internalLogin,
  validUsername,
  suggestUsername,
  loginLabel,
  staffPending,
  type Handoff,
} from './staffLogin'
import './team.css'

type Person = {
  id: string
  code: string
  uid: string | null
  branch: string
  centre: string
  role: string
  label: string
  email: string
  mobile: string | null
  joined: string | null
  last_login: string | null
  status: string
  denied: string[]
  take_payment: boolean
  creator: string | null
  expires: string | null
}
type Centre = { slug: string; id: string; name: string; active: boolean; vacant: boolean }
type Directory = {
  usernames?: boolean
  rows: Person[]
  count: number
  total: number
  active: number
  pending: number
  suspended: number
  centres: Centre[] | null
}
type Info = {
  profile: Record<string, string>
  creator: string | null
  history: { action: string; at: string; result: string }[]
}
const roles = ['Cashier', 'Pharmacist', 'Doctor', 'Receptionist']
const statuses = ['Active', 'Pending activation', 'Suspended', 'Removed', 'Recently added']
const fields = ['department', 'designation', 'address', 'registration', 'notes']
const captions = ['Department', 'Designation', 'Address', 'Registration number', 'Internal notes']
const stamp = (value: string | null) => (value ? date(value) + ' · ' + time(value) : '—')
const initials = (label: string) =>
  label
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((v) => v[0])
    .join('')
    .toUpperCase()

function Editor({
  run,
  owner,
  centres,
  branch,
  slug = '',
  usernames,
  close,
  person,
  profile = {},
  another,
}: {
  run: Run
  owner: boolean
  centres: Centre[]
  branch: string
  slug?: string
  usernames?: boolean
  close: () => void
  person?: Person
  profile?: Record<string, string>
  another: () => void
}) {
  const [error, show] = useState(''),
    [busy, wait] = useState(false),
    [photo, preview] = useState(profile.photo || '')
  const [selected, select] = useState<string[]>(branch ? [branch] : [])
  const [method, choose] = useState(!local && usernames && !person ? 'temporary' : 'email')
  const [label, rename] = useState(person?.label || '')
  const [custom, change] = useState<string>()
  const username = custom ?? suggestUsername(label)
  const home = owner ? centres.find((c) => c.id === selected[0])?.slug : slug
  const [handoff, ready] = useState<Handoff & { mobile: string; more: boolean }>()
  const [pending, pendingSetup] = useState(false)
  if (handoff) return <StaffHandoff data={handoff} close={handoff.more ? another : close} />
  if (pending)
    return (
      <Modal title="Pending activation" close={close}>
        <p role="status">{t(staffPending)}</p>
        <Button onClick={close}>{t('Done')}</Button>
      </Modal>
    )
  const title = person ? 'Edit profile' : owner ? 'Add administrator' : 'Add staff'
  return (
    <Modal
      title={title}
      close={() => {
        if (!busy) close()
      }}
    >
      <form
        className="stack people-editor"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy) return
          const more = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'more'
          const data = Object.fromEntries(new FormData(e.currentTarget))
          if (!selected.length) return show('Select a centre')
          if (method === 'temporary') {
            if (!usernames && !local) return show('Ask the owner to apply 17-staff-usernames.sql first.')
            if (!validUsername(username)) return show('Check the username.')
          }
          wait(true)
          show('')
          const saved = await run<Handoff>(
            'staff',
            {
              ...data,
              method,
              action: person ? 'edit' : 'add',
              id: person?.id,
              role: owner ? 'Admin' : data.role,
              photo,
              ...(selected.length > 1 ? { centres: selected } : {}),
            },
            selected.length > 1 ? null : selected[0],
            show,
          )
          wait(false)
          if (saved) {
            if (['temporary', 'issue-failed'].includes(saved.delivery))
              return ready({ ...saved, more, mobile: String(data.mobile || '') })
            if (saved.delivery === 'pending-setup') return pendingSetup(true)
            if (more) another()
            else close()
          }
        }}
      >
        {!person && (
          <div className="staff-method">
            <div className="staff-options" role="group" aria-label={t('Sign-in method')}>
              {['email', 'temporary'].map((option) => (
                <button
                  type="button"
                  key={option}
                  disabled={busy}
                  aria-pressed={option === method}
                  onClick={() => {
                    choose(option)
                    show('')
                  }}
                >
                  {option === 'email' ? <Mail size={17} /> : <ShieldCheck size={17} />}
                  {t(option === 'email' ? 'Email invitation' : 'Temporary password')}
                </button>
              ))}
            </div>
            <small>
              {t(
                method === 'temporary'
                  ? 'Your centre generates the login email. It has no inbox.'
                  : 'New users receive an email invitation. Verified users can sign in directly.',
              )}
            </small>
          </div>
        )}
        {owner && !person && (
          <fieldset className="stack">
            <legend>{t('Centres')}</legend>
            <div className="people-choices">
              {centres.map((c) => (
                <label className="check" key={c.id}>
                  <input
                    type="checkbox"
                    checked={selected.includes(c.id)}
                    onChange={(e) =>
                      select(e.target.checked ? [...selected, c.id] : selected.filter((v) => v !== c.id))
                    }
                  />
                  {c.name}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {person && (
          <p>
            {person.centre} · {person.code}
          </p>
        )}
        <div className={method === 'temporary' ? 'staff-names' : undefined}>
          <label>
            {t('Full name')}
            <input
              name="label"
              required
              maxLength={100}
              value={label}
              onChange={(e) => rename(e.target.value)}
              autoComplete="off"
            />
          </label>
          {method === 'temporary' && (
            <label>
              {t('Username')}
              <input
                name="username"
                autoComplete="off"
                required
                maxLength={32}
                autoCapitalize="none"
                spellCheck={false}
                value={username}
                onChange={(e) => change(e.target.value.toLowerCase())}
                aria-describedby="username-help"
              />
            </label>
          )}
          {method === 'temporary' && (
            <div className="staff-username">
              <small id="username-help">
                {t('Use English letters, numbers, dots, hyphens or underscores.')}
              </small>
              {custom !== undefined && (
                <button type="button" className="link" onClick={() => change(undefined)}>
                  {t('Use suggested username')}
                </button>
              )}
              {home && validUsername(username) && (
                <div className="staff-address" aria-live="polite">
                  <small>{t('Login email')}</small>
                  <strong>{loginEmail(username, home)}</strong>
                </div>
              )}
            </div>
          )}
        </div>
        {method === 'email' && (
          <label>
            {t(
              person && internalLogin(person.email)
                ? person.email.endsWith('@staff.invalid')
                  ? 'Staff ID'
                  : 'Login email'
                : 'Email',
            )}
            <input
              name="email"
              required
              type={person ? 'text' : 'email'}
              maxLength={254}
              autoComplete="off"
              disabled={!!person}
              defaultValue={person && loginLabel(person.email)}
            />
          </label>
        )}
        <div className="people-fields">
          {!owner && (
            <label>
              {t('Role')}
              <select name="role" defaultValue={person?.role}>
                {roles.map((v) => (
                  <option key={v} value={v}>
                    {t(v)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            {t('Mobile number')}
            <input type="tel" name="mobile" placeholder="077 123 4567" defaultValue={person?.mobile || ''} />
          </label>
        </div>
        <details className="list">
          <summary>{t('Optional details')}</summary>
          <div className="people-fields">
            {fields.map((v, i) => (
              <label key={v}>
                {t(captions[i])}
                <input
                  name={v}
                  maxLength={v === 'address' ? 300 : v === 'notes' ? 500 : 100}
                  defaultValue={profile[v]}
                />
              </label>
            ))}
          </div>
          <label>
            {t('Profile photo')}
            <input
              type="file"
              accept="image/png,image/jpeg"
              onChange={async (e) => {
                const f = e.target.files?.[0]
                if (!f) return
                wait(true)
                show('')
                try {
                  if (f.size > 5000000) throw Error()
                  const bitmap = await createImageBitmap(f, { resizeWidth: 128, resizeQuality: 'high' })
                  const canvas = document.createElement('canvas')
                  canvas.width = 128
                  canvas.height = Math.min(160, bitmap.height)
                  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
                  bitmap.close()
                  preview(canvas.toDataURL('image/jpeg', 0.74))
                } catch {
                  show('Check photo')
                } finally {
                  wait(false)
                }
              }}
            />
          </label>
          {photo && (
            <div className="row">
              <img width={64} alt="" src={photo} />
              <Button type="button" variant="ghost" onClick={() => preview('')}>
                {t('Remove')}
              </Button>
            </div>
          )}
        </details>
        {error && (
          <p role="alert" className="staff-error">
            {t(error)}
          </p>
        )}
        <Button disabled={busy}>
          {t(busy ? 'Loading' : person ? 'Save' : owner ? 'Create administrator' : 'Create staff')}
        </Button>
        <div className="row">
          <Button type="button" variant="ghost" disabled={busy} onClick={close}>
            {t('Cancel')}
          </Button>
          {!person && (
            <Button value="more" variant="outline" disabled={busy}>
              {t('Create and add another')}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  )
}

function Permissions({ person: p, run, close }: { person: Person; run: Run; close: () => void }) {
  const rights = [
    'View',
    'Create',
    'Edit',
    'Print',
    ...(p.role === 'Pharmacist' ? ['Export', 'Approve'] : []),
    ...(p.role === 'Doctor' ? [] : ['Refund']),
  ]
  const [denied, set] = useState(p.denied),
    [pay, allow] = useState(p.take_payment)
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault()
        if (await run('permissions', { id: p.uid, role: p.role, pay, denied }, p.branch)) close()
      }}
    >
      <p>{t('Permissions apply within each role. Changes take effect on the next request.')}</p>
      {[
        [
          p.role === 'Doctor'
            ? 'Patients'
            : p.role === 'Pharmacist'
              ? 'Inventory'
              : p.role === 'Receptionist'
                ? 'Appointments'
                : 'Point of sale',
          ['View', 'Create', 'Edit', 'Approve'],
        ],
        ['Receipts', ['Print', 'Export']],
        ['Refunds', ['Refund']],
      ].map(([title, options]) => {
        const actions = rights.filter((a) => options.includes(a))
        return actions.length ? (
          <fieldset key={String(title)}>
            <legend>{t(String(title))}</legend>
            <div className="permissions">
              {actions.map((a) => (
                <label className="check" key={a}>
                  <input
                    type="checkbox"
                    checked={!denied.includes(a)}
                    onChange={(e) => set(e.target.checked ? denied.filter((d) => d !== a) : [...denied, a])}
                  />
                  {t(a)}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null
      })}
      {p.role === 'Receptionist' && (
        <label className="check">
          <input type="checkbox" checked={pay} onChange={(e) => allow(e.target.checked)} />
          {t('Allow service payments')}
        </label>
      )}
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          set([])
          allow(false)
        }}
      >
        {t('Reset to default')}
      </Button>
      <Button>{t('Save permissions')}</Button>
    </form>
  )
}

function Profile({
  person: p,
  run,
  owner,
  close,
}: {
  person: Person
  run: Run
  owner: boolean
  close: () => void
}) {
  const detail = useData<Info>('staff', p.branch, { action: 'profile', id: p.id })
  const [mode, set] = useState(''),
    [error, show] = useState(''),
    [busy, wait] = useState(false)
  if (mode === 'edit' && detail.data)
    return (
      <Editor
        run={run}
        owner={owner}
        centres={[]}
        branch={p.branch}
        close={close}
        person={p}
        profile={detail.data.profile}
        another={close}
      />
    )
  const active = p.status === 'Active',
    pending = p.status === 'Pending activation'
  const writable = owner || p.role !== 'Admin'
  const options: Record<string, string> = {
    resend: 'Resend invitation',
    recover: 'Send password reset',
    suspend: 'Suspend access',
    restore: 'Reactivate access',
    remove: 'Remove centre membership',
  }
  return (
    <Modal
      title={p.label}
      close={() => {
        if (!busy) close()
      }}
    >
      <div>
        <strong>
          {p.code} · {t(p.role)}
        </strong>
        <p>{p.centre}</p>
        <small>
          {loginLabel(p.email)} {p.mobile}
        </small>
      </div>
      {mode === 'permissions' ? (
        <Permissions person={p} run={run} close={close} />
      ) : mode ? (
        <div className="stack">
          <h3>{t(options[mode])}?</h3>
          {error && <div role="alert">{t(error)}</div>}
          <Button
            disabled={busy}
            onClick={async () => {
              wait(true)
              const result = await run('staff', { action: mode, id: p.id }, p.branch, show)
              wait(false)
              if (result) close()
            }}
          >
            {t(options[mode])}
          </Button>
          <Button
            disabled={busy}
            variant="outline"
            onClick={() => {
              set('')
              show('')
            }}
          >
            {t('Cancel')}
          </Button>
        </div>
      ) : (
        writable && (
          <Load query={detail}>
            {(info) => (
              <>
                {info.profile.photo && <img width={72} src={info.profile.photo} alt="" />}
                <div className="people-fields">
                  {p.status !== 'Removed' && (
                    <Button variant="outline" onClick={() => set('edit')}>
                      {t('Edit profile')}
                    </Button>
                  )}
                  {!owner && active && (
                    <Button onClick={() => set('permissions')}>
                      <ShieldCheck size={17} />
                      {t('Staff permissions')}
                    </Button>
                  )}
                  {(pending
                    ? internalLogin(p.email)
                      ? ['remove']
                      : ['resend', 'remove']
                    : active
                      ? internalLogin(p.email)
                        ? ['suspend', 'remove']
                        : ['recover', 'suspend', 'remove']
                      : p.status === 'Removed'
                        ? ['restore']
                        : ['restore', 'remove']
                  ).map((a) => (
                    <Button variant={a === 'remove' ? 'danger' : 'outline'} key={a} onClick={() => set(a)}>
                      {t(options[a])}
                    </Button>
                  ))}
                </div>
                <small>
                  {t('Joined')} · {p.joined ? date(p.joined) : '—'}
                  <br />
                  {t('Added by')} · {info.creator || (p.creator ? t('Super Admin') : '—')}
                  <br />
                  {t('Last sign-in')} · {stamp(p.last_login)}
                </small>
                {fields.map(
                  (name, i) =>
                    info.profile[name] && (
                      <p key={name}>
                        {t(captions[i])} · {info.profile[name]}
                      </p>
                    ),
                )}
                <details className="list">
                  <summary>{t('Recent activity')}</summary>
                  {info.history.map((event, i) => (
                    <p key={i}>
                      {t(event.action)} · {t(event.result)}
                      <br />
                      <small>{stamp(event.at)}</small>
                    </p>
                  ))}
                </details>
              </>
            )}
          </Load>
        )
      )}
    </Modal>
  )
}
export default function Team({ role, branch, run }: Props) {
  const owner = role === 'Super Admin'
  const [centre, choose] = useState(branch.id || new URLSearchParams(location.search).get('centre') || ''),
    [text, search] = useState(''),
    [job, filterRole] = useState(''),
    [status, filterStatus] = useState(''),
    [size, limit] = useState(10),
    [start, page] = useState(0)
  const [create, open] = useState(0),
    [selected, select] = useState<Person>(),
    [saving, save] = useState(false),
    [error, show] = useState('')
  const q = useDebounced(text.trim().replace(/^0(?=7[0-9]{8}$)/, '+94'))
  const args = { action: 'directory', role: job, filter: status, q }
  const query = useData<Directory>('staff', centre || null, { ...args, start, size })
  const buttons = owner ? 'Add administrator' : 'Add staff'
  async function download() {
    save(true)
    show('')
    try {
      if (!(await run('export', { kind: 'Team' }, centre || null))) return
      const rows = [
        ['Employee ID', 'Full name', 'Email', 'Mobile number', 'Centre', 'Role', 'Status', 'Joined'].map(t),
      ]
      let offset = 0
      while (true) {
        const data = await rpc<Directory>(
          'staff',
          centre || null,
          { ...args, start: offset, size: 100 },
          AbortSignal.timeout(30000),
        )
        for (const m of data.rows)
          rows.push([
            m.code,
            m.label,
            loginLabel(m.email),
            m.mobile || '',
            m.centre,
            t(m.role),
            t(m.status),
            m.joined ? date(m.joined) : '',
          ])
        offset += data.rows.length
        if (!data.rows.length || offset >= data.count) break
      }
      const file = await exportFile(rows, 'ceylon-clinic-team', false),
        link = document.createElement('a')
      link.href = URL.createObjectURL(file)
      link.download = file.name
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 30000)
    } catch {
      show('Export failed. Please retry.')
    } finally {
      save(false)
    }
  }
  return (
    <div className="stack people">
      <Heading title={owner ? 'Administrators' : 'Team & Access Management'} sub={branch.name}>
        <Button
          variant="outline"
          onClick={() => query.refetch()}
          disabled={query.isFetching}
          aria-label={t('Refresh')}
        >
          <RefreshCw size={16} />
        </Button>
        <Button variant="outline" disabled={saving || !query.data?.count} onClick={download}>
          <Download size={16} />
          {t(saving ? 'Loading' : 'Export staff list')}
        </Button>
        <Button disabled={!query.data} onClick={() => open(1)}>
          <UserPlus size={18} />
          {t(buttons)}
        </Button>
      </Heading>
      {error && <p role="alert">{t(error)}</p>}
      {query.data && (
        <div className="people-stats">
          {[owner ? 'Total administrators' : 'Total staff', 'Active', 'Pending activation', 'Suspended'].map(
            (title, i) => {
              const Icon = [Users, UserCheck, Mail, UserMinus][i]
              return (
                <button
                  key={title}
                  className="panel"
                  aria-pressed={status === (statuses[i - 1] || '')}
                  onClick={() => {
                    filterStatus(statuses[i - 1] || '')
                    page(0)
                  }}
                >
                  <span>
                    <Icon size={20} />
                  </span>
                  <div>
                    <small>{t(title)}</small>
                    <strong>
                      {[query.data!.total, query.data!.active, query.data!.pending, query.data!.suspended][i]}
                    </strong>
                  </div>
                </button>
              )
            },
          )}
        </div>
      )}
      {owner && query.data?.centres?.some((c) => c.vacant) && (
        <details className="notice">
          <summary>
            {t('Centres without active administrators')} · {query.data.centres.filter((c) => c.vacant).length}
          </summary>
          {query.data.centres
            .filter((c) => c.vacant)
            .map((c) => (
              <button
                key={c.id}
                className="link"
                onClick={() => {
                  choose(c.id)
                  page(0)
                }}
              >
                {c.name}
              </button>
            ))}
        </details>
      )}
      <section className="panel stack">
        <div className="people-filters">
          <Find
            value={text}
            set={(v) => {
              search(v)
              page(0)
            }}
            placeholder="Name, employee ID, email or mobile"
          />
          {owner ? (
            <select
              aria-label={t('Centre')}
              value={centre}
              onChange={(e) => {
                choose(e.target.value)
                page(0)
              }}
            >
              <option value="">{t('All centres')}</option>
              {query.data?.centres?.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          ) : (
            <select
              aria-label={t('Role')}
              value={job}
              onChange={(e) => {
                filterRole(e.target.value)
                page(0)
              }}
            >
              <option value="">{t('All roles')}</option>
              {['Admin', ...roles].map((v) => (
                <option key={v} value={v}>
                  {t(v)}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label={t('Status')}
            value={status}
            onChange={(e) => {
              filterStatus(e.target.value)
              page(0)
            }}
          >
            <option value="">{t('All statuses')}</option>
            {statuses.map((v) => (
              <option key={v} value={v}>
                {t(v)}
              </option>
            ))}
          </select>
        </div>
        <Load query={query}>
          {(data) => (
            <>
              {data.rows.length ? (
                <div>
                  {data.rows.map((m) => (
                    <div className="people-row" key={m.id}>
                      <span className="avatar">{initials(m.label)}</span>
                      <div>
                        <strong>{m.label}</strong>
                        <small>{m.code}</small>
                      </div>
                      <div>
                        {loginLabel(m.email)}
                        <small>{m.mobile}</small>
                      </div>
                      <div>
                        {owner ? m.centre : t(m.role)}
                        <small>
                          {t('Joined')} · {m.joined ? date(m.joined) : '—'}
                        </small>
                      </div>
                      <div>
                        <Tag tone={m.status === 'Active' ? 'green' : m.uid ? 'gray' : 'amber'}>
                          {t(m.status)}
                        </Tag>
                        {m.last_login && (
                          <small>
                            {t('Last sign-in')} · {date(m.last_login)}
                          </small>
                        )}
                      </div>
                      {(owner || m.role !== 'Admin') && (
                        <Button
                          variant="outline"
                          aria-label={t('Manage') + ' ' + m.label}
                          onClick={() => select(m)}
                        >
                          <Ellipsis size={17} />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <Empty />
              )}
              <div className="row">
                <small>
                  {data.count ? start + 1 : 0}–{Math.min(start + size, data.count)} / {data.count}
                </small>
                <div className="flex gap-2 items-center">
                  <select
                    aria-label={t('Rows per page')}
                    value={size}
                    onChange={(e) => {
                      limit(Number(e.target.value))
                      page(0)
                    }}
                  >
                    {[10, 25, 50, 100].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                  <Button
                    variant="outline"
                    aria-label={t('Previous')}
                    disabled={!start}
                    onClick={() => page(Math.max(0, start - size))}
                  >
                    <ChevronLeft size={16} />
                  </Button>
                  <Button
                    variant="outline"
                    aria-label={t('Next')}
                    disabled={start + size >= data.count}
                    onClick={() => page(start + size)}
                  >
                    <ChevronRight size={16} />
                  </Button>
                </div>
              </div>
            </>
          )}
        </Load>
      </section>
      {!!create && (
        <Editor
          key={create}
          owner={owner}
          branch={centre}
          slug={branch.slug}
          usernames={query.data?.usernames}
          centres={query.data?.centres || []}
          run={run}
          close={() => {
            open(0)
            page(0)
          }}
          another={() => open(create + 1)}
        />
      )}
      {selected && (
        <Profile
          person={selected}
          owner={owner}
          run={run}
          close={() => {
            select(undefined)
            page(0)
          }}
        />
      )}
    </div>
  )
}
