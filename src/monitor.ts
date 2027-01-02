import { date, day, money, time } from './api'
import { t } from './i18n'
export type Site = {
  id: string
  name: string
  mode: string
  district: string
  organisation: string
  active: boolean
}
export type Facts = Record<string, number>
export type Centre = Site &
  Facts & { policy: Facts; logo: string | null; admins: string | null; last_activity: string | null }
export type Summary = {
  centres: Centre[]
  daily: { dt: string; net: number; refunds: number }[]
  payments: Facts
  hours: Facts
  products: Product[]
  slow: Product[]
}
export type Product = { name: string; units: number }
export type Worker = Facts & {
  employee: string
  code: string
  role: string
  centre: string
  last_login: string
  last_activity: string
  opened: string
  closed: string
}
export type Event = {
  id: string
  at: string
  action: string
  result: string
  actor: string
  role: string
  request: string
  employee: string
  code: string
  category: string
  branch: string
  reason: string
  changes: string[]
  invoice: number
  amount: number
  payment: string
  operation: string
  approval: string
  stock_delta?: { item_no: string; before_qty: number; after_qty: number; qty: number }
}
export type Review = {
  kind: string
  branch: string
  decision: string
  at: string
  note: string
  reviewer: string
}
export type Period = { from: string; to: string }
export type Table = { title: string; rows: (string | number)[][] }
export const stamp = (s: string | null) => (s ? date(s) + ' · ' + time(s) : '—')
export const sum = (rows: Facts[], key: string) => rows.reduce((n, row) => n + Number(row[key] || 0), 0)
export const growth = (net: number, previous: number) =>
  previous > 0 ? (100 * (net - previous)) / previous : null
export const percent = (n: number | null) => (n == null ? '—' : (n > 0 ? '+' : '') + n.toFixed(1) + '%')
export function shift(d: string, n: number) {
  return new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10)
}
export const days = ({ from, to }: Period) => 1 + (Date.parse(to) - Date.parse(from)) / 86400000
export function ranges(now = day()): Record<string, Period> {
  const month = now.slice(0, 8) + '01',
    before = shift(month, -1)
  return {
    Today: { from: now, to: now },
    Yesterday: { from: shift(now, -1), to: shift(now, -1) },
    'Last 7 days': { from: shift(now, -6), to: now },
    'Last 30 days': { from: shift(now, -29), to: now },
    'This week': { from: shift(now, -((new Date(now).getUTCDay() + 6) % 7)), to: now },
    'This month': { from: month, to: now },
    'Last month': { from: before.slice(0, 8) + '01', to: before },
    'This year': { from: now.slice(0, 4) + '-01-01', to: now },
  }
}
export const thresholds: Record<string, string> = {
  failures: 'Failed actions',
  decline: 'Sales decline %',
  refunds: 'Refund rate %',
  discount: 'Discount rate %',
  hours: 'Open shift hours',
  variance: 'Cash difference (LKR)',
  adjustment: 'Stock adjustment units',
}
export const fields: Record<string, string> = {
  gross: 'Gross sales',
  bills: 'Bills',
  net: 'Net sales',
  refunds: 'Refunds',
  returned: 'Refund count',
  average: 'Average bill',
  discount: 'Discounts',
  expenses: 'Expenses',
  collected: 'Credit collected',
  outstanding: 'Outstanding credit',
  variance: 'Cash difference',
  cogs: 'Cost of goods sold',
  profit: 'Estimated gross profit',
  margin: 'Profit margin',
  staff: 'Total staff',
  enabled: 'Enabled staff',
  working: 'Active staff',
  failures: 'Failed actions',
  items: 'Total products',
  units: 'Available units',
  purchase: 'Purchase value',
  retail: 'Retail value',
  low: 'Low stock',
  empty_stock: 'Out of stock',
  expired: 'Expired batches',
  d30: 'Within 30 days',
  d60: 'Within 60 days',
  d90: 'Within 90 days',
  received: 'Units received',
  adjustments: 'Stock adjustments',
  damaged: 'Damaged units',
  supplier_returns: 'Returned to supplier',
  transferred: 'Transfer units',
  visits: 'Appointments',
  completed: 'Completed',
  cancelled: 'Cancelled',
  registrations: 'Patient registrations',
  returning_patients: 'Returning patients',
  services: 'Service line value',
}
export const columns: Record<string, string> = {
  name: 'Centre',
  district: 'District',
  admins: 'Administrator',
  gross: 'Gross sales',
  bills: 'Bills',
  refunds: 'Refunds',
  net: 'Net sales',
  growth: 'Growth',
  active: 'Status',
  rate: 'Refund rate',
  last_activity: 'Last activity',
  ...Object.fromEntries(
    Object.entries(fields).filter(([k]) => !['gross', 'bills', 'refunds', 'net'].includes(k)),
  ),
}
const cashFields =
  'gross refunds net average discount expenses collected outstanding variance cogs profit purchase retail services'.split(
    ' ',
  )
