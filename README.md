# Ceylon Clinic

**Connecting a Supabase project?** Start with the [Supabase setup guide](docs/SUPABASE.md). Run `npm run supabase:setup` for the SQL Editor files. Use `npm run supabase:dev` to test your project on port 5174. The local pilot on port 5173 is separate.

A trilingual Sri Lankan clinic and pharmacy pilot. Run it with the supplied fictional branches, test the counter and dispensing workflows, and review the operational controls before connecting any hosted services. **Use synthetic data only.** No live payment processing, clinical advice, automatic purchases or real SMS are enabled.

[Role guides](docs/ROLES.md) · [Hosting and recovery](docs/OPERATIONS.md) · [Original specification](CEYLON_CLINIC_PROMPT.md) · [Verification and limits](docs/VERIFICATION.md)

**Adding pharmacy products and services?** See [upgrade 19, catalogue coverage and installation](docs/RETAIL.md). Existing projects on upgrade 18 can generate just the new files with `npm run retail`.

## Windows quick start

Double-click **Start Ceylon Clinic.bat** in the project folder for the configured Supabase app. The browser opens after the connection check. Keep the terminal open while using the app.

| File | What it does |
| --- | --- |
| `Start Ceylon Clinic.bat` | Opens [Ceylon Clinic](http://127.0.0.1:5174/) using your Supabase settings in `.env.local`. |
| `Start Local Demo.bat` | Opens the [offline demo](http://127.0.0.1:5173/) with fictional accounts. Starts local PostgreSQL and preserves existing demo data. |
| `Stop Local Database.bat` | Stops the demo database after you close the demo server. Supabase is unaffected. |

Use Node.js 24 with npm. The launchers install missing dependencies on first start, which needs internet access. Only the demo needs PostgreSQL 17 or 18. Press **Ctrl+C** in the server window to stop it and confirm with **Y** if prompted.

![Platform overview with synthetic accounts](docs/screens/platform.png)

## Start the pilot

See the [Sri Lanka medicine catalogue](docs/MEDICINES.md) for source dates, stock receipt checks and the one-time Supabase upgrade.

For permanent item numbers, batch receipts, stock counts, purchasing, barcode labels and reporting, follow the [inventory upgrade and branch guide](docs/INVENTORY.md). Existing dashboard installations with the completed medicine catalogue need files 06 and 07 for inventory.

For [billing, role permissions and pharmacist requests](docs/BILLING.md), run `npm run billing` and apply files 08 and 09 after inventory verification.

For [Centre Admin stock entry](docs/INVENTORY.md#centre-admin-deliveries), run `node scripts/admin-stock.mjs` and apply `.local/supabase/10-admin-stock.sql` after billing verification. Then run `node scripts/cashier-payment.mjs` and apply `.local/supabase/12-cashier-payment.sql` (includes 11) for [cashier billing](docs/BILLING.md#cashier-guide).

Centre admins can open **Reports → Centre sales**, choose a date range and select **Generate report**. [View sales by day, week, month or cashier](docs/RECEIPTS.md#centre-sales-reports), then print or download PDF, Excel or CSV. The new report queries and medicine catalogue use the [performance upgrade](docs/PERFORMANCE.md).

For [Receipts & Transactions](docs/RECEIPTS.md), run `npm run supabase:setup` and apply `.local/supabase/13-receipts.sql` after file 12, then `.local/supabase/14-cashier-history.sql` for cashier restrictions and centre approval. Existing branches keep their receipt numbers and history.

**Audit & performance** — After file 17, run **18-audit-performance.sql** and check **18-verify-audit.sql**. Super Admins can compare centres and inspect individual timelines. Centre Admins can review their own operations and alerts. See [report definitions and setup](docs/AUDIT.md).

**Team and administrators** — After file 15, apply **16-staff-management.sql** and **17-staff-usernames.sql** in order, run [Install Staff.bat](Install%20Staff.bat) on Windows and follow the [staff setup guide](docs/STAFF.md). Choose **Temporary password** for a suggested username, centre login email and WhatsApp draft, or configure email invitations. Centre Admins add staff through **Team**. Super Admins add administrators to one or more centres through **Administrators**. Existing verified accounts keep their passwords.

After file 14, apply **15-performance.sql** from `.local/supabase` before publishing this frontend. It adds smaller report and cashier queries, paged medicine searches and **Super Admin → System Health**. Generated PDFs, Excel files and CSVs stay on the device. See [deployment, measurements and testing](docs/PERFORMANCE.md).

Use Node 24.19.0, npm and PostgreSQL 17 or 18 with the PostgreSQL bin directory on PATH. Run as an ordinary user. The local profile needs no Docker, cloud login, card, external SMS, email or existing database credentials.

```sh
git clone -b feature/clinic-pilot https://github.com/jmniroshan99/Ceylon-Clinic.git
cd Ceylon-Clinic
npm ci
npm run pilot
```

Open [the local dashboard](http://127.0.0.1:5173/). Follow the Vite terminal URL if that port was occupied. Use **Switch role** at the bottom left or in the mobile menu. The local pilot automatically opens the platform owner at the root. A centre deep link first shows a local account selector. Do not expose this dev server through a tunnel or a public network. All local accounts are simulations, including the AAL2 claim. The local shim is compiled out of the hosted build.

For an immediate sale, switch to Cashier, open a zero-float shift, scan or type 1001 three times with Enter, press F8, then tender LKR 500. The receipt shows LKR 376.50 and LKR 123.50 change. The stock count falls from 10 to 7. No patient registration is needed.

![Cashier view](docs/screens/checkout.png)

### Local database lifecycle

The first start initializes a loopback PostgreSQL cluster under `.local/pg` with a generated password in `.local/password`, bound to port 56432. A different port can be chosen with CLINIC_PG_PORT before initialization. Stop the Vite terminal with Ctrl+C, then run `npm run db:stop`. Use `npm run db:start` to resume. To apply changed migrations from scratch, **npm run db:reset replaces the local pilot database and its demo edits**. It checks the running cluster's data directory first. It never connects to a hosted project.

### Verify locally

```sh
npm run db:start
npx playwright install chromium
npm run verify
```

The verification command builds, runs Vitest, resets only disposable test databases, checks access and transaction invariants, runs the isolated restore drill, runs Chromium journeys, tests SPA headers locally and scans tracked text and build artifacts for selected credential patterns. See `tests/browser` and `scripts`. Screenshots go to `.local/screens`. The GitHub workflow can be run on a PR or manually. Run `npm run types` against a freshly migrated pilot to regenerate the database row types.

## Design

```mermaid
erDiagram
  ORG ||--o{ BRANCH : has
  BRANCH ||--o{ SITE : maps
  BRANCH ||--o{ MEMBER : authorizes
  MEMBER o|--o| PERSON : links
  PERSON ||--o{ VISIT : attends
  VISIT ||--o| NOTE : releases
  VISIT ||--o{ RX : signs
  RX ||--o{ FILL : approves
  SALE o|--o{ FILL : pays
  SHIFT ||--o{ SALE : records
  ITEM ||--o{ BATCH : stocks
  SUPPLIER ||--o{ PO : supplies
  PO o|--o{ BATCH : receives
  BATCH ||--o{ MOVE : tracks
  SALE o|--o{ MOVE : posts
  BRANCH o|--o{ EVENT : audits
```

React and Vite serve public assets. TanStack Query keeps authenticated results in memory and separates users and branches. Only a language preference and a limited, non-clinical branch setup draft use browser storage. Branch staff sign in individually. A branch ID, role selector or hostname cannot authorize a hosted request. The database resolves the caller via Supabase Auth, checks membership and admin MFA, and restricts every supported operation in the gateway. Tables are in an unexposed schema with RLS and no grants to app roles. The definer functions are the security boundary and require review when adding operations.

The public endpoints return approved branch details and current queue numbers only. User sessions check authorization on each database operation. UI session refresh is every two minutes with a ten-minute idle lock. Database transactions serialize changes by branch. Sales use a client request UUID for retry, fixed-point server pricing, earliest eligible expiry and a single deduction at checkout. Pharmacist handover verifies payment without another deduction. Refunds retain the original sale, approver, timestamp and quarantine movements. The private bucket denies direct object access. Released documents in this version are rendered from scoped database rows.

## Milestones

- [x] Foundation with PostgreSQL migrations, synthetic identities, access tests, i18n, CI and local setup
- [x] Platform onboarding, inventory receipt, checkout, thermal print CSS, cash shifts and immutable application audit events
- [x] Scheduling, clinical notes, prescription release, partial dispensing, patient access and local OTP tests
- [x] Purchase orders, adjustments, inter-branch transfers, reporting, site registry and redacted audit filtering
- [x] Local build, responsive browser checks and synthetic PostgreSQL restore
- [ ] Run the real Supabase Auth, Storage and Edge integration in a connected project and verify two Netlify sites
- [ ] Complete owner, clinical, translation, accessibility, legal, privacy, reliability and security reviews before live use
