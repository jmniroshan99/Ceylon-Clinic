# Verification record

**Scope** · Windows local pilot with fictional data, Node 24.19.0, PostgreSQL 18 and Chromium. No vendor-hosted verification is implied.

## Checks performed

- A new clone at 23efb00 ran npm ci, npm run db:reset, npm run types and npm run verify on a separate loopback PostgreSQL cluster. The generated types matched. The cluster stopped after verification. Subsequent checkout retry and receipt capture refinements were rerun in the working tree.
- The production build ran TypeScript strict checks and Vite bundling. A loopback host read the configured security headers and fallback. Chromium checked /platform, /c/lotus, /c/lotus/pos and /c/lotus/patient. The hosted bundle denied access before sign-in. A pattern scan covered the tracked text and built assets, including development-only markers.
- Six Vitest tests checked the date boundary, mobile normalization, form labels, disabled and exhausted gateway conditions, mocked SMSlenz POST and timeout cancellation. No provider call or real SMS was made.
- Database suites ran as simulated authenticated callers under the migrations. They covered access and MFA claim checks, suspension of an active account, private table denial, branch separation, transactional retry, last-unit concurrency, refund approval, quarantine, clinical ownership, partial dispensing, failed audit events, shared phones, OTP replay, expiry, attempt limits, concurrent verification, booking conflicts, site mapping, reported build, purchasing, FEFO, transfer, recall, split payment and inventory counts.
- A pg_dump and pg_restore exercise in disposable local databases compared 68 receipts, LKR 100,518.90 net, 209 movement ledger units and 209 inventory units. All counts matched. The temporary dump was removed.
- Eight Chromium journeys checked centre creation, stock receipt, shift opening, three-language checkout, receipt print media, clinical release through handover, mobile phone verification and offline status. The English checkout intercepted a committed transaction's response, aborted the connection and retried. The separate database test compared the original and retried receipts. Desktop POS and mobile checks used 1366 × 768 and 360 × 800.

## Visual evidence

[Overview](screens/platform.png) · [Mobile overview](screens/mobile.png) · [Cashier](screens/checkout.png) · [Dispensing](screens/dispensing.png) · [Mobile patient portal](screens/patient-mobile.png)

| English | සිංහල | தமிழ் |
| --- | --- | --- |
| ![English receipt](screens/print-en.png) | ![Sinhala receipt](screens/print-si.png) | ![Tamil receipt](screens/print-ta.png) |

Screenshots use seeded and test-created records. The pilot's initial three branches become four in tests that create Cedar Pharmacy. Invoice numbers and dates reflect the disposable test run.

## Limits and required follow-up

- No linked Supabase project or Netlify team was available. The CLI-free pilot uses real SQL with a local Auth and Storage schema shim. Docker was unavailable. The Supabase-specific provisioning script, production authentication, TOTP enrollment, Edge deployment and two separately hosted sites require an integration run. No live URLs or hosted security claims are asserted.
- The local OTP inbox and mocked delivery contract passed. The optional SMSlenz path requires credentials, recipient consent, an approved sender, confirmation of OTP trial eligibility, a dedicated free-only balance, a cap and an expiry. Keep delivery off otherwise.
- The interface uses browser printing and locally bundled fonts. Physical thermal printers, scanner hardware, A4 pagination, full WCAG conformance and native-speaker sign-off remain unverified. Some operator and report terminology stays in English. No real patient information was used.
- The pilot works at branch scale. Bulk historical reads, audit growth, row locking, recovery, access revocation during long-lived browser sessions, deployment availability and abuse resistance need a production capacity and security review. Clinical notes remain database records. Private object uploads are deliberately closed. Signed corrections apply to unallocated prescriptions. Full reversals quarantine returned units and need manual physical review.
- The application audits gateway events, including failed business operations. Provider authentication failures, database-owner activity, physical printing and external payment settlement are outside that trail. See [operating procedures](OPERATIONS.md) for recovery, deployment and compliance checks.
