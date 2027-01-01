export type Role = 'Super Admin' | 'Admin' | 'Cashier' | 'Receptionist' | 'Doctor' | 'Pharmacist' | 'Patient'
export interface Branch {
  id: string
  name: string
  slug: string
  role: Role
  org: string
  mode: string
  label: string
  header: string
  warning: number
  tax: number
  discount: number
}
export interface Session {
  uid: string
  owner: boolean
  branches: Branch[]
}
export interface Centre extends Branch {
  organisation: string
  active: boolean
  staff: number
  sales: number
  net: number
  low: number
  expiring: number
  failures: number
  visits: number
  district: string
  last_activity: string
  sites: { host: string; enabled: boolean; seen: string; version: string }[]
  hours: string
  logo: string
}
export type Overview = {
  centres: Centre[]
  trend: { day: string; value: number }[]
  team: { uid: string; role: string; label: string; active: boolean }[]
}
export interface EventRow {
  id: number
  at: string
  action: string
  actor: string
  role: Role
  branch: string
  result: string
  request: string
  reason: string
  fields: string[]
}
export interface Item {
  id: string
  name: string
  barcode: string
  generic: string
  form: string
  strength: string
  price: number
  rx: boolean
  service: boolean
  reorder: number
  stock: number
}
export interface Batch {
  id: string
  item: string
  lot: string
  expiry: string
  qty: number
  cost: number
  state: string
}
export interface Line {
  item: string
  name: string
  price: number
  qty: number
  approval?: string
}
export interface Sale {
  id: string
  num: number
  at: string
  lines: Line[]
  total: number
  other: number
  method: string
  cash: number
  tendered: number
  tax: number
  reduction: number
  requested: boolean
  reversed: string
  shift: string
}
export interface Stock {
  items: Item[]
  batches: Batch[]
  suppliers: { name: string; id: string }[]
  orders: { description: string; id: string; received: boolean }[]
  approvals: { id: string; qty: number; item: string; token: number }[]
  sales: Sale[]
  shifts: { id: string; float: number }[]
}
export interface Person {
  id: string
  name: string
  phone: string
  verified: boolean
  linked: boolean
}
export interface Visit {
  id: string
  person: string
  doctor: string
  at: string
  status: string
  token: number
}
export interface Rx {
  id: string
  name: string
  visit: string
  strength: string
  form: string
  qty: number
  allocated: number
  dose: string
  route: string
  frequency: string
  duration: string
  instructions: string
  superseded: boolean
}
export interface Care {
  people: Person[]
  visits: Visit[]
  doctors: { id: string; name: string }[]
  slots: { doctor: string; starts: string; ends: string }[]
  notes: {
    visit: string
    summary: string
    notes: string
    allergies: string
    vitals: string
    followup: string
  }[]
  rx: Rx[]
  items: Item[]
  fills: { id: string; rx: string; sale: string; handed: string; qty: number; reversed: boolean }[]
  receipts: Sale[]
}
export type Input = Record<string, unknown>
export type Run = <T = unknown>(
  op: string,
  x?: Input,
  b?: string | null,
  reject?: (message: string) => void,
) => Promise<T | undefined>
export interface Props {
  branch: Branch
  role: Role
  session: Session
  page: string
  run: Run
  go: (route: string) => void
}
