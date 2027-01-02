# Receipts & Transactions

Open **Receipts** in the branch sidebar. This pilot uses synthetic records. Cashiers see **Previous bills** with their own individual receipts, including completed sales from earlier today. Their history and POS omit daily totals, receipt counts, journal reports, expected till balances and payment analytics. They can still count and close their shift. Centre admins see their branch and can filter by staff. The platform owner retains the existing aggregate dashboard and audit access.

## Install on a pilot

- Existing Supabase SQL Editor installation through file 13 — run `npm run supabase:setup`, then run `.local/supabase/14-cashier-history.sql` in a new SQL Editor query. Check for `cashier_history_installed = true` and refresh the app. If upgrading from file 12, install file 13 first. File 14 enforces the cashier restrictions in the database.
- Migration-managed installations — apply `20270101001600_receipts.sql` and then `20270101001700_cashier_history.sql` after the cashier payment migration using your existing migration process. Choose one installation method.
- Fresh local databases include the migration. For an existing local pilot through file 13, start the database, generate the SQL file as above, and apply it to the local pilot using a PostgreSQL client. No reset is needed.

## Find or share a bill

Use **F2** or **/** to focus search. Type a receipt number, invoice, item number, barcode, medicine, customer or cashier. Select a suggestion or press Enter for all matches. Dates use Colombo time and include both endpoints. Split payments appear under each applicable tender and the split filter. The reversed filter includes approved full refunds.

Open a row to see its receipt and transaction history. The three-dot menu includes PDF, sharing and actions allowed for that sale. **F10** prints the open receipt. Copies use the receipt's original prices. Print and share preparation use the Print permission. Enter and confirm the recipient or select a recipient in the destination app. No automatic sending occurs. The text excludes names of customers and medicines. Review the full PDF separately before sharing.

## Reconcile and refund

- On a cashier receipt choose **More options (…) → Request full refund** or **Partial refund** when eligible. Enter a reason, review the amount and select **Send to centre admin**. Submitting a request leaves stock and payment unchanged.
- In the same centre, a different administrator opens **Receipts → Refund requests → More options (…) → Review refund**. Choose **Approve refund** or **Reject**. Both Refund and Approve permissions are required. Refresh the receipt to check the decision in **Transaction history**. These requests stay inside the app.
- On the admin dashboard the first four cards describe today. The pending count spans all dates. Net sales deduct full reversals and approved partial refunds on the day processed. The average uses original completed bill totals. Collections use net cash and external tenders plus confirmed credit collections, less refunds. Outstanding credit is excluded from collected funds.
- On the Receipts page, filters, analytics and reports group by the original receipt date. They reflect subsequent adjustments on those receipts. Top products count original units sold on unreversed bills. Comparison with today's cards can differ for refunds and collections processed on another day.
- **Cash journal** lists authorized open shifts and shifts closed within 30 days. Expected cash includes the opening float, cash sales and confirmed collections, less reversed cash, approved partial refunds, withdrawals and expenses. The variance is counted cash less expected cash. Missing counts display a dash. Pending entries have no impact until approved.
- For an eligible cash-only sale with an open shift, choose **Partial refund**, enter quantities and a reason, review the calculated amount, then request approval. A different admin approves or rejects it under **Cash journal**. The server validates cumulative quantities and prorates the original discounts and tax to cents. Prior amount-only refunds cannot be assigned to items automatically. Partial adjustments never add stock.
- For an unadjusted sale choose **Request full refund**. A different admin reviews the request and confirms reversal. The original quarantine controls apply. Review stock returns separately.
- Admins with Export access can download filtered PDF, Excel and CSV reports. Shift reports include entire shifts containing matching receipts. Reports omit individual product names, customer details and clinical records. PDF report headings are in English. Excel and CSV use the selected interface language. Exports and print actions are audited.

Use **Refresh** after another staff member approves an adjustment. Use **New sale** to return to checkout if the branch grants POS access.

## Centre sales reports

Sign in as a centre admin and select the branch. Open **Reports → Centre sales** to see the last seven days. Choose a preset or enter an inclusive date range and select **Generate report**. Switch between daily, weekly, monthly and cashier views. Dates use Asia/Colombo. Weeks start on Monday. The first and last periods include only the selected dates. Only periods with activity appear.

Gross sales use billed totals after discounts, including tax and credit sales. Receipt counts include original completed bills. Net sales subtract full reversals and approved partial refunds on the day of approval, even when the original bill was issued earlier. A period with refunds alone can have negative net sales. Pending and rejected requests have no effect.

Use **Print** for a paper copy or download PDF, Excel or CSV with the relevant branch permissions. The cashier breakdown includes staff names. Reports exclude patient details. Switching centres resets the report to the new branch. Cashiers retain their individual bill history only.
