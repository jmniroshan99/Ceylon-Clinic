# Receipts & Transactions

Open **Receipts** in the branch sidebar. This pilot uses synthetic records. Cashiers see their own receipts. Centre admins see their branch and can filter by staff. The platform owner retains the existing aggregate dashboard and audit access.

## Install on a pilot

- Existing Supabase SQL Editor installation through file 12 — run `npm run supabase:setup`, then run only `.local/supabase/13-receipts.sql` in a new SQL Editor query. Check for `receipts_installed = true` and refresh the app. The file can be retried. Until installed, the previous list remains available.
- Migration-managed installations — apply `20270101001600_receipts.sql` after the cashier payment migration using your existing migration process. Choose one installation method.
- Fresh local databases include the migration. For an existing local pilot through file 12, start the database, generate the SQL file as above, and apply it to the local pilot using a PostgreSQL client. No reset is needed.

## Find or share a bill

Use **F2** or **/** to focus search. Type a receipt number, invoice, item number, barcode, medicine, customer or cashier. Select a suggestion or press Enter for all matches. Dates use Colombo time and include both endpoints. Split payments appear under each applicable tender and the split filter. The reversed filter includes approved full refunds.

Open a row to see its receipt and transaction history. The three-dot menu includes PDF, sharing and actions allowed for that sale. **F10** prints the open receipt. Copies use the receipt's original prices. Print and share preparation use the Print permission. Enter and confirm the recipient or select a recipient in the destination app. No automatic sending occurs. The text excludes names of customers and medicines. Review the full PDF separately before sharing.

## Reconcile and refund

- The first four cards describe today. The pending count spans all dates. Net sales deduct full reversals and approved partial refunds on the day processed. The average uses original completed bill totals. Collections use net cash and external tenders plus confirmed credit collections, less refunds. Outstanding credit is excluded from collected funds.
- Filters, analytics and reports group by the original receipt date. They reflect subsequent adjustments on those receipts. Top products count original units sold on unreversed bills. Comparison with today's cards can differ for refunds and collections processed on another day.
- **Cash journal** lists authorized open shifts and shifts closed within 30 days. Expected cash includes the opening float, cash sales and confirmed collections, less reversed cash, approved partial refunds, withdrawals and expenses. The variance is counted cash less expected cash. Missing counts display a dash. Pending entries have no impact until approved.
- For an eligible cash-only sale with an open shift, choose **Partial refund**, enter quantities and a reason, review the calculated amount, then request approval. A different admin approves or rejects it under **Cash journal**. The server validates cumulative quantities and prorates the original discounts and tax to cents. Prior amount-only refunds cannot be assigned to items automatically. Partial adjustments never add stock.
- For an unadjusted sale choose **Request full refund**. A different admin reviews the request and confirms reversal. The original quarantine controls apply. Review stock returns separately.
- Admins with Export access can download filtered PDF, Excel and CSV reports. Shift reports include entire shifts containing matching receipts. Reports omit individual product names, customer details and clinical records. PDF report headings are in English. Excel and CSV use the selected interface language. Exports and print actions are audited.

Use **Refresh** after another staff member approves an adjustment. Use **New sale** to return to checkout if the branch grants POS access.
