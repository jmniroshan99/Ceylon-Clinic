# Ceylon Clinic | Master development prompt

Act as the lead full-stack engineer, product designer, database engineer and QA engineer for **Ceylon Clinic**, a web application for independent clinics, pharmacies and combined medical centres in Sri Lanka. Build the working product in [jmniroshan99/Ceylon-Clinic](https://github.com/jmniroshan99/Ceylon-Clinic). Start by inspecting the repository and its instructions. Give a short plan, then implement, run, test and document each milestone. Continue through the milestones without waiting for routine design decisions. Preserve existing work.

## Definition of success

A Super Admin can register a new pharmacy, assign its first administrator and monitor it without editing code or provisioning another database. A cashier can sell an eligible over-the-counter item, take cash and print a receipt without registering a patient. A doctor can sign a prescription, a pharmacist can review it, and a patient can open their released documents. These workflows must use the real database and enforce permissions even when someone calls an API directly.

The baseline must run for **LKR 0** using free tiers and synthetic data, without entering payment details. Keep paid services, automatic top-ups, outbound messaging and live patient data disabled by default. Treat the baseline as a pilot. Clearly identify any limits or launch requirements you cannot verify. Never claim a deployment, SMS delivery, security review or test passed without evidence.

## Architecture and deployment

- Use current compatible stable releases of React, TypeScript in strict mode, Vite, React Router, Tailwind CSS, accessible shadcn/ui components, Lucide, TanStack Query, React Hook Form, Zod and i18next. Pin Node LTS and commit the package lock. Use Vitest, Testing Library, Playwright and PostgreSQL policy tests.
- Host the static app on Netlify Free. Supply `netlify.toml`, a build command, `dist` publish directory, SPA deep-link fallback and tested security headers. Keep assets small and lazy-load reports. Provide keyboard-friendly print layouts using browser printing.
- Use one Supabase Free project for PostgreSQL, Auth, private Storage and Edge Functions. Keep migrations, generated types, seed scripts, functions and access tests in Git. Support a local Supabase stack for development. Document actual free limits, inactivity pauses, storage growth, backup gaps and recovery steps.
- Model an organization as a tenant with one or more branches. Each branch has a mode of Clinic, Pharmacy or Combined. Provide `/platform`, `/c/:centreSlug`, `/c/:centreSlug/pos` and `/c/:centreSlug/patient`. Public pages show only approved business details and booking options. Require authentication for private screens.
- Default to one shared Netlify deployment with separate branded centre URLs. Also support independent Netlify sites from the same repository and backend. Maintain a platform-managed registry of approved hostnames, branch mappings, status and last observed build version. Supply instructions for adding a second site and configuring allowed origins and authentication redirects. Use separate sign-in per origin. A hostname, URL, build variable or browser-selected tenant never grants access.
- Authenticate and check active membership, branch, permission and record ownership on every operation. Apply PostgreSQL row-level security, explicit grants, tenant-aware foreign keys and private file policies. Enforce the same scope on queries, functions, exports, storage and subscriptions. Partition client cache keys by identity, tenant and branch. Clear sensitive state on sign-out or branch change.
- Keep privileged secrets in server-side secret storage. Use the caller's token for routine queries. Restrict privileged functions to narrowly defined operations with validated inputs and explicit authorization. Revoke direct access to underlying tables where it would bypass business rules or audit events. Use a fixed search path and restricted execution grants for privileged SQL functions.

## Default access profiles

Ship working presets with a readable permissions matrix. Hide unavailable actions and enforce the same rules on the server. Deny unspecified actions by default. A user can have different roles at different branches. Show the current role and branch prominently.

| Profile | Allowed by default | Boundaries |
| --- | --- | --- |
| Super Admin | Onboard, suspend and restore centres, appoint centre admins, manage deployments, view aggregate operations and redacted audit events | No routine access to patient charts, prescriptions or identifiable exports. Cannot self-assign clinical access |
| Centre Admin | Manage assigned branches, staff, service prices, suppliers, inventory settings, reports, refund approvals and scoped audit history | Cannot grant platform access, approve own exceptions or read clinical notes through the admin role |
| Receptionist | Register patients, check demographics, book visits, manage queue and check-in | No clinical notes, stock changes or financial administration |
| Doctor | View assigned patients, record consultations, sign and amend prescriptions and release visit summaries | No unrestricted chart browsing or staff administration |
| Pharmacist | Receive stock, check prescriptions, approve dispensing, print labels, handle returns and stock counts | Only relevant dispensing information. Cannot rewrite a signed prescription |
| Cashier | Open and close own shift, sell eligible items, collect fees, print receipts and request refunds | No clinical notes, prescription approval, cost prices, stock overrides or refund approval |
| Patient | Manage own profile, appointments and access own released prescriptions, summaries and receipts | No access to another patient, internal notes or unreleased records |

Use invitation or verified staff provisioning. Require authenticator-app MFA for platform and centre admins. Bootstrap the first platform owner with a one-time server-side procedure. Never make the first public registration an admin. No shared accounts or default production passwords. Recheck membership after suspension or role changes, including with an existing session. Restrict permission changes to the administrator's delegable scope.

## Build the workflows

### 1. Super Admin and centre onboarding

Create a guided setup to choose centre mode, name, branch, district, address, preferred language, opening hours, receipt header, administrator and optional logo. Prefill sensible defaults. Provide a preview, clear validation and a resumable checklist. Adding an ordinary branch must require no code changes.

Show a searchable centre table with filters by district, mode, status and last activity. Include branch count, active staff, today's visits, completed sales, net LKR receipts, low-stock counts, expiry warnings, failed operations and latest observed version. Separate deployment health from user activity. Show unknown or stale telemetry honestly. Include date filters, per-centre drill-down, a redacted activity timeline and confirmation with reason for suspension. Keep records intact when suspended.

### 2. Clinic and patient portal

Support appointments and walk-ins, doctor schedules, double-booking prevention, token numbers, waiting, in consultation, completed, cancelled and no-show states. Display only queue tokens on public screens. Search using patient ID, name or normalized mobile. Allow shared family numbers and patients without a mobile. Use duplicate warnings and reviewed linking. Never merge or link records solely on a phone match.

Record allergies, vitals with units, consultation notes, follow-up date and structured prescriptions. Include medicine, strength, formulation, dose, route, frequency, duration, quantity and instructions. Only a clinician may sign. Preserve signed versions and link corrections. Do not generate diagnoses, medication choices or doses. Patients see only explicitly released material. Require an independently verified link between an account and its patient record.

### 3. Pharmacy, inventory and checkout

- Search by barcode, generic name, brand, strength and form. Support USB scanners acting as keyboards. Maintain suppliers, purchase orders, goods received, batch numbers, expiry dates, cost, selling price, configured price ceilings, pack-to-unit conversions, reorder levels, stock counts, adjustments and transfers between authorized branches. Provide a CSV import template, preview, validation errors and duplicate protection.
- Track movements in base units with a ledger. Allocate earliest eligible expiry first. Block expired, recalled, quarantined and insufficient stock. Provide configurable 30, 60 and 90-day alerts, batch recall lookup and a reasoned adjustment history. Return medicines to quarantine pending authorized review.
- Separate eligible over-the-counter sales from prescription items. Require pharmacist approval for restricted lines. Track remaining authorized quantities and partial fills. Prevent repeat dispensing and separate payment from physical handover. Choose one explicit inventory deduction event per workflow. Test that payment and handover cannot both deduct the same item.
- Design a fast POS with focused search, editable cart, keyboard shortcuts, clear totals, approved discounts, amount tendered, change due and one obvious checkout button. Accept cash by default. Allow manual recording of card, bank transfer or LankaQR after confirmation. Label these as recorded payments. Do not imply gateway settlement. Never store full card details.
- Support service fees, split payments, numbered receipts per branch, 80 mm thermal and A4 printing, reprints marked as copies, returns, manager-approved reversals, cash drawer opening float and closing variance. Retain original transactions and link reversals. Use exact decimal money or integer minor units. Keep tax rules configurable pending local validation.
- Recompute prices, totals and permissions on the server. Commit each sale, stock allocation, payment, receipt and audit event atomically in PostgreSQL. Lock affected rows, enforce unique idempotency keys and retry safely after a lost response. Do not hold a database transaction open while calling an external service. Preserve the cart on recoverable failure and reconcile uncertain outcomes before retry.

### 4. Reporting and accountability

Provide day-end reconciliation by shift and payment method, sales, refunds, purchase history, inventory value, low stock, expiry, stock movements, appointments and dispensing reports. Restrict margin and cost reports. Provide accessible tables, local date filters, print and scoped CSV exports with spreadsheet formula injection protection.

Maintain an append-only application audit trail. Cover authentication events, failed and denied actions, patient-record views, sensitive searches, edits, downloads, exports, print requests, approvals, dispensing, payments, refunds, stock adjustments, permission and configuration changes, centre lifecycle, deployment registrations and audit-log access. Document precisely which provider events are observable. Capture business actions rather than keystrokes.

Record server UTC time, event ID, actor ID and effective role, organization and branch, action, entity type and opaque ID, result, reason code, request ID and safe changed-field names. Exclude passwords, tokens, OTPs, raw searches, phone numbers, clinical text, full snapshots and payment secrets. Log sensitive reads through audited endpoints that cannot be bypassed by direct table reads. Record successful writes in the same transaction. Persist failed attempts separately so rollback does not erase them. Block application users, including admins, from updating or deleting events. Document database-owner limitations, retention, export and capacity planning. Provide filters by centre, actor, action, date, result and request ID.

## Make it easy to use in Sri Lanka

- Present English, සිංහල and தமிழ் at first use with a persistent language switch. Translate the full core workflow, errors, receipt labels and help. Use locally bundled Unicode fonts and check printed output. Keep names, clinical instructions and original medical text intact. Flag translations requiring native-speaker review.
- Format money as LKR with two decimals, dates as DD/MM/YYYY and local times in Asia/Colombo. Store timestamps in UTC and use local calendar boundaries for reports. Accept mobile formats such as `07X XXX XXXX` and `+94 7X XXX XXXX`. Validate and normalize with a maintained numbering library. Make NIC optional unless a documented workflow requires it.
- Design a calm, high-contrast interface with a deep teal primary colour, readable typography, large targets, labelled icons, visible focus, accessible validation and status text alongside colour. Target WCAG 2.2 AA. Use a desktop sidebar and compact mobile navigation. Avoid decorative dashboards that hide frequent actions.
- Give every role a useful home page. Cashiers land on checkout, doctors on today's queue, pharmacists on pending prescriptions and patients on their next appointment. Provide fast search, minimal required fields, sensible defaults, clear empty states, undo where safe and confirmation for consequential actions.
- Test at 360 px mobile width, on a 1366 × 768 cashier screen and under slow or interrupted connections. Show connection status and prevent offline finalization of sensitive transactions. Cache only public static assets. Keep private records out of browser persistent storage, analytics, error reports and service-worker caches. Include an idle lock for shared counters.

## Phone verification without surprise costs

Implement a server-only SMS adapter with three modes. Treat phone possession and patient identity as separate checks.

1. **Local development** — use a local test inbox and synthetic recipients. Run the full request, expiry, retry and verification flow with no external calls. Exclude the test inbox from hosted builds. Never ship a universal code or expose codes through ordinary API responses.
2. **Hosted free pilot** — default to SMS disabled. Offer staff-assisted registration with the number clearly marked unverified. Allow pre-provisioned synthetic accounts to sign in without sending email or SMS. Include secure first-login setup and recovery instructions. Do not depend on Supabase's default mail service for public delivery.
3. **Optional live test** — implement an SMSlenz adapter using its documented HTTPS POST API, server-only credentials and an authorized sender. Require explicit opt-in, confirmed OTP eligibility, allowlisted consenting test numbers, verified free trial balance and a strict sending cap. Stop if credits or eligibility are uncertain. Never auto-reload or switch to paid delivery. If a live test cannot run, complete the adapter and automated contract tests, then report the exact missing prerequisites.

Use cryptographically random six-digit codes, a five-minute lifetime, a 60-second resend delay and at most five guesses per challenge. Enforce server-side limits by phone, account, IP and centre plus a global cap. Store only a keyed digest bound to a single challenge, recipient, account and purpose. Invalidate old codes on resend. Consume a successful challenge atomically and reverify any number change. A delivery receipt never marks a phone verified. Use generic errors and a neutral message without patient details. Test replay, concurrent submission, expiry, abuse limits, provider timeouts and exhausted credits.

## Implementation sequence

1. **Foundation** — inspect Git, scaffold the app and local backend, add CI, migrations, localization, branch context, roles, MFA, audit primitives, sample records and access tests. Include a data model diagram and explain trust boundaries.
2. **First complete workflow** — create a centre, assign staff, receive a batch, sell an eligible item, print a receipt and reconcile stock, cash and platform totals. Demonstrate it with automated browser and database tests before expanding.
3. **Care workflow** — implement appointments, patient linking, consultation, signed prescription, pharmacist review, dispensing, billing and the patient portal. Add phone verification and provider contract tests.
4. **Operations** — complete purchasing, transfers, refunds, close-of-day reports, multi-site provisioning, platform monitoring, audit search, localization and accessibility checks.
5. **Release verification** — rebuild from a clean checkout, reset the local test database from migrations, run all checks, test direct navigation and print layouts, and document setup, recovery and remaining launch risks.

Keep a checked milestone list in the repository. Finish working features with loading, empty, error and retry states. No empty buttons, invented statistics, hardcoded production users or placeholder APIs. If external credentials are missing, continue all independent work locally. Document exact blockers without exposing credentials.

## Acceptance tests that must pass

Seed a fictional combined centre with two branches and an unrelated fictional pharmacy. Use fake people, dummy products and non-deliverable contact data. Provide reproducible setup commands for every role.

| Scenario | Expected outcome |
| --- | --- |
| Two branches on separate site URLs | Both appear in the platform dashboard. An admin from the other organization cannot see their records by changing a URL, API payload, storage path, report filter or subscription |
| Cross-role abuse | A cashier cannot query clinical notes, approve a prescription, grant roles or approve their own refund. A patient cannot open another patient's document. Super Admin cannot retrieve a chart |
| Walk-in cash sale | Receive 10 units. Sell 3 at LKR 125.50 with LKR 500 tendered. The receipt shows LKR 376.50 total and LKR 123.50 change. Stock is 7 and net cash increases by LKR 376.50 |
| Network retry and race | Repeat the checkout request after a simulated lost response. It returns the original receipt. Two tills competing for the last unit produce exactly one successful sale |
| Prescription | Fill 4 of 10 authorized units. Only 6 remain available. Block a further 7, an expired batch, an unsigned order and an unauthorized handover |
| Refund | A different authorized person approves the refund. Original sale remains. Cash totals reconcile and returned medicine stays quarantined |
| Shared phone and OTP | Two patient records may share a number without exposing each other. Wrong, expired and reused codes fail. Disabled delivery cannot mark a phone verified |
| Audit and suspension | A failed write leaves no partial sale. A redacted failure event survives. Application roles cannot alter the log. Suspension blocks existing sessions on the next protected operation |
| Localization and recovery | Complete checkout in all three languages, verify the local midnight report boundary and print a legible receipt. Restore a synthetic backup into an isolated environment and compare ledger totals |

## Git, delivery and operational readiness

- Confirm `origin` is `https://github.com/jmniroshan99/Ceylon-Clinic.git`. If empty, initialize the baseline on `main`. Otherwise fetch first and work on a feature branch. Preserve this prompt. Commit tested milestones with clear messages, push to the specified repository when authorized and verify the remote commit hash. Never force-push. Report the branch and commit or the exact failure.
- Keep secrets, local environment files, exports, real records, database dumps, screenshots with personal data and credentials out of Git and build output. Include a safe `.env.example` separating public and server variables. Scan tracked files and built assets before pushing. Use synthetic data in CI and previews.
- Deliver working source, migrations, policies, seed scripts, automated checks, Netlify configuration, a setup README, a one-page guide for each role, a second-site deployment walkthrough, an SMS troubleshooting guide and a budget table covering typical usage and quota exhaustion. Document how to verify a deployment without exposing private data.
- Provide encrypted external backup and restore procedures for database and private objects, with recovery drills, named responsibilities and a downtime process. Document which operations require a human owner and which run automatically. Never put backup data in GitHub.
- Before real patient use, require a documented review of current Sri Lankan privacy, health-record, pharmacy, prescribing, pricing and retention obligations, hosting locations, data transfers, vendor terms, breach response, staff training, clinical safety, backups and service availability. Do not claim regulatory compliance or uninterrupted free hosting. Keep live use disabled until the owner has completed the applicable checks.
- Finish with commands actually run, test results, screenshots using synthetic data, setup steps, remote commit, verified URLs if deployed, remaining risks and a clear distinction between local tests, live integrations and unverified external steps.

## Primary references to recheck before implementation

- [Netlify Free plan and credit limits](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/credit-based-pricing-plans/) and [what happens at the credit limit](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/)
- [Supabase plan limits](https://supabase.com/pricing), [backups](https://supabase.com/docs/guides/platform/backups), [SMTP restrictions](https://supabase.com/docs/guides/auth/auth-smtp), [row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security) and [MFA](https://supabase.com/docs/guides/auth/auth-mfa)
- [SMSlenz trial and OTP information](https://www.smslenz.lk/faq) and [SMS API documentation](https://www.smslenz.lk/developers/api)
- [OWASP logging guidance](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html), [Sri Lanka Data Protection Authority](https://www.dpa.gov.lk/) and [National Medicines Regulatory Authority](https://www.nmra.gov.lk/)
