import type { Item, Stock, Batch, GoodsLine } from './types'
import { day, date, time } from './api'
export const categories: Record<string, string> = {
  MED: 'Medicines',
  DEV: 'Medical devices',
  SUP: 'Supplements',
  EQP: 'Medical equipment',
  SUR: 'Surgical products',
  VIT: 'Vitamins',
  PER: 'Personal care',
  BAB: 'Baby care',
  COS: 'Cosmetics',
  GEN: 'General products',
  CON: 'Clinic consumables',
}
export const units =
  'Tablet Capsule Strip Blister Box Bottle Tube Packet Sachet Vial Ampoule Syringe Inhaler Piece Roll Pair Kit Millilitre Litre Gram Kilogram'.split(
    ' ',
  )
export const totalUnits = (v: GoodsLine) =>
  v.boxes * v.box * v.strip + v.strips * v.strip + v.pieces + v.bonus
export const cents = (v: number) => Math.round(v * 100)
const searchKey = (s: string) => s.toLowerCase().replace(/[\s-]+/g, '')
export function matchesItem(i: Item, q: string) {
  if (!q.trim()) return true
  const fields = [
    i.item_no,
    i.barcode,
    i.variant,
    i.aliases,
    i.retail_key,
    i.name,
    i.generic,
    i.strength,
    i.form,
    i.rack,
    i.shelf,
    i.category,
    i.details?.brand,
    i.details?.manufacturer,
    i.details?.registration,
  ]
    .map((v) => searchKey(v || ''))
    .join(' ')
  const terms = q.trim().split(/\s+/).map(searchKey).filter(Boolean)
  return terms.length > 0 && terms.every((s) => fields.includes(s))
}

// A barcode or item code takes priority. Never guess between different products.
export function tillSelection(items: Item[], query: string) {
  const q = query.trim()
  if (!q) return
  const exact = items.filter((i) => i.barcode === q || i.item_no === q.toUpperCase())
  if (exact.length) return exact.length === 1 ? exact[0] : undefined
  if (items.length !== 1) return
  const only = items[0]
  if (/^\d+$/.test(q)) return Number(only.item_no?.split('-')[1]) === Number(q) ? only : undefined
  const names = [only.name, only.generic, only.details?.brand].map((v) => searchKey(v || ''))
  const words = q.split(/\s+/).map(searchKey)
  if (words.some((w) => w.length >= 2 && /\p{L}/u.test(w) && names.some((n) => n.includes(w)))) return only
}
export const stockState = (i: Item) =>
  i.active === false
    ? 'Inactive'
    : !i.stock
      ? 'Out of stock'
      : i.stock <= i.reorder
        ? 'Low stock'
        : 'Available'
