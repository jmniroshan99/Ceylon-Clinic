# Ceylon Clinic role guides

See the [billing upgrade, role matrix and cashier guide](BILLING.md) for the branch permission controls, held bills, payment approvals and pharmacy requests.

These are fictional accounts. In the local pilot choose **Switch role**. In the local Supabase profile use the matching email from the private login file. All examples use example.invalid. Never share credentials. For the hosted pilot, configure [staff invitations](STAFF.md) once and use synthetic accounts you control.

## Super Admin · owner

Open /platform. Choose the reporting dates. The summary counts active staff memberships and sums recorded net receipts. The chart always covers 14 days ending at the selected end date. Select a centre for alerts and scoped audit history. The latest reported build indicates activity from an authenticated client, not independent uptime monitoring.

Use **Add centre**, choose a new organisation or existing parent, enter branch details and an administrator email such as newadmin@example.invalid. Use a lowercase URL slug, such as cedar. Preview the setup and create the branch. Save draft retains only branch details until sign-out. Switch to New administrator to confirm access. Register hosts under Deployments. Suspend only after checking the branch and confirming a reason. Restore from the same screen. Previous records remain.

## Centre Admin · admin or other

In a pharmacy or combined centre, use **Inventory → Add stock** to [receive one batch](INVENTORY.md#centre-admin-deliveries) from the register or an existing product. Check the branch name before confirming.

Use the top left branch selector to choose Lotus Medical Centre or Lakeside Clinic. Fern Admin belongs only to Fern Pharmacy. Under Team choose Add staff, enter the name and email, choose a role and create the membership. Use the row menu to manage permissions, suspend access or resend a pending invitation. Use a separate account for patients. Only the platform owner can appoint another administrator.

Under Settings, set approved discounts, tax, warning threshold, hours and receipt header. Zero is the pilot tax default. Verify local rules before any live configuration. Under Receipts add or update consultation fees by service code, or approve a different cashier's full refund after reviewing it. Under Reports choose a date range and a report, then print or export. Keep exports private. Cash variance is counted cash minus expected cash. Review late reversals against their original shifts.

## Receptionist · reception

Use Patients to search by name, ID or mobile. Check duplicate warnings and use independent identity checks before linking a verified patient email. A shared number must never decide who owns a record. Optional numbers may be left empty. Use spare@example.invalid for a fresh patient link only if it has no staff role. One account can represent one patient per branch.

Use Book visit. Choose a doctor and a future 15-minute slot within the displayed schedule, or leave the time blank for a walk-in. Move a booked patient to Waiting on arrival. Record missed visits or cancellations from the queue. Only current in-consultation token numbers are shown publicly.

## Doctor · doctor

Use Add schedule to define availability in Sri Lankan time. The demo has an initial schedule and two visits. Select In consultation for an assigned visit. Sign one structured prescription per product using only synthetic instructions. Select the demo prescription item and quantity 10 for the partial-fill exercise. Review all details before confirming. An unallocated prescription may be amended with a linked correction. Earlier signed versions remain.

Use Complete visit to record allergies, vital signs with units, internal notes, follow-up and a separate patient-facing summary. Confirm release. Check the patient account for the summary and prescriptions. Never include private notes in the summary.

## Pharmacist · pharmacy

Under Purchasing create a supplier and request an order. An admin must approve the order before receipt. Use [Inventory → Stock in](INVENTORY.md) for a supplier invoice and multiple batches. For direct receipts use Receive stock. Reuse matching product details for a new batch. For CSV imports use the downloadable header, ISO dates and true or false for prescription-only. Enter a ceiling only after verifying it and set `ceiling_checked` to true for that row. Preview up to 100 rows. A rejected transaction rolls back the entire import.

Search by batch to recall, record a signed count adjustment or transfer units to another authorised branch. Inventory excludes expired, recalled and quarantined lots from available units. In Prescriptions, review the signed medicine and directions, approve 4 of 10 and confirm the 6 remaining. Wait for the cashier to collect payment. Check recipient and batch before Hand over. Print the instructions from the prescription. Do not hand over on a failed check.

## Cashier · cashier or till2

Open a shift manually or set the opening cash at your first payment. F2 focuses product search. Search by name, generic, item number or barcode. Choose the selling unit and tap **Add to bill**, or scan an exact barcode and press Enter. Check the strength, price and quantity. On a phone, **View bill** opens the current sale. If your shift is closed, you can open it with the bill in progress.

Use **Add to pending cart** for a reference item and **Request stock** to alert the pharmacist. Pending rows are excluded from payment. Ask a Centre Admin or pharmacist to receive missing stock. Choose the matching prescription token if available. A cashier may also record payment first and reserve the item for pharmacist handover. Check the receipt before collection. Choose a method on the bill or use F8 to open payment. For split payments enter the confirmed non-cash amount and remaining tendered cash. Card, bank and LankaQR are manual records. Confirm external settlement separately. After completing payment, print the receipt or find it under **Receipts** by number or product name.

For a lost response, retry the same request before navigating away. If the browser was closed, inspect Receipts and reconcile before starting another sale. Use Print receipt to choose 58 mm, 80 mm or A4. Reprints show COPY. Request a full reversal if needed. A different administrator approves it. Close the shift using the physically counted cash.

## Patient · patient or second

Open /c/lotus/patient and sign in with your linked account. Review appointments, released summaries, prescriptions and associated receipt totals. Book within the displayed schedule or cancel a future booking. Use Profile to change the display name or phone. A changed number requires fresh verification and never changes which records you can see. The local inbox is exclusively for synthetic testing. On a shared device sign out when finished.
