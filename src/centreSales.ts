import { cents } from './transactionMath'

export type ReportData = Record<string, Record<string, unknown>[] | null>
export const groups = ['Daily', 'Weekly', 'Monthly', 'Cashier'] as const
export type Group = (typeof groups)[number]
export type SalesLine = { label: string; bills: number; gross: number; refunds: number; net: number }
export const emptyTotals = { bills: 0, gross: 0, refunds: 0, net: 0 }

// Revenue contains the same sales at three granularities. Sum just one series.
// Monetary values remain integer cents until formatting or export.
export function centreSales(data: ReportData, group: Group) {
  const period = { Daily: 'day', Weekly: 'week', Monthly: 'month', Cashier: '' }[group]
  const source = period
    ? (data.Revenue ?? []).filter((row) => row.Period === period)
    : (data['Cashier performance'] ?? [])
  const lines: SalesLine[] = source.map((row) => {
    const gross = cents(Number(row.Total)),
      refunds = cents(Number(row.Refunded))
    return {
      label: String(period ? row.Date : row.Cashier),
      bills: Number(row.Receipts),
      gross,
      refunds,
      net: gross - refunds,
    }
  })
  if (!period) lines.sort((a, b) => b.net - a.net)
  const summary = data.Summary?.[0]
  const gross = cents(Number(summary?.Total ?? 0)),
    refunds = cents(Number(summary?.Refunded ?? 0))
  const totals = summary
    ? { gross, refunds, net: gross - refunds, bills: Number(summary.Receipts) }
    : lines.reduce(
        (a, v) => ({
          bills: a.bills + v.bills,
          gross: a.gross + v.gross,
          refunds: a.refunds + v.refunds,
          net: a.net + v.net,
        }),
        emptyTotals,
      )
  return { lines, totals }
}

// Clip the first and last week/month to the requested Colombo dates.
export function intervalLabel(start: string, group: Group, from: string, to: string) {
  if (group === 'Cashier') return start
  if (group === 'Daily') return start
  const end = new Date(start + 'T00:00:00Z')
  if (group === 'Weekly') end.setUTCDate(end.getUTCDate() + 6)
  else end.setUTCMonth(end.getUTCMonth() + 1, 0)
  const last = end.toISOString().slice(0, 10)
  const a = start < from ? from : start,
    b = last > to ? to : last
  return a === b ? a : a + ' – ' + b
}