export function daysLeft(a: Batch) {
  if (!a.expiry) return Infinity
  return Math.round((Date.parse(a.expiry) - Date.parse(day())) / 86400000)
}
export function batchState(a: Batch, product?: Item) {
  if (a.state !== 'Available') return a.state
  const n = daysLeft(a)
  return n < 0
    ? 'Expired'
    : n <= Number(product?.details?.critical || 30)
      ? 'Critical'
      : n <= 60
        ? 'Warning'
        : n <= 90
          ? 'Attention'
          : n <= 180
            ? 'Upcoming expiry'
            : 'Available'
}
export type Row = Record<string, string | number | undefined | null>
export const reportNames = [
  'Current stock',
  'Stock valuation',
  'Item ledger',
  'Batch report',
  'Stock history',
  'Purchases',
  'Supplier purchases',
  'Sales and profit',
  'Low stock',
  'Expiry report',
  'Expired stock loss',
  'Stock adjustments',
  'Transfers',
  'Fast moving',
  'Slow moving',
  'Non-moving',
  'Stock count',
  'Price history',
  'User activity',
  'Returns',
]
export function inventoryRows(data: Stock, report: string, from: string, to: string, warning: number): Row[] {
  const products = data.items.filter((i) => !i.service)
  const items = new Map(data.items.map((i) => [i.id, i]))
  const lots = new Map(data.batches.map((a) => [a.id, a]))
  const range = (at: string) => day(new Date(at)) >= from && day(new Date(at)) <= to
  const staff = (id?: string) => (id ? data.staff[id] || id : '')
  const movements = data.movements.filter((v) => range(v.at))
  const identity = (i: Item) => ({ 'Item No.': i.item_no, Product: i.name })
  const supplier = (id?: string) => data.suppliers.find((s) => s.id === id)?.name || ''
  const label = (at: string) => date(at) + ' ' + time(at)
  const moves = movements.map((v) => {
    const a = lots.get(v.batch)!
    return {
      Date: label(v.at),
      ...identity(items.get(a.item)!),
      Batch: a.lot,
      Before: v.before_qty,
      Change: v.qty,
      After: v.after_qty,
      Reason: v.reason,
      Reference: v.reference,
      User: staff(v.actor),
      'Approved by': staff(v.approved_by),
    }
  })
  if (report === 'Price history')
    return data.changes
      .filter((c) => range(c.at))
      .map((c) => ({
        Date: label(c.at),
        ...identity(items.get(c.item)!),
        Before: c.old_price,
        After: c.new_price,
        User: staff(c.actor),
      }))
  if (report === 'User activity')
    return [
      ...moves,
      ...data.documents
        .filter((d) => range(d.at))
        .map((d) => ({
          Date: label(d.at),
          Reference: d.code,
          Reason: d.kind + ' ' + d.state,
          User: staff(d.actor),
          'Approved by': staff(d.approved_by),
        })),
    ]
  if (['Stock history', 'Item ledger'].includes(report)) return moves
  if (report === 'Stock adjustments') return moves.filter((v) => v.Reference?.startsWith('ADJ-'))
  if (report === 'Stock count') return moves.filter((v) => v.Reason.startsWith('Count '))
  if (report === 'Transfers') return moves.filter((v) => v.Reference?.startsWith('STR-'))
  if (report === 'Returns') return moves.filter((v) => /^(Return |Reversal)/.test(v.Reason))
  if (['Purchases', 'Supplier purchases'].includes(report)) {
    const purchase = data.documents
      .filter((d) => d.kind === 'GRN' && range(d.at))
      .map((d) => ({
        Date: label(d.at),
        Reference: d.code,
        Supplier: supplier(d.payload.supplier),
        Invoice: d.payload.invoice,
        Status: d.state,
        Total: d.payload.total,
        Paid: d.payload.paid,
        Outstanding: d.payload.outstanding,
      }))
    if (report === 'Purchases') return purchase
    return data.suppliers.map((s) => {
      const rows = purchase.filter((p) => p.Supplier === s.name && p.Status === 'Completed')
      return {
        Supplier: s.name,
        Invoices: rows.length,
        Total: rows.reduce((n, v) => n + cents(v.Total || 0), 0) / 100,
        Outstanding: rows.reduce((n, v) => n + cents(v.Outstanding || 0), 0) / 100,
      }
    })
  }
  if (['Batch report', 'Expired stock loss', 'Expiry report'].includes(report))
    return data.batches
      .filter(
        (a) =>
          report === 'Batch report' ||
          (a.qty > 0 &&
            (report === 'Expired stock loss'
              ? daysLeft(a) < 0
              : a.state === 'Available' &&
                items.get(a.item)?.active &&
                daysLeft(a) >= 0 &&
                daysLeft(a) <= Number(items.get(a.item)?.details?.warning || warning))),
      )
      .map((a) => ({
        ...identity(items.get(a.item)!),
        Batch: a.lot,
        Expiry: date(a.expiry),
        Stock: a.qty,
        Cost: a.cost,
        Value: (cents(a.cost) * a.qty) / 100,
        Status: batchState(a, items.get(a.item)),
      }))
  const costs = new Map<string, number>(),
    sold = new Map<string, number>(),
    cogs = new Map<string, number>(),
    sales = new Map<string, number>()
  const accumulate = (map: Map<string, number>, k: string, v: number) => map.set(k, (map.get(k) || 0) + v)
  for (const a of data.batches)
    if (items.get(a.item)?.active && a.state === 'Available' && daysLeft(a) >= 0)
      accumulate(costs, a.item, a.qty * cents(a.cost))
  const validSales = new Set<string>()
  for (const s of data.inventory_sales ?? data.sales)
    if (!s.reversed && range(s.at)) {
      validSales.add(s.id)
      const subtotal = s.lines.reduce((n, l) => n + cents(l.price) * l.qty, 0)
      for (const l of s.lines)
        accumulate(
          sales,
          l.item,
          Math.round(cents(l.price) * l.qty * (1 - cents(s.reduction || 0) / (subtotal || 1))),
        )
    }
  for (const v of movements)
    if (v.sale && validSales.has(v.sale) && v.qty < 0) {
      const a = lots.get(v.batch)!
      accumulate(sold, a.item, -v.qty)
      accumulate(cogs, a.item, -v.qty * cents(a.cost))
    }
  for (const row of data.metrics ?? []) {
    sold.set(row.item, row.units)
    cogs.set(row.item, row.cost)
    sales.set(row.item, row.cents)
  }
  if (['Sales and profit', 'Fast moving', 'Slow moving', 'Non-moving'].includes(report)) {
    const rows = products
      .map((i) => ({
        ...identity(i),
        Sold: sold.get(i.id) || 0,
        Sales: (sales.get(i.id) || 0) / 100,
        Cost: (cogs.get(i.id) || 0) / 100,
        Profit: ((sales.get(i.id) || 0) - (cogs.get(i.id) || 0)) / 100,
      }))
      .sort((a, b) => b.Sold - a.Sold)
    if (report === 'Non-moving') return rows.filter((v) => !v.Sold)
    const selling = rows.filter((v) => v.Sold)
    return report === 'Fast moving'
      ? selling.slice(0, 20)
      : report === 'Slow moving'
        ? selling.reverse().slice(0, 20)
        : selling
  }
  return products
    .filter((i) => report !== 'Low stock' || (i.active && i.stock <= i.reorder))
    .map((i) => {
      const cost = costs.get(i.id) || 0,
        retail = i.stock * cents(i.price)
      const pending = data.orders
        .filter((p) => !p.received && p.approved_by)
        .flatMap((p) => p.lines || [])
        .filter((l) => l.item === i.id)
        .reduce((n, l) => n + l.qty, 0)
      const demand = Math.ceil(
        ((sold.get(i.id) || 0) * Number(i.details?.lead || 0)) /
          Math.max(1, 1 + (Date.parse(to) - Date.parse(from)) / 86400000),
      )
      const suggested = Math.max(
        0,
        Math.min(i.maximum ?? Infinity, Math.max(i.reorder + i.replenish, i.minimum + demand)) -
          i.stock -
          pending,
      )
      return {
        ...identity(i),
        Stock: i.stock,
        Unit: i.unit,
        Reorder: i.reorder,
        Pending: pending,
        Suggested: i.stock <= i.reorder ? suggested : 0,
        Cost: cost / 100,
        Retail: retail / 100,
        'Potential profit': (retail - cost) / 100,
        Status: stockState(i),
        Supplier: supplier(i.supplier),
      }
    })
}
