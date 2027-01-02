import { period } from '../src/transactionMath'
import { expect, it } from 'vitest'
import { centreSales, intervalLabel } from '../src/centreSales'

it('counts billed sales once regardless of the selected breakdown and preserves cents', () => {
  const billed = { Total: 20.15, Refunded: 2.1, Receipts: 2 }
  const later = { Total: 0, Refunded: 4.43, Receipts: 0 }
  const combined = { ...billed, Refunded: 6.53 }
  const data = {
    Revenue: [
      { Period: 'day', Date: '2026-12-15', ...later },
      { Period: 'day', Date: '2026-12-14', ...billed },
      { Period: 'week', Date: '2026-12-14', ...combined },
      { Period: 'month', Date: '2026-12-01', ...combined },
    ],
    'Cashier performance': [
      { Cashier: 'A', ...later },
      { Cashier: 'B', ...billed },
    ],
  }
  for (const group of ['Daily', 'Weekly', 'Monthly', 'Cashier'] as const) {
    expect(centreSales(data, group).totals).toEqual({ bills: 2, gross: 2015, refunds: 653, net: 1362 })
  }
  expect(centreSales(data, 'Daily').lines[0].net).toBe(-443)
  expect(centreSales(data, 'Cashier').lines.map((row) => row.label)).toEqual(['B', 'A'])
})
it('handles empty report periods', () => {
  for (const group of ['Daily', 'Cashier'] as const) {
    expect(centreSales({ Revenue: null, 'Cashier performance': null }, group)).toEqual({
      lines: [],
      totals: { bills: 0, gross: 0, refunds: 0, net: 0 },
    })
  }
})
it('shows just the requested part of each week or month', () => {
  expect(intervalLabel('2026-12-28', 'Weekly', '2026-12-30', '2027-01-02')).toBe('2026-12-30 – 2027-01-02')
  expect(intervalLabel('2024-02-01', 'Monthly', '2024-02-02', '2024-03-02')).toBe('2024-02-02 – 2024-02-29')
  expect(intervalLabel('2024-03-01', 'Monthly', '2024-02-02', '2024-03-01')).toBe('2024-03-01')
})

it('includes the selected month and 30-day boundaries in Colombo', () => {
  expect(period('Previous month', '2024-03-18', '', '')).toEqual({ from: '2024-02-01', to: '2024-02-29' })
  expect(period('Previous month', '2027-01-02', '', '')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
  expect(period('Last 30 days', '2027-01-02', '', '')).toEqual({ from: '2026-12-04', to: '2027-01-02' })
})
