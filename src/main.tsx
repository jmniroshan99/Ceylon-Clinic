import { createRoot } from 'react-dom/client'
import { useState, useEffect, lazy, Suspense, useRef } from 'react'
import { BrowserRouter, useLocation, useNavigate } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import {
  Activity,
  Building2,
  ClipboardList,
  ChartNoAxesCombined,
  FileClock,
  Globe,
  LayoutDashboard,
  LogOut,
  Menu,
  PackageOpen,
  ShoppingCart,
  UserRound,
  Users,
  Settings,
  WifiOff,
  ShieldCheck,
  CalendarDays,
  Pill,
  ChevronRight,
  ChevronsUpDown,
  CircleHelp,
  X,
  ChevronDown,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { staffPending } from './staffLogin'
import { Auth, accounts } from './Auth'
import { Brand, Language, Button, Modal } from './ui'
import { t } from './i18n'
import { CatalogueBranch, invalidateAfter, BusinessError, client, local, partition, rpc, supa } from './api'
import type { Session, Run, Props, Branch, Role, Input } from './types'

import '@fontsource-variable/inter/standard.css'
import '@fontsource-variable/noto-sans-sinhala'
import '@fontsource-variable/noto-sans-tamil'
import './style.css'
import { PageBoundary, Skeleton } from './PageBoundary'
const Activation = lazy(() => import('./Activation'))
const Audit = lazy(() => import('./Audit'))
const Team = lazy(() => import('./Team'))
const Health = lazy(() => import('./Health'))
const Platform = lazy(() => import('./Platform')),
  Trade = lazy(() => import('./Trade')),
  Care = lazy(() => import('./Care')),
  Reports = lazy(() => import('./Reports'))
const menu = {
  health: ['System Health', Activity],
  overview: ['Overview', LayoutDashboard],
  centres: ['Centres', Building2],
  sites: ['Deployments', Globe],
  audit: ['Audit & performance', FileClock],
  team: ['Team', Users],
  administrators: ['Administrators', Users],
  settings: ['Settings', Settings],
  reports: ['Reports', ChartNoAxesCombined],
  pos: ['Point of sale', ShoppingCart],
  sales: ['Receipts', ClipboardList],
  stock: ['Inventory', PackageOpen],
  orders: ['Purchasing', ClipboardList],
  queue: ['Appointments', CalendarDays],
  patients: ['Patients', Users],
  doctor: ['Consultations', Activity],
  dispense: ['Prescriptions', Pill],
  patient: ['My health', UserRound],
} as const
type Page = keyof typeof menu
const navigation: Record<Role, Page[]> = {
  'Super Admin': ['overview', 'centres', 'administrators', 'stock', 'sites', 'audit', 'health'],
  Admin: ['overview', 'team', 'stock', 'orders', 'sales', 'reports', 'audit', 'settings'],
  Pharmacist: ['dispense', 'stock', 'orders'],
  Cashier: ['pos', 'sales'],
  Doctor: ['doctor'],
  Receptionist: ['queue', 'patients'],
  Patient: ['patient'],
}
const platform: Branch = {
  id: '',
  org: '',
  slug: '',
  name: 'All centres',
  label: 'Platform owner',
  role: 'Super Admin',
  mode: '',
  header: '',
  warning: 60,
  tax: 0,
  discount: 0,
}
function branchFor(session: Session, slug: string) {
  if (session.owner) return platform
  return (
    session.branches.find((d) => d.slug === slug) ??
    session.branches.find((d) => d.slug === 'lotus') ??
    session.branches[0]
  )
}
function App() {
  useTranslation()
  useEffect(() => {
    const launch = document.getElementById('launch')
    if (!launch) return
    launch.querySelector('.launch-label span')!.textContent = t('Loading')
    const dismiss = () => {
      launch.remove()
      document.getElementById('root')!.inert = false
    }
    // Start fading as soon as React is ready. The CSS animation is only a fallback.
    document.getElementById('root')!.inert = false
    launch.style.pointerEvents = 'none'
    if (!launch.getAnimations().length || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      dismiss()
      return
    }
    const exit = launch.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' })
    void exit.finished.then(dismiss, dismiss)
    return () => exit.cancel()
  }, [])
  const { pathname } = useLocation(),
    navigate = useNavigate()
  const [, root, slug = '', path] = pathname.split('/')
  const [session, setSession] = useState<Session>(),
    [user, setUser] = useState('owner'),
    [open, drawer] = useState(false),
    [help, showHelp] = useState(false),
    [notice, setNotice] = useState(''),
    [online, network] = useState(navigator.onLine),
    [busy, setBusy] = useState(false)
  const [picking, pick] = useState(false),
    [accessReason, explain] = useState('')
  const active = useRef(false),
    epoch = useRef(0)
  const menuToggle = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const media = window.matchMedia('(max-width: 980px)')
    const closeOnDesktop = () => {
      if (!media.matches) drawer(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) drawer(false)
    }
    document.querySelector<HTMLButtonElement>('aside button[aria-current]')?.focus()
    media.addEventListener('change', closeOnDesktop)
    window.addEventListener('keydown', escape)
    return () => {
      media.removeEventListener('change', closeOnDesktop)
      window.removeEventListener('keydown', escape)
      if (media.matches) menuToggle.current?.focus({ preventScroll: true })
    }
  }, [open])
  const branch = session && branchFor(session, root === 'c' ? slug : '')
  const role = branch?.role ?? 'Patient'
  const pages = navigation[role].filter((p) => branch?.mode !== 'Clinic' || !['stock', 'orders'].includes(p))
  if (role === 'Receptionist' && branch?.take_payment && branch.mode !== 'Pharmacy')
    pages.push('pos', 'sales')
  if (role === 'Admin' && branch?.inventory_access?.sellAdmin) pages.push('pos')
  if (role === 'Pharmacist' && branch?.inventory_access?.sellPharmacy) pages.push('pos', 'sales')
  const requested = (session?.owner ? slug : root === 'c' && branch?.slug === slug ? path : '') as Page
  const page = pages.includes(requested) ? requested : pages[0]
  const base = branch?.id ? '/c/' + branch.slug : '/platform'
  // Membership can change while the user waits on a platform or branch URL.
  useEffect(() => {
    if (!session || !branch || (picking && session.branches.length > 1)) return
    if (session.owner) {
      if (root !== 'platform') navigate('/platform', { replace: true })
    } else if (root !== 'c' || branch.slug !== slug || (path || 'overview') !== page) {
      navigate(base + '/' + page, { replace: true })
    }
  }, [session, branch, root, slug, path, page, base, navigate, picking])
  function go(p: string) {
    drawer(false)
    navigate(base + (p === 'overview' ? '' : '/' + p))
  }
  async function login(name?: string, claimed?: { reason?: string }) {
    if (local) await rpc('login', null, { name })
    const claim = claimed ?? (await rpc<{ reason?: string }>('staff', null, { action: 'claim' }))
    const data = await rpc<Session>('session')
    const next = branchFor(data, root === 'c' ? slug : '')
    const account = local ? name : !next ? (await supa?.auth.getSession())?.data.session?.user.email : ''
    partition(data.uid, next ? next.id + ':' + next.role : 'platform')
    setUser(account || '')
    setSession(data)
    pick(
      !local &&
        !data.owner &&
        data.branches.length > 1 &&
        !data.branches.some((d) => root === 'c' && slug === d.slug),
    )
    explain(claim.reason || '')
    setNotice('')
  }
  async function retryAccess() {
    if (active.current || !session) return
    const current = epoch.current
    active.current = true
    setBusy(true)
    setNotice('')
    try {
      const fresh = await rpc<Session>('session')
      if (current !== epoch.current) return
      if (fresh.uid !== session.uid) {
        signOut()
        return
      }
      const next = branchFor(fresh, root === 'c' ? slug : '')
      if (!next) {
        setNotice('No active assignment found yet.')
        return
      }
      partition(fresh.uid, next.id + ':' + next.role)
      setSession(fresh)
    } catch (err) {
      if (current === epoch.current) setNotice((err as Error).message)
    } finally {
      active.current = false
      setBusy(false)
    }
  }
  function signOut() {
    epoch.current++
    void rpc('logout').catch(() => {})
    void supa?.auth.signOut({ scope: 'local' })
    sessionStorage.removeItem('setup')
    partition('', '')
    pick(false)
    explain('')
    setSession(undefined)
    setUser('')
    drawer(false)
    showHelp(false)
    setNotice('')
  }
  useEffect(() => {
    if (local && (pathname === '/' || root === 'platform')) login('owner').catch((e) => setNotice(e.message))
    const check = () => network(navigator.onLine)
    window.addEventListener('online', check)
    window.addEventListener('offline', check)
    return () => {
      window.removeEventListener('online', check)
      window.removeEventListener('offline', check)
    }
  }, [])
  useEffect(() => {
    if (!session) return
    let timer: number
    function reset() {
      clearTimeout(timer)
      timer = window.setTimeout(signOut, 600000)
    }
    reset()
    window.addEventListener('pointerdown', reset)
    window.addEventListener('keydown', reset)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pointerdown', reset)
      window.removeEventListener('keydown', reset)
    }
  }, [session])
  useEffect(() => {
    if (!session) return
    const checkEpoch = epoch.current
    let live = true
    const timer = setInterval(async () => {
      try {
        const fresh = await rpc<Session>('session')
        if (!live || checkEpoch !== epoch.current) return
        if (JSON.stringify(fresh) !== JSON.stringify(session)) {
          partition(fresh.uid, JSON.stringify(fresh.branches.map((v) => [v.id, v.role])))
          setNotice('')
          setSession(fresh)
        }
      } catch {
        if (live && epoch.current === checkEpoch) signOut()
      }
    }, 120000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [session, branch?.id, root, slug])
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => setNotice(''), 5000)
      return () => clearTimeout(timer)
    }
  }, [notice])
  const run: Run = async <T,>(
    op: string,
    x: Input = {},
    b: string | null = branch?.id || null,
    reject?: (message: string) => void,
  ) => {
    if (active.current || !navigator.onLine) {
      setNotice('Check connection and retry')
      return
    }
    const current = epoch.current
    try {
      active.current = true
      setBusy(true)
      setNotice('')
      const result = await rpc<T>(op, b, x)
      if (epoch.current !== current) return
      if (!['print', 'export', 'search', 'invoice_file', 'platform_stock'].includes(op)) {
        if (op === 'settings' || op === 'permissions') {
          const fresh = await rpc<Session>('session')
          if (epoch.current !== current) return
          if (JSON.stringify(fresh) !== JSON.stringify(session))
            partition(fresh.uid, JSON.stringify(fresh.branches.map((v) => [v.id, v.role])))
          setSession(fresh)
        }
        if (op === 'checkout' || (op === 'staff' && x.action === 'add')) void invalidateAfter(op, b)
        else await invalidateAfter(op, b)
        const delivery = (result as { delivery?: string })?.delivery
        setNotice(
          delivery === 'pending-setup'
            ? op === 'staff'
              ? ''
              : staffPending
            : delivery === 'temporary' || delivery === 'issue-failed'
              ? ''
              : delivery === 'retry'
                ? 'Saved. Email delivery failed. Resend from the directory.'
                : (result as { delivery?: string })?.delivery === 'sent'
                  ? 'Email sent'
                  : (result as { delivery?: string })?.delivery === 'signin'
                    ? 'Account verified. Ask them to sign in.'
                    : local &&
                        ['invite', 'recover'].includes((result as { delivery?: string })?.delivery || '')
                      ? 'Saved in demo. No email sent.'
                      : op === 'refund' || (op === 'cash_entry' && x.kind === 'Partial refund')
                        ? 'Sent to centre admin'
                        : 'Saved',
        )
      }
      return result
    } catch (e) {
      if (e instanceof BusinessError || op === 'staff' || op === 'create') reject?.((e as Error).message)
      if (epoch.current === current && !(reject && op === 'staff')) setNotice((e as Error).message)
    } finally {
      active.current = false
      setBusy(false)
    }
  }
  if (!local && pathname === '/activate')
    return (
      <Suspense fallback={<Skeleton />}>
        <Activation />
      </Suspense>
    )
  if (!session)
    return (
      <>
        <Auth login={login} slug={root === 'c' ? slug : ''} />
        {notice && <p className="toast">{t(notice)}</p>}
      </>
    )
  if (picking && session.branches.length > 1)
    return (
      <div className="auth">
        <section className="panel stack">
          <div className="row">
            <Brand />
            <Language />
          </div>
          <h1>{t('Select a centre')}</h1>
          {session.branches.map((d) => (
            <Button
              variant="outline"
              key={d.id}
              onClick={() => {
                partition(session.uid, d.id + ':' + d.role)
                navigate('/c/' + d.slug, { replace: true })
                pick(false)
              }}
            >
              {d.name} · {t(d.role)}
            </Button>
          ))}
          <Button variant="ghost" onClick={signOut}>
            {t('Sign out')}
          </Button>
        </section>
      </div>
    )
  if (!branch)
    return (
      <div className="auth">
        <section className="panel">
          <div className="row">
            <Brand />
            <Language />
          </div>
          <h2>{t(accessReason || 'No active branch')}</h2>
          <p>
            {t('Signed in as')} <strong>{local ? accounts[user] : user}</strong>
          </p>
          <div className="medicine-note">
            {t('Ask your centre administrator to check your membership in Team, then check access again.')}
          </div>
          <Button disabled={busy} onClick={retryAccess}>
            {t(busy ? 'Loading' : 'Check access again')}
          </Button>
          {notice && <div role="status">{t(notice)}</div>}
          <Button variant="outline" onClick={signOut}>
            {t('Sign out')}
          </Button>
        </section>
      </div>
    )
  const props: Props = { branch, role, session, page, run, go }
  const Component =
    page === 'audit'
      ? Audit
      : page === 'team' || page === 'administrators'
        ? Team
        : page === 'health'
          ? Health
          : ['pos', 'stock', 'orders', 'sales'].includes(page)
            ? Trade
            : page === 'reports'
              ? Reports
              : ['patient', 'queue', 'patients', 'dispense', 'doctor'].includes(page)
                ? Care
                : Platform
  return (
    <div className="shell">
      {open && <button aria-label="Close menu" className="shade" onClick={() => drawer(false)} />}
      <aside id="workspace-menu" className={open ? 'visible' : ''}>
        <Brand />
        <div className="context">
          <span className="avatar">
            <ShieldCheck size={19} />
          </span>
          <div>
            <strong>{t(role)}</strong>
            <small>{branch.name}</small>
          </div>
          {session.branches.length > 1 && (
            <>
              <ChevronsUpDown size={16} />
              <select
                aria-label="Branch"
                value={branch.slug}
                onChange={(e) => {
                  epoch.current++
                  partition(session.uid, e.target.value + ':' + branchFor(session, e.target.value)?.role)
                  drawer(false)
                  navigate('/c/' + e.target.value)
                }}
              >
                {session.branches.map((d) => (
                  <option key={d.id} value={d.slug}>
                    {d.name}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
        <nav>
          <small>{t('Workspace')}</small>
          {pages.map((p) => {
            const [label, Icon] = menu[p]
            return (
              <button key={p} aria-current={page === p ? 'page' : undefined} onClick={() => go(p)}>
                <Icon size={19} />
                {t(label)}
              </button>
            )
          })}
        </nav>
        <div className="sideBottom">
          {local && (
            <label className="pilot">
              <span className="flex items-center gap-2">
                <span className="dot" />
                {t('Synthetic data only')}
              </span>
              <span className="row">
                {t('Switch role')}
                <ChevronDown size={15} />
              </span>
              <select
                aria-label="Pilot account"
                value={user}
                onChange={async (e) => {
                  const name = e.target.value
                  signOut()
                  try {
                    await login(name)
                  } catch (e) {
                    setNotice((e as Error).message)
                  }
                }}
              >
                {Object.entries(accounts).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button onClick={() => showHelp(true)}>
            <CircleHelp size={18} />
            {t('Help & shortcuts')}
          </button>
          <div className="identity">
            <span className="avatar">
              {branch.label
                .split(' ')
                .map((w) => w[0])
                .join('')
                .slice(0, 2)
                .toUpperCase()}
            </span>
            <div>
              <strong>{branch.label}</strong>
              <small>{t(role)}</small>
            </div>
            <button title={t('Sign out')} aria-label={t('Sign out')} onClick={signOut}>
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>
      <div className="workspace" inert={open}>
        <header>
          <button
            ref={menuToggle}
            className="hamb"
            aria-controls="workspace-menu"
            aria-expanded={open}
            onClick={() => drawer(true)}
            aria-label="Menu"
          >
            <Menu />
          </button>
          <div className="crumb">
            <span>{t(branch.id ? branch.name : 'Platform')}</span>
            <ChevronRight size={14} />
            {t(menu[page][0])}
          </div>
          <div className="tools">
            <Language />
            <span className="divider" />
            <span className="connection">
              {online ? <span className="dot" /> : <WifiOff size={16} />}
              {t(online ? 'Online' : 'Offline')}
            </span>
          </div>
        </header>
        <main key={session.uid + branch.id + page}>
          {!online && (
            <div role="alert" className="notice">
              {t('Offline')}
            </div>
          )}
          <CatalogueBranch.Provider value={branch.id || null}>
            <PageBoundary key={session.uid + branch.id + role + page}>
              <Suspense fallback={<Skeleton />}>
                <Component {...props} />
              </Suspense>
            </PageBoundary>
          </CatalogueBranch.Provider>
        </main>
      </div>
      {busy && <div className="progress" />}
      {notice && (
        <button className="toast" role="status" onClick={() => setNotice('')}>
          {t(notice)} <X size={15} />
        </button>
      )}
      {help && (
        <Modal title="Help & shortcuts" close={() => showHelp(false)}>
          <p>
            {t(
              'Use the workspace menu for your role. Check the branch before saving. Sessions lock after 10 minutes of inactivity.',
            )}
          </p>
          <p>
            {t(
              'At checkout use F2 to search, Enter to scan, and F8 to review payment. Select Print receipt to print.',
            )}
          </p>
          {page === 'pos' && (
            <p>
              F4 · {t('Hold bill')} / F6 · {t('Customer')} / F9 · {t('Payment')} / F10 · {t('Print receipt')}
            </p>
          )}
          <p>{t('Use synthetic data only. For access or recovery, contact your centre administrator.')}</p>
        </Modal>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </QueryClientProvider>,
)
