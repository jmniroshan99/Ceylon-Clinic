import type { Medicine } from './Medicines'
import type { Stock } from './types'

type Label = Pick<Medicine, 'generic' | 'form' | 'container'>

// Use only explicit label text. Never infer a strength from the brand, pack size or container.
function labelStrength(text: string) {
  const label = text.toUpperCase().trim()
  const match =
    /\b(\d+(?:\.\d+)?)\s*(MG|MCG|ΜG|G|IU|%)(?:\s*(?:\/|PER\b|IN\b)\s*(?:(\d+(?:\.\d+)?)\s*)?(ML|G|L|DOSE|ACTUATION)\b|\s*([WV])\s*\/\s*([WV])\b)?(?![A-Z0-9])/.exec(
      label,
    )
  if (!match) return ''
  const [full, number, unit, amount, per, top, bottom] = match
  const rest = label.replace(full, ' ')
  // Multiple components, ranges and incomplete concentrations require manual review.
  if (
    /[\d+&%/,'’]|\b(?:AND|WITH|PER|IN|PLUS|TO|WW|WV|VV)\b/.test(rest) ||
    /[.-]\s*$/.test(label.slice(0, match.index)) ||
    !Number(number) ||
    (amount && !Number(amount)) ||
    (top && unit !== '%')
  )
    return ''
  const base =
    number + (unit === '%' ? '%' : ' ' + (unit === 'IU' ? 'IU' : unit === 'ΜG' ? 'mcg' : unit.toLowerCase()))
  if (top) return base + ' ' + top.toLowerCase() + '/' + bottom.toLowerCase()
  if (!per) return base
  const denominator = per === 'ML' ? 'mL' : per === 'L' ? 'L' : per.toLowerCase()
  return base + '/' + (amount ? amount + ' ' : '') + denominator
}

function labelUnit({ form, container }: Label) {
  const kind = form.toUpperCase().trim()
  if (/[+&/]|\bAND\b/.test(kind)) return ''
  if (/\b(?:SYRINGES?|VIALS?|AMPOULES?)$/.test(kind))
    return kind.includes('SYRINGE') ? 'Syringe' : kind.includes('VIAL') ? 'Vial' : 'Ampoule'
  if (/\bTABLETS?$/.test(kind)) return 'Tablet'
  if (/\bCAPSULES?$/.test(kind)) return 'Capsule'
  if (/\bINHALERS?$/.test(kind)) return 'Inhaler'
  if (/\b(?:LOZENGES?|SUPPOSITORY|SUPPOSITORIES|PESSARIES|PATCH(?:ES)?)$/.test(kind)) return 'Piece'
  const packs = ['Bottle', 'Tube', 'Vial', 'Ampoule', 'Syringe', 'Sachet', 'Inhaler']
  const tokens = container
    .toUpperCase()
    .replace(/\bAMPULES?\b/g, 'AMPOULE')
    .replace(/\bPFS\b/g, 'SYRINGE')
    .split(/[^A-Z]+/)
  const choices = packs.filter((p) =>
    tokens.some((word) => word === p.toUpperCase() || word === p.toUpperCase() + 'S'),
  )
  return choices.length === 1 ? choices[0] : ''
}

export function catalogueDefaults(m?: Label) {
  return { strength: m ? labelStrength(m.generic) : '', unit: m ? labelUnit(m) : '' }
}

// The branch ledger is ordered newest first. Transfers and reversals aren't purchases.
export function previousReceipt(stock: Pick<Stock, 'batches' | 'movements'>, item: string) {
  const batches = new Map(
    stock.batches.filter((b) => b.item === item && b.state === 'Available').map((b) => [b.id, b]),
  )
  for (const move of stock.movements) {
    if (move.reason !== 'Received' || !move.reference?.startsWith('GRN-')) continue
    const batch = batches.get(move.batch)
    if (batch && Number.isFinite(batch.cost) && batch.cost >= 0)
      return { cost: batch.cost, reference: move.reference, at: move.at }
  }
}
