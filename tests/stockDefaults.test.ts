import { expect, it } from 'vitest'
import { catalogueDefaults, previousReceipt } from '../src/stockDefaults'
import type { Stock } from '../src/types'

it('keeps the labelled amount, concentration denominator and form', () => {
  const examples = [
    ['PARACETAMOL TABLETS BP 500MG', 'TABLET', 'PP JAR', '500 mg', 'Tablet'],
    ['ORAL SOLUTION 120MG /5ML', 'ORAL SOLUTION', 'PET BOTTLE', '120 mg/5 mL', 'Bottle'],
    ['0.5MG/ML', 'INJECTION', 'GLASS AMPOULE', '0.5 mg/mL', 'Ampoule'],
    ['CREAM BP 5%W/W', 'CREAM', 'ALUMINIUM TUBE', '5% w/w', 'Tube'],
    ['CAPSULES 25 MCG', 'HARD GELATIN CAPSULES', 'BLISTER', '25 mcg', 'Capsule'],
    ['100 IU/mL', 'INJECTION', 'GLASS VIAL', '100 IU/mL', 'Vial'],
  ]
  for (const [generic, form, container, strength, unit] of examples)
    expect(catalogueDefaults({ generic, form, container })).toEqual({ strength, unit })
})

it('leaves missing, conflicting and ambiguous values for review', () => {
  for (const generic of [
    '',
    '100 ML',
    '500 MG + 8 MG',
    '1/2 MG',
    '250-500MG',
    '0.5MG/',
    '600MG/300MG',
    '1MG IN IML',
    '0.05% WW',
    '10MG PER PACK',
    '1,000 MG',
  ]) {
    expect(catalogueDefaults({ generic, form: 'INJECTION', container: 'VIAL OR SYRINGE' })).toEqual({
      strength: '',
      unit: '',
    })
  }
})

it('suggests only the latest eligible receipt for the exact item, even if already sold out', () => {
  const stock = {
    batches: ['different', 'recalled', 'reversed', 'transfer', 'recent', 'old'].map((id, i) => ({
      id,
      item: i === 0 ? 'b' : 'a',
      qty: 0,
      state: i === 1 ? 'Recalled' : i === 2 ? 'Quarantine' : 'Available',
      cost: i + 1,
    })),
    movements: ['different', 'recalled', 'reversed', 'transfer', 'recent', 'old'].map((batch, i) => ({
      batch,
      reason: 'Received',
      reference: i === 3 ? 'STR-1' : 'GRN-' + i,
      at: '2027-01-0' + (7 - i),
    })),
  } as Pick<Stock, 'batches' | 'movements'>
  expect(previousReceipt(stock, 'a')).toEqual({ cost: 5, reference: 'GRN-4', at: '2027-01-03' })
  expect(previousReceipt(stock, 'c')).toBeUndefined()
})
