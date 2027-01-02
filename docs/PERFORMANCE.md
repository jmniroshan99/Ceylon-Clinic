# Ceylon Clinic performance and storage

## Installing the update

For an existing Supabase SQL Editor installation through file 14, run `npm run supabase:setup` and execute only `.local/supabase/15-performance.sql` as the project owner. Expect `performance_installed = true`. The installer checks the prerequisite, takes an advisory lock and applies the changes in one transaction. CLI-managed projects should use the corresponding incremental migration `20270101001800_performance.sql` through their usual migration workflow. Use one method. Build and publish the frontend after the database upgrade. See [Supabase setup](SUPABASE.md).

The migration keeps existing transactions, uploaded documents, catalogue data and permissions. It adds indexes and replaces selected private functions. Schedule installation outside busy periods because index creation takes locks. Old clients that omit the report type retain their existing response. Rolling the frontend back does not require dropping tables or resetting data. Use synthetic records until hosted authorization and operational checks are complete.

## What stays on the device

Receipt PDFs and centre reports are built from authorized transaction data in the browser. Print previews use a temporary document copy. CSV and Excel downloads are assembled in a worker, then downloaded with a temporary object URL. The app releases these URLs and terminates finished workers. PDF rendering yields between groups of rows. Exports still check permission and record an audit event. No generated PDF, Base64 copy or public download URL is written to PostgreSQL or Supabase Storage.

The original receipt, line prices, taxes, payment data, request identity and adjustments remain in the database. Opening WhatsApp, Gmail or the system share sheet is a user action. Shared files can leave the device through the service selected by the user. Existing supplier uploads and clinical attachments are separate from generated documents.

## What changed

- The centre report sends its type, dates and grouping. PostgreSQL aggregates one series. Full reversals and accepted partial refunds use the approval day. Dates use inclusive Colombo days with an exclusive next-midnight upper bound. Payments show 100 rows at a time using the timestamp and receipt number as a cursor. CSV export reads up to 2,000 payments per page plus a lookahead row. Printing payments covers the visible page.
- Dashboard trends use grouped flows instead of separate scans for each day. The existing branch/time and barcode indexes are reused. New partial indexes cover reversals, accepted partial refunds, positive credit and failed audit events. The benchmark compares a date conversion in the filter with an indexed timestamp range.
- The cashier view excludes the underlying sales ledger. The first stock page contains 64 active items plus pinned products for workflows such as held bills, services and prescriptions. Smaller branches search locally. Larger branches use paged lookups with a 200 ms typing delay. Enter bypasses the delay. The reference register returns 25 records per page. Branch inventory uses current stock, the latest received lots and separate dated movement and sales queries. Cart quantity edits remain local. Checkout totals and eligible batches are checked by PostgreSQL.
- Memory caches have a 30-minute freshness window for register pages, five minutes for billing settings, two minutes for reports, 30 seconds for overview data and 15 seconds for stock. Explicit refresh and related writes invalidate or refetch results. Cached data is partitioned by identity and workspace and cleared on sign-out or access changes. Receipt searches and clinical rows have no inactive cache retention. Canceled searches use abort signals. Read timeouts offer retry. A failed checkout retains its request ID for reconciliation. Offline writes remain disabled.
- The startup icon fades when React is ready and respects reduced motion. Translation files and the receipts workspace load on demand. In-app errors have a retry control.

## System Health

As Super Admin open **System Health**. Refresh updates the last successful check, database size, table and index storage, estimated row counts, audit size, failed audit actions for 24 hours and sequential scan counters. These are PostgreSQL statistics. Row estimates can lag recent imports. A sequential scan alone does not prove a slow query. Investigate recurring high scan volume with plans on a test copy. No hosting plan limits, object-storage quotas or latency measurements are inferred. No automatic record cleanup is scheduled.

## Measurements

