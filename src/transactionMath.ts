import type { Sale, Entry } from './types'

export type Transaction = Sale & {
  history: (Entry & { quantities?: number[]; decided?: string })[]
  handover?: string
  waiting: boolean
  status: string
  payment: string
  refund_rejections?: { at: string; reason?: string; requested_at?: string }[]
  refund_reason?: string
  requested_at?: string
  refunded: number
}

export type ShiftSummary = {
  id: string
  actor: string
  opened: string
  closed: string
  float: number
  sales: number
  received: number
  withdrawals: number
  expenses: number
  refunds: number
  expected: number
  counted: number | null
  pending: number
}
export type Series = Record<string, number>
export type Charts = {
  daily: Series
  hourly: Series
  methods: Series
  staff?: Series
  products: Series
  average: number
  refunds: number
  refundCount: number
}
export type ReceiptPage = {
  receipts_version: number
  count?: number
  hasMore?: boolean
  sales: Transaction[]
  logo?: string
  staff?: Record<string, string>
  canSell: boolean
  openShift: boolean
  today?: {
    d: string
    receipts: number
    gross: number
    previous: number
    refunds: number
    pending: number
    tenders: Series
  }
  charts?: Charts
}
export const ranges = ['Today', 'Yesterday', 'Last 7 days', 'This month', 'All dates', 'Custom range']
export function period(preset: string, today: string, from: string, to: string) {
  const before = (days: number) =>
    new Date(Date.parse(today + 'T00:00:00Z') - days * 86400000).toISOString().slice(0, 10)
  switch (preset) {
    case 'Today':
      return { from: today, to: today }
    case 'Yesterday':
      return { from: before(1), to: before(1) }
    case 'Last 7 days':
      return { from: before(6), to: today }
    case 'Last 30 days':
      return { from: before(29), to: today }
    case 'Previous month': {
      const to = before(Number(today.slice(-2)))
      return { from: to.slice(0, 8) + '01', to }
    }
    case 'This month':
      return { from: today.slice(0, 8) + '01', to: today }
    case 'Custom range':
      return { from, to }
    default:
      return { from: '', to: '' }
  }
}
export const cents = (v: number) => Math.round(v * 100)
export const shiftLabels = [
  'Opening cash',
  'Cash sales',
  'Cash received',
  'Withdrawal',
  'Expense',
  'Refunds',
  'Expected cash',
  'Cash counted',
  'Variance',
  'Pending',
]
export const shiftValues = (s: ShiftSummary) => [
  s.float,
  s.sales,
  s.received,
  s.withdrawals,
  s.expenses,
  s.refunds,
  s.expected,
  s.counted,
  s.counted === null ? null : (cents(s.counted) - cents(s.expected)) / 100,
  s.pending,
]

export function previousUnits(s: Transaction) {
  return s.lines.map((_, i) =>
    s.history.reduce((n, j) => n + (j.accepted ? Number(j.quantities?.[i] || 0) : 0), 0),
  )
}
// Round cumulative boundaries, not individual units. This mirrors clinic.billing.
export function partialAmount(s: Transaction, qty: number[]) {
  const base = BigInt(cents(s.total) - cents(s.tax || 0))
  if (base <= 0n) return 0
  const used = previousUnits(s)
  let offset = 0n,
    amount = 0n
  s.lines.forEach((l, i) => {
    const count = BigInt(l.qty)
    const weight = BigInt(cents(l.price)) * count - BigInt(cents(l.discountAmount || 0))
    const boundary = (n: number) =>
      (2n * BigInt(cents(s.total)) * (offset * count + weight * BigInt(n)) + base * count) /
      (2n * base * count)
    amount += boundary(used[i] + qty[i]) - boundary(used[i])
    offset += weight
  })
  return Number(amount) / 100
}
