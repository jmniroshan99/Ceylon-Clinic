import { expect, it } from 'vitest'
import { totalUnits, batchState, inventoryRows, matchesItem, tillSelection } from '../src/stockMath'
import { day } from '../src/api'
import type { GoodsLine, Batch, Stock, Item } from '../src/types'

it('counts boxes, strips, loose units and bonus quantities', () => {
  expect(totalUnits({ boxes: 5, strips: 2, pieces: 5, strip: 10, box: 10, bonus: 2 } as GoodsLine)).toBe(527)
})
it('matches product numbers and manufacturer codes', () => {
  const i = { item_no: 'GEN-000216', barcode: 'EXAMPLE' } as Item
  for (const q of ['GEN-000216', '216', 'example']) expect(matchesItem(i, q)).toBe(true)
})
it('selects exact scans or a single matching product without guessing between similar items', () => {
  const a = {
    item_no: 'GEN-000216',
    barcode: '10015',
    name: 'Test roll',
    generic: 'Cotton',
    strength: '50 g',
  } as Item
  const b = { ...a, item_no: 'GEN-000217', barcode: '100156', strength: '100 g' }
  expect(matchesItem(a, 'cotTon 50g')).toBe(true)
  expect(matchesItem(b, 'cotTon 50g')).toBe(false)
  expect(tillSelection([a, b], '10015')).toEqual(a)
  expect(tillSelection([a, b], 'gen-000217')).toEqual(b)
  expect(tillSelection([a, b], 'roll')).toBeUndefined()
  expect(tillSelection([a], 'cotton')).toEqual(a)
  expect(tillSelection([a], '216')).toEqual(a)
  expect(tillSelection([a], '1001')).toBeUndefined()
  expect(tillSelection([], 'missing')).toBeUndefined()
})
it('uses Colombo expiry bands and gives held stock priority', () => {
  const lot = (n: number) =>
    ({ expiry: day(new Date(Date.now() + n * 86400000)), state: 'Available' }) as Batch
  expect([-1, 0, 30, 31, 60, 61, 90, 91, 180, 181].map((n) => batchState(lot(n)))).toEqual([
    'Expired',
    'Critical',
    'Critical',
    'Warning',
    'Warning',
    'Attention',
    'Attention',
    'Upcoming expiry',
    'Upcoming expiry',
    'Available',
  ])
  expect(batchState({ ...lot(180), state: 'Recalled' })).toBe('Recalled')
})
it('values only eligible lots and accounts for approved orders and demand', () => {
  const data = {
    items: [
      {
        id: 'i',
        stock: 3,
        price: 5,
        reorder: 20,
        minimum: 10,
        replenish: 50,
        active: true,
        details: { lead: '3' },
      },
    ],
    batches: [
      { id: 'b', qty: 3, item: 'i', cost: 2.5, state: 'Available', expiry: '2040-01-01' },
      { item: 'i', qty: 100, cost: 25, state: 'Quarantine' },
    ],
    orders: [{ approved_by: 'u', lines: [{ item: 'i', qty: 12 }] }],
    sales: [],
    inventory_sales: [{ id: 's', at: '2026-12-20', lines: [{ item: 'i', qty: 5, price: 5 }] }],
    movements: [{ at: '2026-12-20', batch: 'b', sale: 's', qty: -5, actor: 'u' }],
    staff: {},
    suppliers: [],
  } as unknown as Stock
  const report = (k: string) => inventoryRows(data, k, '2026-12-01', '2026-12-31', 90)[0]
  expect(report('Low stock')).toMatchObject({ Stock: 3, Cost: 7.5, Retail: 15, Pending: 12, Suggested: 55 })
  expect(report('Sales and profit')).toMatchObject({ Sold: 5, Sales: 25, Profit: 12.5 })
})
