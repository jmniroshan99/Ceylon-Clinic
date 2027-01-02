import { expect, it } from 'vitest'
import {
  partialAmount,
  period,
  previousUnits,
  shiftValues,
  type Transaction,
  type ShiftSummary,
} from '../src/transactionMath'
it('uses inclusive Colombo dates across a year boundary', () => {
  expect(period('Last 7 days', '2027-01-02', '', '')).toEqual({ from: '2026-12-27', to: '2027-01-02' })
  expect(period('Yesterday', '2024-03-01', '', '').from).toBe('2024-02-29')
  expect(period('This month', '2027-01-02', '', '').from).toBe('2027-01-01')
})
it('allocates discounts and tax cumulatively with no lost cents', () => {
  const s = {
    tax: 1,
    total: 10,
    history: [],
    lines: [{ price: 4, qty: 3, discountAmount: 3 }],
  } as unknown as Transaction
  expect(partialAmount(s, [1])).toBe(3.33)
  s.history = [
    { accepted: true, quantities: [1] },
    { accepted: false, quantities: [2] },
  ] as Transaction['history']
  expect(previousUnits(s)).toEqual([1])
  expect(partialAmount(s, [1])).toBe(3.34)
  expect(partialAmount(s, [2])).toBe(6.67)
})
it('keeps missing counts distinct from a zero float', () => {
  const v = { expected: 19.9, counted: null } as ShiftSummary
  expect(shiftValues(v)[8]).toBeNull()
  expect(shiftValues({ ...v, counted: 20 })[8]).toBe(0.1)
})
