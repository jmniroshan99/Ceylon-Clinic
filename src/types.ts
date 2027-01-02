export type Role = 'Super Admin' | 'Admin' | 'Cashier' | 'Receptionist' | 'Doctor' | 'Pharmacist' | 'Patient'
export interface Branch {
  billing?: boolean
  denied?: string[]
  take_payment?: boolean
  inventory_access?: {
    sellAdmin?: boolean
    sellPharmacy?: boolean
    pricePharmacy?: boolean
    approvePharmacy?: boolean
  }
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
  plan?: string
  credit_feature?: boolean
  breakdown?: Record<string, number>
  outstanding?: number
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
  compatibility?: string
  local_tax?: number
  retail_key?: string
  variant?: string
  tracking?: string
  undated?: boolean
  aliases?: string
  internal_use?: boolean
  warranty_months?: number
  item_no: string
  category: string
  active: boolean
  unit: string
  strip: number
  box: number
  sealed: boolean
  minimum: number
  maximum: number | null
  replenish: number
  details: Record<string, string>
  rack?: string
  shelf?: string
  supplier?: string
  ceiling?: number
  nmra_id?: string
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
  made?: string
  received_at?: string
  purchase?: string
  id: string
  item: string
  lot: string
  serial?: string
  vendor_lot?: string
  expiry: string | null
  qty: number
  cost: number
  state: string
}
export interface Line {
  reserved?: boolean
  item: string
  name: string
  price: number
  qty: number
  discount?: boolean
  discountAmount?: number
  unit?: string
  approval?: string
}
export interface Sale {
  credit?: number
  balance?: number
  returned?: number
  receipt_info?: {
    cashier: string
    customer?: string
    invoice: string
    address: string
    footer: string
    header: string
  }
  actor?: string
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
export interface Movement {
  at: string
  batch: string
  qty: number
  before_qty: number
  after_qty: number
  reference: string
  actor: string
  approved_by?: string
  reason: string
  sale?: string
}
export interface GoodsLine {
  item: string
  lot: string
  expiry: string
  made: string
  boxes: number
  strips: number
  pieces: number
  bonus: number
  discount: number
  amount: number
  checked: boolean
  unit: string
  box: number
  strip: number
  price: number
}
export interface DocumentData {
  supplier?: string
  invoice?: string
  invoice_date?: string
  received_date?: string
  purchase?: string
  method?: string
  paid?: number
  total?: number
  outstanding?: number
  attachment?: string
  attached?: boolean
  lines?: GoodsLine[]
  batch?: string
  reason?: string
  qty?: number
  expected?: number
}
export interface StockDocument {
  id: string
  code: string
  kind: string
  state: string
  at: string
  actor: string
  approved_by?: string
  payload: DocumentData
  reversal?: string
}
export type Waiting = { number: string; name: string; kind: 'stock' | 'review' }
export type Draft = {
  id: string
  changed: string
  revision: number
  contents: { lines: Line[]; waiting: Waiting[]; buyer?: string; discount: boolean; ticket?: string }
}
export type Entry = {
  id: string
  actor: string
  at: string
  kind: string
  shift: string
  sale?: string
  amount: number
  reason: string
  accepted: boolean | null
}
export interface Stock {
  aggregated?: boolean
  metrics?: { item: string; units: number; cost: number; cents: number }[]
  moreItems?: boolean
  categories?: string[]
  recent_items?: string[]
  frequent_items?: string[]
  cashier_payment?: boolean
  admin_stock?: boolean
  attempts?: { at: string; status: string; entity: string }[]
  billing?: boolean
  logo?: string
  drafts: Draft[]
  requests: (Waiting & { id: string; at: string; completed?: string; actor: string; item?: string })[]
  methods: string[]
  blocked: string[]
  reasons: Record<string, string[]>
  buyers: { id: string; label: string; cap: number; debt: number }[]
  tickets: { visit: string; token: number; item: string; at: string }[]
  closed: { id: string; float: number; counted: number; closed: string; opened: string }[]
  journal: Entry[]
  inventory_version?: number
  inventory_sales?: Pick<Sale, 'id' | 'at' | 'reduction' | 'lines' | 'reversed'>[]
  movements: Movement[]
  documents: StockDocument[]
  changes: { at: string; item: string; old_price: number; new_price: number; actor: string }[]
  staff: Record<string, string>
  items: Item[]
  batches: Batch[]
  suppliers: { name: string; id: string }[]
  orders: {
    description: string
    id: string
    received: boolean
    code: string
    supplier: string
    approved_by?: string
    lines?: { item: string; qty: number }[]
  }[]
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
  item: string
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
  reservations?: {
    sale: string
    invoice: string
    at: string
    item: string
    name: string
    qty: number
    unit: string
  }[]
  open_requests?: number
  services?: { id: string; name: string; price: number }[]
  extras?: { visit: string; diagnosis: string; lab: string; service: string; sale: string }[]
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