Local Windows and PostgreSQL, with three synthetic centres. The SQL benchmark adds 10,000 synthetic medicine items and batches and 100,000 sales spanning 365 days to the same fixture branch. It measures three authenticated RPC calls per case, including local serialization, parsing and audit. The table reports medians and uncompressed JSON data bytes excluding the response envelope. The baseline was commit `e3bbfc3`.

| Operation | Before | After | Before bytes | After bytes |
| --- | ---: | ---: | ---: | ---: |
| Seven days by day | 517 ms | 7 ms | 1,608,945 | 786 |
| All fixture dates by month | 2,458 ms | 112 ms | 18,519,300 | 1,488 |
| Branch overview | 1,088 ms | 29 ms | 2,346 | 2,347 |
| Cashier stock | 2,135 ms | 41 ms | 4,600,709 | 26,717 |

In one EXPLAIN ANALYZE comparison the date-cast filter scanned the entire sales table in 214.755 ms. The equivalent range used the existing receipt_branch_time index in 1.383 ms. Both selected 1,958 rows.

Playwright Chromium on the local Vite pilot measured a single baseline run and the median of three updated runs. The small browser fixture uses the original sample products, then adds 10,000 medicines for the last three rows. The timing includes browser automation and rendering. Some interactions overlap unrelated dashboard activity.

| Browser operation | Before | After |
| --- | ---: | ---: |
| Startup to interactive workspace | 5,858 ms | 1,862 ms |
| First report screen | 915 ms | 1,000 ms |
| Reopen report | 153 ms | 107 ms |
| Local product search | 67 ms | 44 ms |
| Add to cart | 104 ms | 71 ms |
| Local barcode | 62 ms | 60 ms |
| Complete sale to receipt | 216 ms | 207 ms |
| Large branch text search | — | 357 ms |
| First remote scan | — | 245 ms |
| Repeated scan | — | 76 ms |

Opening and revisiting the report needed one report RPC in total instead of two. Checkout still used two calls including the inventory refresh. Local cart edits used zero. Large text searches issued two calls for stock and reference matches. The first remote scan used one and the repeated scan used zero. First report render was slower on the small fixture despite lower database work at scale. The browser heap snapshot after checkout changed from 31,777,736 to 25,332,296 bytes. This is a point sample with variable garbage collection.

For matched production builds without Supabase environment variables, raw initial JavaScript changed from 584,369 to 462,811 bytes. Total JavaScript increased from 1,678,439 to 1,723,595 bytes including the worker and deferred chunks. The workspace build with Supabase configured had a 682.76 kB entry chunk (205.09 kB gzip). It still produces a chunk-size warning and a warning about mixed static and dynamic JsBarcode imports.

## Reproducing locally

Use an isolated checkout, with the local PostgreSQL tools on PATH, dependencies installed and Playwright Chromium available. Run these sequentially. The scripts recreate the local synthetic databases named `performance`, `checks` and `browser`. They check the local data directory and do not connect to hosted Supabase.

```sh
npm run db:start
npm run verify
node scripts/performance.mjs
node scripts/performance-browser.mjs
npm run db:stop
```

Results are in `.local/performance.json` and `.local/interactive.json`. The browser benchmark checks the report download, looks for uploads and encoded PDFs in network traffic, tests System Health at phone width, verifies an item outside the first page and scans it twice. It discards a successful payment response and delays the retry by 280 ms. Both requests must carry the same ID and stock must fall by exactly two. The database suite separately tests two cashiers competing for the last unit, approvals, isolation, restore and repeated installer execution.

## Remaining limits

The measurements are local observations. Hosted latency, cold starts, network conditions and low-end mobile hardware can change them. The large sales fixture uses simple single-line sales. It does not model every clinical or retail workload. Inventory management still loads the branch item and batch lists and document metadata for cross-item editing, valuation and stock reconciliation. Older clients and non-cashier tills retain the compatibility path. Large exports still require browser memory for the complete output. Limit date ranges on low-memory devices. Check actual Supabase usage before sizing a live deployment.
