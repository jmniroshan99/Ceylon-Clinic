import { BillingSettings, RegisterControls, Plan, Breakdown } from './Access'
import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  Building2,
  Users,
  Wallet,
  ShoppingBag,
  Plus,
  ArrowUpRight,
  Activity,
  ChevronRight,
  CalendarDays,
  ShieldCheck,
  Pill,
  Hospital,
  Stethoscope,
  Globe,
  Clock3,
  Check,
  FileClock,
} from 'lucide-react'
import { day, date, time, money, useData, local, supa } from './api'
import { branchSlug } from './branchSlug'
import { Button, Empty, Find, Form, Heading, Load, Modal, Tag } from './ui'
import { t } from './i18n'
import type { Centre, Overview, Props, EventRow, Run, Input } from './types'

// Sri Lanka Department of Census and Statistics, Census 2024, table 2.4.
// Keep the stored value consistent when users switch languages.
const districts = [
  'Ampara',
  'Anuradhapura',
  'Badulla',
  'Batticaloa',
  'Colombo',
  'Galle',
  'Gampaha',
  'Hambantota',
  'Jaffna',
  'Kalutara',
  'Kandy',
  'Kegalle',
  'Kilinochchi',
  'Kurunegala',
  'Mannar',
  'Matale',
  'Matara',
  'Moneragala',
  'Mullaitivu',
  'Nuwara Eliya',
  'Polonnaruwa',
  'Puttalam',
  'Ratnapura',
  'Trincomalee',
  'Vavuniya',
] as const

function DistrictOptions() {
  return districts.map((district) => (
    <option key={district} value={district}>
      {t(district)}
    </option>
  ))
}

const projectRef =
  !local && import.meta.env.VITE_SUPABASE_URL?.match(/^https:\/\/([a-z0-9-]+)\.supabase\.co\/?$/)?.[1]
