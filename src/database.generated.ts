// Generated from the applied PostgreSQL migrations by npm run types.
export interface Tables {
  batch: {
    branch: string
    id: string
    item: string
    lot: string
    expiry: string | null
    qty: number
    cost: number
    state: string | null
    purchase: string | null
    made: string | null
    received_at: string | null
    serial: string | null
    vendor_lot: string | null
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
    inventory_access: unknown
    pay_methods: string[]
    footer: string
    plan: string
    credit_feature: boolean
  }
  buyer: {
    branch: string
    id: string
    label: string
    credit_limit: number
  }
  catalogue_hold: {
    number: string
    placed: string | null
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
  employee: {
    id: string
    branch: string
    uid: string | null
    code: string
    invite: string | null
    proposed_role: string | null
    proposed_name: string | null
    expires: string | null
    mobile: string | null
    profile: unknown
    joined: string | null
    creator: string | null
    removed: boolean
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
    stock_delta: unknown | null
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
  held_bill: {
    branch: string
    actor: string
    id: string
    changed: string
    revision: number
    contents: unknown
  }
  inventory_counter: {
    prefix: string
    last_no: number
  }
  inventory_document: {
    branch: string
    id: string
    code: string
    kind: string
    state: string
    payload: unknown
    actor: string
    approved_by: string | null
    reversed_by: string | null
    reversal: string | null
    at: string
    completed: string | null
  }
  inventory_request: {
    branch: string
    actor: string
    request: string
    operation: string | null
    result: unknown | null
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
    rack: string | null
    shelf: string | null
    details: unknown
    supplier: string | null
    retail_key: string | null
    variant_id: string | null
    variant: string | null
    tracking: string
    undated: boolean
    internal_use: boolean
    aliases: string | null
    compatibility: string | null
    local_tax: number | null
    warranty_months: number | null
  }
  journal: {
    branch: string
    actor: string | null
    id: string
    at: string | null
    kind: string
    shift: string
    sale: string | null
    amount: number
    reason: string
    decided: string | null
    approved_by: string | null
    accepted: boolean | null
    quantities: unknown | null
  }
  member: {
    branch: string
    uid: string
    role: string
    label: string
    active: boolean
    denied: string[]
    take_payment: boolean
  }
  monitor_policy: {
    branch: string
    failures: number
    decline: number
    refunds: number
    discount: number
    hours: number
    variance: number
    adjustment: number
  }
  monitor_review: {
    id: string
    branch: string
    kind: string
    start_on: string
    end_on: string
    actor: string
    at: string
    decision: string
    note: string
  }
  move: {
    branch: string | null
    batch: string | null
    qty: number
    actor: string | null
    reason: string | null
    at: string | null
    sale: string | null
    reference: string | null
    before_qty: number | null
    after_qty: number | null
    approved_by: string | null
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
    item_no: string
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
    code: string | null
    approved_by: string | null
    lines: unknown
  }
  price_change: {
    branch: string | null
    item: string | null
    actor: string | null
    at: string | null
    old_price: number | null
    new_price: number | null
  }
  retail_conflict: {
    version: string
    code: string
    proposed: unknown | null
  }
  retail_decision: {
    code: string | null
    actor: string
    at: string | null
    decision: string
    classification: string | null
    evidence: string
  }
  retail_import: {
    version: string
    part: number
    checksum: string
    rows: number
    at: string | null
  }
  retail_ref: {
    code: string
    family: string
    category: string
    label: string
    unit: string
    source: string
    page: number | null
    attrs: unknown
    keywords: string
    review: string
    classification: string | null
    evidence: string | null
    reviewed_by: string | null
    reviewed_at: string | null
    review_until: string | null
    release: string
    fingerprint: string
  }
  retail_service: {
    branch: string
    code: string
    authorised_by: string
    evidence: string
    practitioner: string
    fee: number
    active: boolean
  }
  retail_variant: {
    id: string
    code: string
    variant: string
    unit: string
    gtin: string | null
    tracking: string
    undated: boolean
    details: unknown
    created_at: string | null
    primary_actor: string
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
    buyer: string | null
    receipt_info: unknown | null
    credit: number
    refund_reason: string | null
    requested_at: string | null
    refund_rejections: unknown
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
  till_request: {
    branch: string
    actor: string | null
    id: string
    at: string | null
    kind: string
    number: string
    completed: string | null
    handled_by: string | null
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
  visit_extra: {
    branch: string
    visit: string
    diagnosis: string | null
    lab: string | null
    service: string | null
    sale: string | null
  }
}