export function metric(c: Centre, k: string): string | number {
  switch (k) {
    case 'name':
    case 'district':
    case 'admins':
      return c[k] || '—'
    case 'active':
      return t(c.active ? 'Active' : 'Suspended')
    case 'last_activity':
      return stamp(c.last_activity)
    case 'growth':
      return percent(growth(c.net, c.previous))
    case 'margin':
      return c.net > 0 && c.profit != null ? ((100 * c.profit) / c.net).toFixed(1) + '%' : '—'
    case 'rate':
      return c.gross ? ((100 * (c.refunds || 0)) / c.gross).toFixed(1) + '%' : '—'
    case 'average':
      return c.bills ? money(c.gross / c.bills) : '—'
    case 'cogs':
    case 'profit':
    case 'variance':
      if (c[k] == null) return '—'
  }
  return cashFields.includes(k) ? money(c[k] || 0) : c[k] || 0
}
export function warnings(c: Centre) {
  const p = c.policy
  const all: [string, string, boolean, boolean][] = [
    ['denied', 'Access denied', c.denied > 0, true],
    ['failures', 'Repeated failed actions', c.failures >= p.failures, true],
    ['expiry_attempts', 'Expiry-related checkout failure', c.expiry_attempts > 0, true],
    ['variance', 'Cash difference', c.discrepancy > p.variance, true],
    ['adjustment', 'Large stock adjustment', c.adjustment >= p.adjustment, true],
    ['refunds', 'High refund rate', c.gross > 0 && (100 * c.refunds) / c.gross >= p.refunds, true],
    [
      'discount',
      'High discount rate',
      c.gross > 0 && (100 * c.discount) / (c.gross + c.discount) >= p.discount,
      true,
    ],
    ['admin', 'No active administrator', !c.admins, true],
    ['decline', 'Sales decline', (growth(c.net, c.previous) ?? 0) <= -p.decline, false],
    ['hours', 'Long open shift', c.open_hours >= p.hours, false],
    ['pending', 'Pending refunds', c.pending > 0, false],
    ['low', 'Low stock', c.low > 0, false],
    ['expired', 'Expired batches', c.expired > 0, false],
    ['due', 'Expiring within 30 days', c.d30 > 0, false],
    [
      'inactive',
      'No recorded business activity',
      c.active && !c.last_activity && !c.bills && !c.visits,
      false,
    ],
  ]
  return all.filter((a) => a[2]).map(([kind, label, , critical]) => ({ kind, label, critical, centre: c }))
}
export function actionName(e: Event) {
  const names: Record<string, string> = {
    checkout: 'Sale completed',
    hold_bill: 'Bill held',
    cancel_bill: 'Bill cancelled',
    refund: 'Refund requested',
    reverse: 'Refund approved',
    receive: 'Stock received',
    adjust: 'Stock adjusted',
    transfer: 'Stock transferred',
    shift: 'Shift opened',
    close: 'Shift closed',
    decide_cash: 'Journal decision',
    cash_entry: 'Cash journal entry',
    session: 'Session checked',
    overview: 'Viewed overview',
    audit: 'Viewed audit log',
    export: 'Export requested',
    print: 'Print requested',
    staff: 'Staff request',
    permissions: 'Staff permissions',
    approve_document: 'Document approved',
    register: 'Patient registration',
    logout: 'Sign out',
  }
  return e.result === 'failed'
    ? t('Failed') + ' · ' + t(e.action.replaceAll('_', ' '))
    : t(names[e.action] || e.action.replaceAll('_', ' '))
}