const schema = z.object({
  name: z.string().trim().min(2),
  slug: z.string().regex(/^[a-z0-9-]{2,60}$/),
  mode: z.string(),
  org: z.string(),
  district: z.enum(districts),
  address: z.string().min(2),
  hours: z.string().min(1),
  lang: z.string(),
  header: z.string(),
  label: z.string().min(2),
  email: z.string().trim().pipe(z.email()),
})
type Setup = z.infer<typeof schema>
function Wizard({ close, centres, run }: { close: () => void; centres: Centre[]; run: Run }) {
  const taken = useMemo(() => new Set(centres.map((c) => c.slug)), [centres])
  const [draft] = useState<Partial<Setup>>(() => JSON.parse(sessionStorage.getItem('setup') || '{}'))
  const [customSlug, setCustomSlug] = useState(
    () => !!draft.slug && draft.slug !== branchSlug(draft.name ?? '', taken),
  )
  const [step, set] = useState(0),
    [logo, image] = useState(''),
    [issue, warn] = useState('')
  const {
    register,
    setError,
    clearErrors,
    setValue,
    watch,
    trigger,
    handleSubmit,
    formState: { errors },
  } = useForm<Setup>({
    resolver: zodResolver(
      schema.extend({
        slug: schema.shape.slug.refine((value) => !taken.has(value), 'This URL slug is already in use'),
      }),
    ),
    defaultValues: {
      org: '',
      mode: 'Combined',
      lang: 'en',
      hours: '08:00 – 18:00',
      header: 'Thank you for visiting',
      ...draft,
      slug: draft.slug || branchSlug(draft.name ?? '', taken),
    },
  })
  const data = watch()
  function suggestSlug(name: string) {
    setCustomSlug(false)
    setValue('slug', branchSlug(name, taken), { shouldValidate: !!errors.slug })
  }
  const choices = { mode: ['Combined', 'Clinic', 'Pharmacy'], lang: ['en', 'si', 'ta'] }
  function field(name: keyof Setup, label: string) {
    return (
      <label>
        {t(label)}
        {name === 'org' ? (
          <select {...register(name)}>
            <option value="">{t('New organisation')}</option>
            {[...new Map(centres.map((c) => [c.org, c.organisation]))].map(([id, n]) => (
              <option value={id} key={id}>
                {n}
              </option>
            ))}
          </select>
        ) : name === 'district' ? (
          <select {...register(name)} defaultValue="" required aria-invalid={!!errors.district}>
            <option value="" disabled>
              {t('Select district')}
            </option>
            <DistrictOptions />
          </select>
        ) : name === 'mode' || name === 'lang' ? (
          <select {...register(name)}>
            {choices[name].map((v) => (
              <option key={v} value={v}>
                {t(v)}
              </option>
            ))}
          </select>
        ) : name === 'name' ? (
          <input
            {...register('name', {
              onChange: (e) => {
                if (!customSlug) suggestSlug(e.target.value)
              },
            })}
          />
        ) : name === 'slug' ? (
          <input
            autoCapitalize="none"
            spellCheck={false}
            maxLength={60}
            {...register('slug', {
              onChange: (e) => {
                setCustomSlug(!!e.target.value && e.target.value !== branchSlug(data.name ?? '', taken))
              },
            })}
          />
        ) : name === 'email' ? (
          <input
            type="email"
            autoComplete="off"
            aria-invalid={!!errors.email}
            {...register(name, { onChange: () => clearErrors('email') })}
          />
        ) : (
          <input {...register(name)} />
        )}
        {errors[name] && (
          <small role="alert">
            {t(
              name === 'email' && errors.email?.type === 'account'
                ? errors.email.message!
                : name === 'slug' && taken.has(data.slug)
                  ? 'This URL slug is already in use'
                  : 'Check this field',
            )}
          </small>
        )}
      </label>
    )
  }
  const pause = () => {
    const { label, email, ...safe } = data
    sessionStorage.setItem('setup', JSON.stringify(safe))
    close()
  }
  return (
    <Modal title="Add centre" close={close}>
      <div className="row">
        {['Centre', 'Administrator', 'Review'].map((s, i) => (
          <Tag key={s} tone={i <= step ? 'green' : 'gray'}>
            {i + 1}. {t(s)}
          </Tag>
        ))}
      </div>
      <form
        className="form"
        onSubmit={handleSubmit(async (v) => {
          if (step !== 2) return
          const created = await run('create', { ...v, org: v.org || null, logo }, null, (message) => {
            if (message === 'A verified non-owner account is required') {
              set(1)
              setError('email', {
                type: 'account',
                message:
                  'Check that this email is confirmed and belongs to a different account from the Super Admin.',
              })
            }
          })
          if (created) {
            sessionStorage.removeItem('setup')
            close()
          }
        })}
      >
        {step === 0 ? (
          <>
            {field('org', 'Organisation')}
            {field('name', 'Branch name')}
            {field('slug', 'URL slug')}
            <div className="row">
              <small className="break-all">/c/{data.slug}</small>
              {(customSlug || (!data.slug && data.name?.trim())) && (
                <button type="button" className="link" onClick={() => suggestSlug(data.name ?? '')}>
                  {t('Use suggested slug')}
                </button>
              )}
            </div>
            {field('mode', 'Mode')}
            {field('district', 'District')}
            {field('address', 'Address')}
            {field('hours', 'Opening hours')}
            {field('lang', 'Language')}
            {field('header', 'Receipt header')}
            <label>
              {t('Optional PNG logo')}
              <input
                type="file"
                accept="image/png"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (!f) return
                  if (f.size > 64000 || f.type !== 'image/png') {
                    warn('PNG up to 64 KB')
                    return
                  }
                  warn('')
                  const reader = new FileReader()
                  reader.onload = () => image(String(reader.result))
                  reader.readAsDataURL(f)
                }}
              />
            </label>
            {issue}
          </>
        ) : step === 1 ? (
          <>
            {field('label', 'Administrator name')}
            {field('email', 'Verified account email')}
            <p>
              {t('Use a separate account with a confirmed email. Creating a centre does not create a login.')}
              {projectRef && (
                <>
                  {' '}
                  <a
                    className="link"
                    href={`https://supabase.com/dashboard/project/${projectRef}/auth/users`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t('Check or add a user in Supabase')}
                  </a>
                </>
              )}
            </p>
          </>
        ) : (
          <div className="panel">
            {logo && <img width="60" alt="" src={logo} />}
            <h2>{data.name}</h2>
            <p>
              {t(data.mode)} · {t(data.district)}
            </p>
            <p>
              {data.address} · {data.hours}
            </p>
            <p>/c/{data.slug}</p>
            <p>
              {data.label} · {data.email}
            </p>
          </div>
        )}
        <div className="row">
          <Button type="button" variant="outline" onClick={step ? () => set(step - 1) : pause}>
            {t(step ? 'Back' : 'Save draft')}
          </Button>
          {step === 2 ? (
            <Button key="submit">
              <Check size={16} />
              {t('Create centre')}
            </Button>
          ) : (
            <Button
              key="next"
              type="button"
              onClick={async () => {
                if (
                  !(await trigger(
                    step ? ['label', 'email'] : ['name', 'slug', 'address', 'district', 'hours'],
                  ))
                )
                  return
                if (step === 1) {
                  const ownerEmail = local
                    ? 'owner@example.invalid'
                    : (await supa?.auth.getSession())?.data.session?.user.email
                  if (data.email.trim().toLowerCase() === ownerEmail?.toLowerCase()) {
                    setError(
                      'email',
                      {
                        type: 'account',
                        message: 'The Super Admin cannot be a centre administrator. Enter another email.',
                      },
                      { shouldFocus: true },
                    )
                    return
                  }
                }
                set(step + 1)
              }}
            >
              {t('Continue')}
              <ChevronRight size={16} />
            </Button>
          )}
        </div>
      </form>
    </Modal>
  )
}
function Trend({ data }: { data: Overview['trend'] }) {
  const [selected, pick] = useState<number>()
  const max = Math.max(100, ...data.map((d) => d.value)),
    min = Math.min(0, ...data.map((d) => d.value))
  const pts = data.map((d, i) => [(i * 520) / (data.length - 1), 12 + (146 * (max - d.value)) / (max - min)])
  const line = pts
    .map(([x, y], i) => {
      if (!i) return 'M' + x + ' ' + y
      const [a, h] = pts[i - 1]
      return 'C' + (a + 19) + ' ' + h + ' ' + (x - 19) + ' ' + y + ' ' + x + ' ' + y
    })
    .join(' ')
  return (
    <div className="panel trend">
      <div className="row">
        <h2>{t('Net receipts')}</h2>
        <small>{t('Last 14 days')} · LKR</small>
      </div>
      <div className="chart">
        <svg viewBox="0 0 585 191" width="100%" role="img" aria-label="Net receipts by day">
          <defs>
            <linearGradient id="sea" x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="#16b39d" stopOpacity=".26" />
              <stop offset="1" stopColor="#16b39d" stopOpacity=".015" />
            </linearGradient>
          </defs>
          {[0, 1, 2, 3, 4].map((i) => (
            <g key={i}>
              <text x="40" y={16 + 36.5 * i} textAnchor="end">
                {Math.round(max - (i * (max - min)) / 4).toLocaleString('en-US')}
              </text>
              <path d={'M52 ' + (12 + 36.5 * i) + 'h520'} stroke="#dee7ec" strokeDasharray="4 4" />
            </g>
          ))}
          <g transform="translate(52 0)">
            <path fill="url(#sea)" d={line + 'L520 158H0Z'} />
            <path d={line} fill="none" stroke="#008978" strokeWidth="3" />
            {pts.map(([x, y], i) => (
              <g key={i}>
                {(i % 2 === 0 || i === 13) && i !== 12 && (
                  <text x={x} y="182" textAnchor="middle">
                    {new Date(data[i].day).toLocaleDateString('en-GB', {
                      day: 'numeric',
                      month: 'short',
                      timeZone: 'Asia/Colombo',
                    })}
                  </text>
                )}
                <circle
                  cx={x}
                  cy={y}
                  r={i === selected || i === 13 ? 5 : 3}
                  stroke="#008978"
                  strokeWidth="2"
                  fill="white"
                />
                <rect
                  x={x - 14}
                  width="28"
                  height="160"
                  fill="transparent"
                  tabIndex={0}
                  aria-label={data[i].day + ' ' + money(data[i].value)}
                  onFocus={() => pick(i)}
                  onMouseEnter={() => pick(i)}
                  onMouseLeave={() => pick(undefined)}
                  onBlur={() => pick(undefined)}
                />
              </g>
            ))}
          </g>
        </svg>
        {selected !== undefined && (
          <strong className="tooltip">
            {date(data[selected].day)} · LKR {money(data[selected].value)}
          </strong>
        )}
      </div>
    </div>
  )
}
function Events({
  events,
  centres,
  full = false,
}: {
  events: EventRow[]
  centres: Centre[]
  full?: boolean
}) {
  if (!events.length) return <Empty text="No recent activity" />
  return (
    <div className="events">
      {events.map((e) => {
        const Icon =
          e.action === 'session'
            ? ShieldCheck
            : e.action === 'checkout'
              ? ShoppingBag
              : e.action === 'create'
                ? Building2
                : Activity
        return (
          <div className="event" key={e.id}>
            <span
              className={
                'icon ' + (e.result === 'failed' ? 'red' : e.action === 'session' ? 'blue' : 'green')
              }
            >
              <Icon size={16} />
            </span>
            <div className="grow">
              <strong>
                {t(
                  (
                    {
                      session: 'Session checked',
                      create: 'Centre created',
                      overview: 'Viewed overview',
                      audit: 'Viewed audit log',
                      stock: 'Viewed inventory',
                      care: 'Viewed care records',
                      checkout: 'Checkout',
                      logout: 'Signed out',
                    } as Record<string, string>
                  )[e.action] || e.action,
                )}
              </strong>
              <small>
                {t(e.role || 'Unknown')} · {centres.find((c) => c.id === e.branch)?.name || t('Platform')}
              </small>
              {full && (
                <small>
                  {e.actor} · {e.request} · {e.reason} {e.fields?.join(', ')}
                </small>
              )}
            </div>
            <div className="text-right">
              <small>{time(e.at)}</small>
              {full && (
                <>
                  <small>{date(e.at)}</small>
                  <Tag tone={e.result === 'ok' ? 'green' : 'red'}>{e.result}</Tag>
                </>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
function CentreTable({ rows, choose }: { rows: Centre[]; choose: (c: Centre) => void }) {
  return rows.length ? (
    <div className="scroll">
      <table className="centres-table">
        <thead>
          <tr>
            {['Centre', 'Mode', 'Status', 'Staff', 'Visits', 'Sales', 'Net receipts (LKR)', ''].map((s) => (
              <th key={s}>{t(s)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => {
            const Icon = c.mode === 'Pharmacy' ? Pill : c.mode === 'Clinic' ? Stethoscope : Hospital
            return (
              <tr key={c.id}>
                <td>
                  <button className="flex items-center gap-3 text-left" onClick={() => choose(c)}>
                    <span className={'icon ' + (c.mode === 'Pharmacy' ? 'purple' : 'green')}>
                      {c.logo ? <img src={c.logo} alt="" /> : <Icon size={18} />}
                    </span>
                    <span>
                      <strong>{c.name}</strong>
                      <small>{t(c.district)}</small>
                    </span>
                  </button>
                </td>
                <td>{t(c.mode)}</td>
                <td>
                  <Tag tone={c.active ? 'green' : 'red'}>
                    <span className="dot" />
                    {t(c.active ? 'Active' : 'Suspended')}
                  </Tag>
                </td>
                <td data-label={t('Staff')}>{c.staff}</td>
                <td data-label={t('Visits')}>{c.visits}</td>
                <td data-label={t('Sales')}>{c.sales}</td>
                <td data-label={t('Net receipts (LKR)')}>
                  <strong>{money(c.net)}</strong>
                </td>
                <td>
                  <button aria-label={c.name + ' details'} onClick={() => choose(c)}>
                    <ChevronRight size={17} />
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty />
  )
}
export default function Platform({ branch, role, page, run, go }: Props) {
  const owner = role === 'Super Admin',
    b = branch.id || null
  const [add, wizard] = useState(false),
    [district, setDistrict] = useState(''),
    [id, choose] = useState(''),
    [q, search] = useState(''),
    [filter, apply] = useState<Input>({}),
    [from, start] = useState(day()),
    [to, end] = useState(day())
  const overview = useData<Overview>('overview', b, { from, to }),
    audit = useData<EventRow[]>(
      'audit',
      String(filter.centre || b || '') || null,
      filter,
      ['overview', 'audit'].includes(page) || !!id,
    )
  return (
    <Load query={overview}>
      {(data) => {
        const rows = data.centres,
          focus = rows.find((c) => c.id === id),
          total = (key: 'staff' | 'net' | 'sales' | 'visits') => rows.reduce((n, c) => n + c[key], 0)
        const filtered = rows.filter(
          (c) =>
            (!district || c.district === district) &&
            [c.name, c.district, t(c.district), c.slug].join(' ').toLowerCase().includes(q.toLowerCase()) &&
            (!filter.mode || filter.mode === c.mode) &&
            (!filter.active || String(c.active) === filter.active) &&
            (!filter.recent || (c.last_activity && Date.now() - Date.parse(c.last_activity) < 86400000)),
        )
        const stats = [
          {
            label: owner ? 'Total centres' : 'Patient visits',
            value: owner ? rows.length : total('visits'),
            icon: owner ? Building2 : CalendarDays,
            tone: 'green',
          },
          { label: 'Active staff', value: total('staff'), icon: Users, tone: 'blue' },
          { label: 'Completed sales', value: total('sales'), icon: ShoppingBag, tone: 'purple' },
          { label: 'Net receipts (LKR)', value: money(total('net')), icon: Wallet, tone: 'amber' },
        ]
        const range = (
          <div className="range">
            <input
              aria-label="From date"
              type="date"
              value={from}
              max={to}
              onChange={(e) => start(e.target.value)}
            />
            –
            <input
              aria-label="To date"
              type="date"
              value={to}
              min={from}
              onChange={(e) => end(e.target.value)}
            />
          </div>
        )
        const create = owner && (
          <Button onClick={() => wizard(true)}>
            <Plus size={18} />
            {t('Add centre')}
          </Button>
        )
        const view = (c: Centre) => {
          choose(c.id)
          apply({ centre: c.id })
        }
        if (page === 'audit')
          return (
            <>
              <Heading title="Audit log" sub="Latest 250 matching events" />
              <div className="panel">
                <Form
                  fields={[
                    ...(owner
                      ? [
                          [
                            'centre',
                            'Centre',
                            rows.map((c) => [c.id, c.name]),
                            '',
                            true,
                          ] as import('./ui').Field,
                        ]
                      : []),
                    ['action', 'Action', 'text', '', true],
                    ['actor', 'Actor ID', 'text', '', true],
                    ['request', 'Request ID', 'text', '', true],
                    ['result', 'Result', ['ok', 'failed'], '', true],
                    ['from', 'From', 'date', '', true],
                    ['to', 'To', 'date', '', true],
                  ]}
                  submit="Filter"
                  save={async (x) => {
                    apply(x)
                    return false
                  }}
                />
                <Load query={audit}>{(v) => <Events events={v} centres={rows} full />}</Load>
              </div>
            </>
          )
        if (page === 'settings')
          return (
            <>
              <Heading title="Settings" />
              {branch.billing && <BillingSettings branch={branch.id} run={run} />}
              <section className="panel">
                <Form
                  fields={[
                    ['discount', 'Approved discount (%)', 'number', branch.discount],
                    ['tax', 'Tax (%)', 'number', branch.tax],
                    ['warning', 'Expiry days', ['30', '60', '90'], branch.warning],
                    ...(branch.inventory_access
                      ? ([
                          [
                            'sellAdmin',
                            'Allow admin checkout',
                            'checkbox',
                            branch.inventory_access.sellAdmin,
                            true,
                          ],
                          [
                            'sellPharmacy',
                            'Allow pharmacist checkout',
                            'checkbox',
                            branch.inventory_access.sellPharmacy,
                            true,
                          ],
                          [
                            'pricePharmacy',
                            'Allow pharmacist price changes',
                            'checkbox',
                            branch.inventory_access.pricePharmacy,
                            true,
                          ],
                          [
                            'approvePharmacy',
                            'Allow pharmacist approval of other staff counts and adjustments',
                            'checkbox',
                            branch.inventory_access.approvePharmacy,
                            true,
                          ],
                        ] as import('./ui').Field[])
                      : []),
                    ['header', 'Receipt header', 'text', branch.header],
                    ['hours', 'Opening hours', 'text', rows[0]?.hours],
                  ]}
                  save={async (x) => {
                    await run('settings', x)
                  }}
                />
              </section>
            </>
          )
        if (page === 'team')
          return (
            <>
              <Heading title="Team" sub={branch.name} />
              <section className="panel stack">
                <p>
                  {t(
                    'To give staff access to this branch, enter their verified sign-in email and name, select a role and leave Active checked.',
                  )}
                </p>
                <Form
                  fields={[
                    ['email', 'Verified account email', 'email'],
                    ['label', 'Name'],
                    ['role', 'Role', ['Cashier', 'Pharmacist', 'Doctor', 'Receptionist']],
                    ['active', 'Active', 'checkbox', true, true],
                  ]}
                  save={(x) => run('staff', x)}
                  submit="Update staff"
                />
                {data.team.map((m) => (
                  <div key={m.uid} className="event">
                    <Users size={18} />
                    <strong>{m.label}</strong>
                    {t(m.role)} <Tag>{t(m.active ? 'Active' : 'Suspended')}</Tag>
                  </div>
                ))}
              </section>
              {branch.billing && <BillingSettings branch={branch.id} run={run} team />}
            </>
          )
        if (page === 'sites')
          return (
            <>
              <Heading title="Deployments" sub="Deployments and user activity are tracked separately." />
              {rows[0]?.plan && <RegisterControls run={run} />}
              <div className="panel">
                <Form
                  fields={[
                    ['centre', 'Centre', rows.map((c) => [c.id, c.name])],
                    ['host', 'Hostname'],
                    ['enabled', 'Enabled', 'checkbox', true, true],
                  ]}
                  submit="Save hostname"
                  save={(x) => run('site', x, String(x.centre))}
                />
                {rows.map((c) => (
                  <div className="event" key={c.id}>
                    <Globe size={19} />
                    <div>
                      <strong>{c.name}</strong>
                      <small>/c/{c.slug}</small>
                      {c.sites.map((s) => (
                        <p key={s.host}>
                          {s.host} · {t(s.enabled ? 'Enabled' : 'Disabled')} · {s.version || t('Unknown')} ·{' '}
                          {s.seen
                            ? date(s.seen) +
                              ' ' +
                              time(s.seen) +
                              ' · ' +
                              t(Date.now() - Date.parse(s.seen) > 86400000 ? 'Stale' : 'Client reported')
                            : t('No telemetry')}
                        </p>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )
        return (
          <>
            <Heading
              title={page === 'centres' ? 'Centres' : owner ? 'Platform overview' : 'Centre overview'}
              sub={
                page === 'centres'
                  ? 'Manage your clinics and pharmacies.'
                  : owner
                    ? 'Monitor activity across all your centres.'
                    : branch.name
              }
            >
              {range}
              {create}
            </Heading>
            {page === 'overview' && (
              <>
                <div className="stats">
                  {stats.map(({ label, value, icon: Icon, tone }) => (
                    <section key={label} className="panel metric">
                      <span className={'icon ' + tone}>
                        <Icon size={21} />
                      </span>
                      <div>
                        <small>{t(label)}</small>
                        <b>{value}</b>
                      </div>
                    </section>
                  ))}
                </div>
                {!owner && rows[0] && <Breakdown centre={rows[0]} />}
                <div className="analytics">
                  <Trend data={data.trend} />
                  <div className="panel activity">
                    <div className="row">
                      <h2>{t('Recent activity')}</h2>
                      <button className="link" onClick={() => go('audit')}>
                        {t('View all')} <ArrowUpRight size={15} />
                      </button>
                    </div>
                    <Load query={audit}>
                      {(events) => <Events events={events.slice(0, 4)} centres={rows} />}
                    </Load>
                  </div>
                </div>
              </>
            )}
            <section className="panel directory">
              <div className="row">
                <h2>
                  {t(owner ? 'Centre directory' : 'Branch performance')}{' '}
                  <Tag tone="gray">{filtered.length}</Tag>
                </h2>
                {owner && <Find value={q} set={search} placeholder="Search centres" />}
              </div>
              {page === 'centres' && (
                <div className="filters">
                  <select
                    aria-label={t('Filter by district')}
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                  >
                    <option value="">{t('All districts')}</option>
                    <DistrictOptions />
                  </select>
                  <select aria-label="Mode" onChange={(e) => apply({ ...filter, mode: e.target.value })}>
                    <option value="">{t('All modes')}</option>
                    {['Clinic', 'Pharmacy', 'Combined'].map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                  <select aria-label="Status" onChange={(e) => apply({ ...filter, active: e.target.value })}>
                    <option value="">{t('All statuses')}</option>
                    <option value="true">{t('Active')}</option>
                    <option value="false">{t('Suspended')}</option>
                  </select>
                  <label className="check">
                    <input type="checkbox" onChange={(e) => apply({ ...filter, recent: e.target.checked })} />
                    {t('Active in last 24 hours')}
                  </label>
                </div>
              )}
              <CentreTable rows={filtered} choose={view} />
            </section>
            {add && <Wizard close={() => wizard(false)} centres={rows} run={run} />}
            {focus && (
              <Modal
                title={focus.name}
                close={() => {
                  choose('')
                  apply({})
                }}
              >
                <p>
                  {focus.organisation} · {t(focus.district)} · {t(focus.mode)}
                </p>
                <div className="row">
                  <Tag tone="gray">
                    {rows.filter((c) => c.org === focus.org).length} {t('Branches')}
                  </Tag>
                  <Tag tone="amber">
                    {focus.low} {t('Low stock')}
                  </Tag>
                  <Tag tone="red">
                    {focus.expiring} {t('Expiry alerts')}
                  </Tag>
                  <Tag tone="gray">
                    {focus.failures} {t('Failed operations')}
                  </Tag>
                </div>
                <p>
                  <Clock3 size={14} className="inline" /> {t('Last activity')} ·{' '}
                  {focus.last_activity
                    ? date(focus.last_activity) + ' ' + time(focus.last_activity)
                    : t('Unknown')}
                </p>
                <Breakdown centre={focus} />
                {owner && (
                  <>
                    {focus.plan && <Plan centre={focus} run={run} />}
                    <Form
                      fields={[
                        [
                          'reason',
                          'Reason',
                          focus.active ? ['Maintenance', 'Security review', 'Owner request'] : ['Restored'],
                        ],
                        ['confirm', 'Confirm change', 'checkbox'],
                      ]}
                      submit={focus.active ? 'Suspend centre' : 'Restore centre'}
                      save={(x) => run('status', { ...x, active: !focus.active }, focus.id)}
                    />
                    <Form
                      fields={[
                        ['email', 'Verified account email', 'email'],
                        ['label', 'Name'],
                      ]}
                      save={(x) => run('appoint', x, focus.id)}
                      submit="Appoint administrator"
                    />
                  </>
                )}
                <h2>
                  <FileClock className="inline" size={18} /> {t('Recent activity')}
                </h2>
                <Load query={audit}>{(v) => <Events events={v.slice(0, 5)} centres={rows} />}</Load>
              </Modal>
            )}
          </>
        )
      }}
    </Load>
  )
}
