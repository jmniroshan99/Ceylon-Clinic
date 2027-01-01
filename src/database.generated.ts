// Generated from the applied PostgreSQL migrations by npm run types.
export interface Tables {
  batch: {
    branch: string
    id: string
    item: string
    lot: string
    expiry: string
    qty: number
    cost: number
    state: string | null
    purchase: string | null
  }
  branch: {
    id: string
    org: string
    name: string
    slug: string
    district: string
    mode: string
    address: string | null
    hours: string | null
    lang: string | null
    header: string | null
    logo: string | null
    active: boolean
    discount: number
    tax: number
    warning: number | null
    next_number: number | null
  }
  challenge: {
    id: string
    uid: string | null
    branch: string | null
    recipient: string | null
    network: string | null
    digest: string | null
    at: string | null
    tries: number | null
    used: boolean | null
  }
  event: {
    id: number
    at: string
    actor: string | null
    role: string | null
    org: string | null
    branch: string | null
    action: string
    entity: string | null
    request: string | null
    result: string | null
    reason: string | null
    fields: string[] | null
  }
  fill: {
    branch: string
    id: string
    rx: string
    item: string
    qty: number
    pharmacist: string
    at: string | null
    sale: string | null
    handed: string | null
  }
  item: {
    branch: string
    id: string
    barcode: string
    name: string
    generic: string | null
    strength: string | null
    form: string | null
    price: number
    ceiling: number | null
    rx: boolean
    service: boolean
    reorder: number | null
    nmra_id: string | null
  }
  member: {
    branch: string
    uid: string
    role: string
    label: string
    active: boolean
  }
  move: {
    branch: string | null
    batch: string | null
    qty: number
    actor: string | null
    reason: string | null
    at: string | null
    sale: string | null
  }
  nmra_medicine: {
    id: string
    snapshot: string
    source_rows: string[]
    reg_no: string
    generic: string
    brand: string
    form: string
    pack: string
    container: string
    manufacturer: string
    country: string
    agent: string
    registered: string
    schedule: string
    kind: string
    dossier: string
    flags: string[]
  }
  note: {
    branch: string
    visit: string
    allergies: string | null
    vitals: string | null
    notes: string | null
    followup: string | null
    summary: string | null
    released: boolean | null
  }
  org: {
    id: string
    name: string
  }
  owner_account: {
    singleton: boolean
    uid: string
  }
  person: {
    branch: string
    id: string
    name: string
    phone: string | null
    verified: boolean | null
    account: string | null
  }
  po: {
    branch: string
    id: string
    supplier: string
    description: string
    at: string | null
    received: boolean | null
  }
  rx: {
    branch: string
    id: string
    visit: string
    item: string
    qty: number
    dose: string
    route: string
    frequency: string
    duration: string
    instructions: string
    signed: string | null
    doctor: string
    corrects: string | null
  }
  sale: {
    branch: string
    id: string
    actor: string | null
    shift: string
    num: number
    at: string | null
    lines: unknown
    total: number
    cash: number
    other: number
    method: string
    tendered: number
    reduction: number | null
    tax: number | null
    requested: boolean | null
    reversed: string | null
    approved_by: string | null
  }
  schedule: {
    branch: string
    doctor: string
    starts: string
    ends: string
  }
  shift: {
    branch: string
    id: string
    actor: string | null
    opened: string | null
    float: number
    closed: string | null
    counted: number | null
  }
  site: {
    host: string
    branch: string
    enabled: boolean
    version: string | null
    seen: string | null
  }
  supplier: {
    branch: string
    id: string
    name: string
  }
  visit: {
    branch: string
    id: string
    person: string
    doctor: string
    at: string
    token: number
    status: string | null
  }
}
