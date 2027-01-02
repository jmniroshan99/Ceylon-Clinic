# Ceylon Clinic billing upgrade

Use synthetic records for the pilot. The bundled NMRA snapshot is a dated reference. A catalogue match alone supplies neither a branch price nor a pharmacist's decision.

## Upgrade an existing branch

1. Back up the intended Supabase project and check the existing installation. If the dashboard installation already passed **07-inventory-verify.sql**, continue here. For an earlier installation follow [Supabase setup](SUPABASE.md) through the inventory step first.
2. Run `npm run billing` from the project root to regenerate just the two billing files. This leaves owner and connection settings intact.
3. In the [project SQL editor](https://supabase.com/dashboard/project/vuibsukzfsahzhjzetng/sql/new), run the entire local file `.local/supabase/08-billing.sql` as project owner. It extends the existing schema, replaces the application gateway and adds private tables. It does not add sales, sample medicines, accounts or stock. It is safe to rerun on the same version.
4. Open a separate query and run `.local/supabase/09-billing-verify.sql`. Expect seven true values. They check table privacy, function access, payment totals, stock and independent approvals. Investigate a false result before any trial sales.
5. For a project managed with CLI migration history, apply the tracked `20270101001200_billing.sql` migration once using that workflow. Skip the duplicate dashboard installation. Keep the verification step.
6. Reload the updated frontend and sign in again. Check the branch, staff permissions, receipt layout, payment methods, opening float and actual stock. Pilot tax and discount default to zero. Review applicability before changing them.

## Default permissions

| Account | Branch access | Billing and cash | Additional responsibilities |
| --- | --- | --- | --- |
| Super Admin | All centres, aggregate data | Revenue, payment totals, outstanding credit | Plan labels, credit availability, catalogue holds, deployments, status and audit |
| Admin | Own branch | Receipts, settings, independent refunds and cash approvals, optional POS | Team, suppliers, purchases, inventory, [single-batch receiving](INVENTORY.md#centre-admin-deliveries), prices, reports and audit |
| Pharmacist | Assigned branch | Optional POS | Requests, stock receipt, prescription approval and handover |
| Cashier | Assigned branch | Own shift, carts, receipts, payments and refund requests | Stock and prescription review requests |
| Receptionist | Assigned branch | Add a consultation fee, optional service-only POS | Appointments, patient registration, queue and appointment slips |
| Doctor | Assigned visits | Attach a consultation service | Diagnosis, laboratory request, consultation, follow-up and signed prescriptions |
| Patient | Own linked account | Linked receipt summaries | Booking, released summaries and prescriptions |

Under **Team → Staff permissions**, expand a staff member and remove unnecessary View, Create, Edit, Approve, Print, Export or Refund rights. These switches restrict built-in roles. Removing View disables branch operations. The server checks permissions on each request. Sign in again to refresh navigation. A cashier cannot be granted prescription approval or refund approval through this screen. Administrator accounts and patients have fixed permissions. Finish shifts and resolve pending approvals before restricting or suspending access.

Use **Settings** to enable admin or pharmacist checkout, choose electronic payment methods, add a PNG logo and set receipt text. Use **Team** for service-only receptionist payments. Super Admin can set a plan label and enable the credit feature in the centre detail panel. The branch admin must also enable customer credit and approve a customer limit under **Receipts**. The default limit is zero. Plan labels do not initiate subscription payments.

## Cashier guide

For the synthetic pilot, apply [upgrade 12](SUPABASE.md) after Centre Admin stock entry. It includes upgrade 11. New Centre Admin products linked to unflagged register entries in the app’s I or II A categories default to direct billing. The upgrade also corrects untouched products created via **Add stock** with that automatic restriction. It skips holds, existing prescriptions and edited products. Matching review requests close and the audit log records each correction. Verify current classification, pricing and dispensing requirements separately before any live use.

- Sign into the assigned branch and use **Add to bill** for available stock. A cashier with normal Create access can take payment directly. Choose **Cash**, **Card**, **LankaQR** or **Bank** on the bill, or use **Checkout** for the full method list enabled by the centre.
- On the first cashier payment, enter the actual opening cash if the drawer starts above LKR 0. The shift opens when payment succeeds. **Open shift** is also available before the first transaction.
- Cash defaults to the exact total. For a non-cash payment, check the external confirmation before marking the payment received. This app only records the transaction. To split a bill, enter the non-cash portion and check the automatically calculated cash balance. Approved customer credit is limited to the available balance.
- For prescription items, use an existing approved token if available. Otherwise a cashier can collect payment and reserve stock for pharmacist handover. The receipt identifies the reserved lines. A paid receipt alone cannot authorise dispensing. Use the refund workflow if the prescription cannot be matched.
- Use **F2** to search by name, item number, generic, strength or barcode. **Enter** selects a unique match. Check the product, unit and price before using **Add to bill**. Use the star for device-local favourites.
- For a catalogue-only product use **Add to pending cart** to keep it in the draft. Use **Request stock** to notify the pharmacist in the app. Use **Request review** for a prescription. Pending rows have no selling price and contribute zero to the total. Removing a pending row leaves a sent request in the pharmacy queue.
- Use **Refresh stock** or return to the tab. Pending carts and the pharmacist inventory check for changes every 30 seconds while visible. After receipt, choose **Review product** and select the correct product or authorised approval token. Never treat a reviewed request as a prescription approval.
- Select a customer with **F6** or leave **Walk-in customer**. Use a unique nonclinical display name. Customer labels are separate from linked patient identities. Choose a consultation token when billing a visit.
- Use **F4** to hold the bill on the server before navigating away. **Held bills → Resume** restores only your own branch drafts. A resumed draft is removed on successful payment or cancellation. Re-hold it to save edits. Stock stays available to other tills until payment commits. If a bill changes elsewhere, refresh and check the current record.
- Use **View bill** on a phone. Check quantities, any approved discount, tax and LKR total. **F8** or **F9** opens payment. Select exact cash or a denomination. For a split payment enter the amount received electronically, then confirm the remaining cash and change. Verify electronic settlement independently. This pilot records cash plus one other method per bill.
- Select **Complete sale** once. If the response is lost use **Retry** with the original request. Check **Receipts** before starting a replacement sale. Print with **F10** or **Print receipt** and choose 58 mm, 80 mm or A4. Select Save as PDF in the browser print dialog for a download. Reprints show COPY.
- **[Receipts & Transactions](RECEIPTS.md)** supports invoice, customer, date and product searches. Admins can filter by cashier. Cash collections reduce existing credit balances. Full returns require a different admin and put returned stock in quarantine. Partial refunds apply to cash-only sales as monetary adjustments. They do not receive goods back into stock. Reconcile any physical returns separately.
- Request an expense or withdrawal in **Shift tools** as a cashier. A different administrator reviews it under **Receipts → Cash journal**. Resolve open requests before closing. Count cash and close the shift. The centre admin can review the closed shift in **Cash journal**. Review later reversals against the original shift.

## Share a receipt

Select WhatsApp or Gmail after checkout or from an existing receipt. Check the summary, optionally enter and confirm the recipient, then open the draft. Review the recipient in the destination app and send it there. Sri Lankan numbers such as 077 123 4567 are converted to international format. Opening the draft passes the summary and any entered recipient to that service in the URL, which may be saved in browser history. The summary omits customer names, staff names and product details.

For a full bill, use **Share PDF** on devices with file sharing, then choose the app and recipient in the device share sheet. Alternatively, select **Download PDF** and attach the file manually. The app generates an A4 copy in the browser. If generation fails, use **Print receipt** and save as PDF. The file contains the full receipt, including item and customer details. Confirm the customer wants it, check the recipient and remove temporary downloads on shared devices.

Preparing a share uses the existing Print permission and audit event for that receipt. The event records preparation, with no recipient or message in the request. It cannot confirm delivery. No messaging credentials, public storage or database upgrade are needed.

## Pharmacist and clinic guide

Review **Prescriptions → Paid reservations**. For a matching signed prescription choose **Approve quantity**, select the **Paid receipt** and verify the customer, item, quantity and prescription. Only a valid unused reservation in the same branch can be linked. Then use **Hand over** after the usual checks. The sale allocates stock once at payment. Linking the receipt and handing over leave stock and tender totals unchanged. If there is no matching signed prescription in this branch, keep the item on hold and arrange a refund when needed. This pilot has no external prescription integration.

In **Inventory → Cashier requests**, use **Review product** to locate a requested catalogue entry or existing branch item. Verify the physical product and [receive the batch](INVENTORY.md). Record the actual lot, expiry, quantity, verified price and classification. Check the visit and prescription before approving a fill under **Prescriptions**. Mark a request reviewed after handling it. A product-level request contains no patient identifier. Verify the correct patient and token separately. Expired, held, recalled and quarantined quantities remain unavailable.

Use **Deployments → Medicine catalogue** as Super Admin to place or release a global sale hold for a registered item number. This internal control leaves the source register unchanged. Review current regulator data independently.

Doctors can record a diagnosis and a laboratory request in the assigned appointment. This stores an internal request. External laboratories receive no automatic messages. Doctors or receptionists can select an active consultation service configured by the admin under **Receipts → Service fees**. Receptionists can print the appointment slip. Review the token and appointment date at the till.

## Deployment and remaining checks

Use the existing Netlify configuration on the intended GitHub branch. The build uses Node 24.19.0, `npm run build` and `dist`. Supply only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` to the client build. Keep public registration disabled, preserve MFA, configure approved sign-in redirects and add each hosted branch domain in Deployments. Test direct links, access isolation, checkout, retries, returns, backup restoration and a physical printer with synthetic data. See [Operations](OPERATIONS.md) for hosting and recovery checks.

Use `npm run verify` to rebuild and exercise isolated test databases, synthetic browsers, static hosting and the credential scan. The synthetic pilot at port 5173 and Supabase client at port 5174 use separate databases. Never apply synthetic fixtures to the hosted project.

No external payment processing, automatic bank refunds, SMS delivery, plan collection or live regulator synchronisation is enabled by this upgrade. Set up any required provider separately and confirm costs and quotas. Supabase Auth remains the source for failed sign-in events before the application has a session. Keep real patient data out until hosted security, clinical, regulatory and operational reviews are complete.
