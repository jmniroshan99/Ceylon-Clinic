# Ceylon Clinic inventory

For reviewed non-medicine products, sealed packs, equipment and stockless services, use the [retail workflow and verification guide](RETAIL.md). It describes the 19-series upgrade, centre-specific stock, transfers and report scope.

## Upgrade an existing Supabase dashboard installation

1. Confirm that [the catalogue import](MEDICINES.md) through 05-medicines-finish.sql completed with 6,647 entries. Keep a database backup and schedule a quiet minute for the item table lock.
2. Run `npm run inventory` from the repository root. This only writes two local files in `.local/supabase/`. It leaves the earlier scripts and environment settings alone.
3. As the project administrator, paste **06-inventory.sql** into a blank Supabase SQL Editor query. Run once. Expect `numbered_medicines = 6647`. The upgrade applies the schema, numbers, permissions and functions together. A failure rolls the transaction back. The script checks for the installed version before retrying.
4. In a second blank query, run **07-inventory-verify.sql**. All seven checks should be true. If any fail, keep the branch in testing and investigate the named check before receiving goods.
5. Refresh the updated app and sign in again. Open Inventory at a combined centre or pharmacy. The Super Admin uses /platform/stock.

Do not repeat the base installation, owner bootstrap or catalogue import for an existing completed setup. Projects using CLI migrations instead should apply the reviewed `20270101001100_inventory.sql` after the catalogue migration through the same CLI workflow. Avoid mixing dashboard and CLI migration histories.

## Centre Admin deliveries

After [billing verification](BILLING.md) through 09, run `node scripts/admin-stock.mjs`. Apply `.local/supabase/10-admin-stock.sql` in a new SQL Editor query and check all three results are true. CLI installations use the corresponding migration after billing.

1. Sign in as the Centre Admin of a pharmacy or combined centre. Check the branch name. In **Inventory**, select **Add stock** or press **F4**. You can also select **Add stock** beside a medicine or existing item.
2. Search by name, item number or barcode. For a first delivery from the register, match the registration to the pack. Check the suggested strength and unit against the label, correct them if needed and fill any blanks. Enter the selling price per unit, optional barcode and any applicable price ceiling. After [upgrade 11](SUPABASE.md), eligible Centre Admin catalogue products default to direct cashier billing in the pilot. Check the product settings before use. For special pack sizes or sealed boxes, set up the product and pack factors first.
3. Enter the batch, expiry, quantity and cost per base unit in LKR. The form suggests the latest available purchase cost for the same item in this branch and shows the receipt reference and date. Check it against the new invoice and edit as needed. Check the before and after counts, confirm the details and select **Confirm stock**. Save the receipt reference. Each batch needs its own number.
4. Select **Same product, new batch** to keep the item and enter fresh delivery details. Choose **Add another product** to switch items or **Done** to finish. Cashiers can use **Refresh stock** in Point of sale. Stock receipt leaves prescription approvals and catalogue holds in effect.

## Pharmacist receiving

- In **Purchasing**, add a supplier. In **Inventory → Medicine catalogue**, search for a registration, product or item number. Expand the row to see the source. Flagged entries remain review-only. Use **Add to inventory** for an eligible product, or **Add product** for an independent product. Adding a product creates zero units.
- Enter the verified strength, base unit, price per base unit and pack factors. Use the smallest whole unit you count. One box of 10 strips of 10 pieces is 100 pieces. Create a separate variant for a different pack. Mark a sealed pack before receiving it. Changing the base unit or pack factors after receiving requires another variant.
- Open **All items → Details** to print a Code 128 label, request stock, see the ledger or view batches. An admin approves purchase requests in **Purchasing**. No orders go to suppliers automatically.
- As the assigned pharmacist, use **Stock in → Goods received note**. Select the supplier and optional approved order. Enter the invoice details, batch, expiry, quantities, gross line cost and line discount in LKR. Bonus units count toward inventory and reduce the calculated average unit cost. Save a draft, submit for pharmacist approval or confirm the completed receipt. Only completion changes stock. Unused completed receipts can be reversed with a reason. Correcting a used lot requires a separate recorded movement.
- At checkout, scan the item number or manufacturer barcode, or search by name or numeric suffix. Confirm the correct pack size. Five boxes of 100 give 500 units. Selling two strips of 10 plus five pieces leaves 475. Eligible stock is allocated in earliest-expiry order at checkout. Prescription lines require the existing approval workflow.
- **Stock count** records a physical quantity. **Stock adjustments** takes a signed difference. Both need a reason and a separate approver. A changed balance invalidates a pending count. Use **Returns** for supplier returns. Full customer reversals create quarantined batches. Transfers require a pharmacist assigned to both active branches in the same organisation.

## Access and reporting

Set branch expiry warnings in Settings. A product can override the warning period and critical period. A blank warning uses the branch setting. Newly created branches default to 90 days and products default to 30 critical days. The overview uses eligible stock to calculate available units, cost and potential profit.

The Super Admin can choose Purchase orders or Stock history from the inventory report selector. Orders and movements use the selected date range. Adjustments remain with an authorized branch approver to keep the owner account separate from branch staff.

The owner monitors products, sales volumes, stock valuation, adjustments and transfers across centres, and can maintain product records. Centre Admins can receive a single batch in their own branch. Pharmacists handle supplier invoices, multi-line goods received notes and prescription approvals. Branch admins can enable checkout for admins or pharmacists, pharmacist price changes and separate pharmacist approval of adjustments in Settings. These switches default off. A seller cannot approve their own refund. Cashiers have no purchasing cost or inventory export access.

Stock lists show current balances. Period reports default to the last 30 Colombo calendar days. The sales and profit report estimates gross profit using allocated batch cost and proportional discounts, excluding reversed sales and tax. Supplier purchase totals cover completed GRNs. A review flag marks three or more non-sale removals in the selected period for human investigation. The stock history on the owner screen covers transfers and adjustments. Branch users can check the full movement history. The audit log also records failed actions. Older movements may lack before and after balances.

The grid supports CSV, Excel and Print / PDF using the browser's Save as PDF option. Columns and category selection persist locally. F2 focuses search, F3 adds a product, F4 opens Add stock for Centre Admins or receiving for pharmacists, F6 opens batches and F8 reviews a sale. Escape closes dialogs. Receipt paper options are 58 mm, 80 mm and A4.

## Pilot scope

- Use synthetic transactions. The catalogue is a dated reference. Verify the product, pack, registration, restrictions, price limits and recalls independently before use. Numbering a row conveys no approval or on-hand stock.
- The original 6,647 reference numbers follow source order. Preserve their mappings when refreshing the catalogue. New rows use database counters. Additional branch variants receive distinct numbers. Existing quantities, reorder levels, prices and expiry settings stay in place.
- The base unit is an integer. Use millilitres or grams where finer counting is needed. The receipt records actual discounts and purchase cost. Product metadata for wholesale pricing, discounts and tax does not override branch checkout settings. Batch costs round to two decimal places.
- The compact attachments accept PNG product photos up to 48 KB and PDF, JPEG or PNG invoices up to 80 KB. The existing RPC size limit applies to the entire submission. Use separate notes for larger deliveries. Manual receipts and CSV import remain available separately from GRNs. They do not create supplier invoices.
- Filtering and pagination run on the branch snapshot. Load-test larger histories before live use. Run `npm run verify` against the isolated local test databases to check the migration, rollback protections, permissions, stock arithmetic, browser flows and production build.
