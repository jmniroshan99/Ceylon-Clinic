# Pharmacy retail and services · upgrade 19

This pilot uses synthetic stock and transactions. The references are real register extracts and generic labels. A reference says nothing about current shelf availability, lawful supply, verified pack contents, current prices or service authorisation. All 1,685 references start pending. Imports create zero branch items, stock, suppliers, services, users and transactions.

## Existing Supabase project

1. Confirm the project is already on upgrade 18 and all six checks in `18-verify-audit.sql` are true. Retain a tested backup. Apply to a test copy before a hosted project. Record the medicine, branch, item, batch, member and sale counts before and after. Stop on an unexpected delta.
2. With Node 24 and the repository dependencies installed, run `npm run retail`. Only the 19-series files in `.local/supabase` are generated. The base install and personalised owner script stay untouched. Use one fresh SQL Editor query per file, as project owner, in the following order.

| Step | File | Expected result |
| --- | --- | --- |
| 1 | 19-00-retail.sql | retail_installed is true |
| 2 | 19-preview.sql | Read-only insert, skip, changed, missing, excluded and duplicate counts. For a first import expect 1,685 inserts with four flagged identities and 198 excluded rows. |
| 3 | 19-01-references.sql | Part 1, 250 rows |
| 4 | 19-02-references.sql | Part 2, 250 rows |
| 5 | 19-03-references.sql | Part 3, 250 rows |
| 6 | 19-04-references.sql | Part 4, 250 rows |
| 7 | 19-05-references.sql | Part 5, 250 rows |
| 8 | 19-06-references.sql | Part 6, 250 rows |
| 9 | 19-07-references.sql | Part 7, 185 rows |
| 10 | 19-verify.sql | All eight checks true for this initial release, including 6,647 medicine entries and all seven checksums |

3. Repeat the preview. Expect 1,685 skips on the supplied version. Keep the four flagged records blocked. Only then update the application from the matching branch. The existing Supabase client settings and Netlify build command stay the same. No service key, new function deployment or paid integration is needed for this upgrade. Never rerun the base SQL, reset a hosted database or re-create the owner. CLI migration users should apply the matching 002200 migration once through their migration workflow, then use the preview, data parts and verification steps.
4. If interrupted, resubmit the same unmodified part, then continue in order. Each part runs in its own atomic block. A checksum failure means regenerate from the same commit and check that the entire query was copied. Stop on a version conflict. A failed schema block rolls back. An already installed schema is left intact on retry. For a failed verification, pause rollout, review the preview and import ledger, and resolve the cause before continuing. Never delete branch items, historical references or ledgers to clear an error. For a schema rollback use a coordinated restore of the pre-upgrade backup and matching application after accounting for intervening transactions. For a disputed product use **Held** immediately.

## Working in the app

- **Super Admin → Inventory → Other products**. Search by name, reference or model. Filter by source and status. Open the source, match the page and row, verify registration, pack, claims, intended use, recalls and restrictions independently. Record the evidence reference, classification and review end date. Use **Released** only for verified retail eligibility. Held, archived, expired and pending references cannot be received or billed. Duplicate and changed source records require reconciliation in a reviewed follow-up migration. Evidence references should contain no personal data. The owner cannot receive stock.
- **Centre Admin → Inventory → Other products → Add stock**. Select a shared variant or define a distinctive new one from pack evidence. Confirm the unit, tracking, supplier, actual cost and price per sale unit. A manufacturer GTIN is optional. Without one the permanent item number becomes the internal barcode. Use **Branch settings** for the price ceiling, supplier, rack, shelf, reorder level and tax metadata. The existing branch tax and discount rules still set checkout amounts. Reopen an existing variant and use **Edit product** for branch pricing and activation. Pharmacists can restock an existing variant. Keep medicine receipts in the medicine workflow.
- **Example for synthetic testing**. Choose Adult diapers, enter a variant such as L · 30, use Packet and record one carton with 12 sale units. The printed 30 is the number of diapers in a sealed packet. The till can sell 12 packets. Selling two leaves ten. The cost preview uses the number of packets. A repeat submission reuses the request ID until success. When connectivity is uncertain check Stock history before starting a fresh receipt.
- **Tracking**. Lot requires the actual manufacturer's lot. Quantity uses a receipt reference. Serial and Lot + serial take one unit at a time. Only explicitly confirmed eligible durable equipment can omit expiry. Warranty months and terms stay separate. Dated batches allocate by earliest expiry and undated stock by oldest receipt. Confirm the physical serial selected by that allocation before handover. The batch log holds the serial. There is no separate warranty claims system or point-of-sale serial picker. For a transfer use Batch management → Manage as a pharmacist authorised in both centres. An identical adopted variant must already exist at the destination.
- **Cashier → Point of sale**. Search a number, barcode, alias or model. Inspect variant and compatibility before adding to the bill. Catalogue-only matches support a stock request. The branch sees these under Other products. Existing shifts, payments, receipts and Centre Admin refund approval apply. Partial cash refunds retain the existing cash-only rule. No automatic substitutions, new prescription permissions or clinical actions are provided.
- **Services**. The owner reviews a service first. A Centre Admin records local authority, staff qualification and facility evidence, selects an active pharmacist, fee and activation. Zero fee records activity only. A positive fee creates a stockless billable item. The assigned pharmacist records performance independently of payment. Disposal intake creates no sellable stock. Disable when authorisation lapses. Check eligibility outside the application before offering any service.
- **Category report**. Owners can choose a centre or compare centres. Centre Admins see their branch. Choose up to 366 days and use By item for variants, suppliers, movement, low stock and sales. Stock values, expiry and 30-day warnings are current. Sales use transaction dates, units times price less recorded line discounts, excluding tax. Refunds use reversal or decision dates. Partial amounts are estimated proportionally across lines. Profit is omitted when cost matching or refund allocation is uncertain. Received value uses movements labelled Received. Use purchasing documents for invoice reconciliation. For services filter by SRV. CSV, Excel and **Print → Save as PDF** run on the device. Exports cover the filtered loaded report page, up to 100 detail records. Move to the next server page for more. No generated report is uploaded.

## Evidence and coverage

Version `2027-01-02.2` was researched on 2 January 2027. [Source manifest](../catalogue/sources.json) includes the four PDF URLs, SHA-256 values, snapshot information and limitations. [Source data](../catalogue/nmra-2027-01.jsonl) retains document, page and extracted row numbers. See [generic templates](../catalogue/templates.txt) and the [row-level exclusion list](../catalogue/excluded.csv).

| Code and aisle | Register candidates | Generic | Flagged within candidates | Missing or requiring local evidence |
| --- | ---: | ---: | ---: | --- |
| DEV · devices and testing | 227 | 29 | 0 | Pack and model compatibility beyond explicitly identified entries |
| COS · cosmetics | 405 | 9 | 0 | Current claims and presentations |
| VIT · vitamins | 100 | 6 | 2 | Current status, pack and classification |
| SUP · nutrition | 76 | 11 | 0 | Current status and composition |
| SUR · first aid and surgical | 146 | 22 | 1 | Sterility, material, supplier and pack |
| CON · consumables | 22 | 24 | 1 | Size, intended use, lot and shelf life |
| EQP · equipment | 21 | 21 | 0 | Model, serial, expiry policy and warranty |
| BAB · baby and maternal | 222 | 18 | 0 | Verified brands and presentations |
| PER · hygiene and adult care | 281 | 29 | 0 | Sizes and packs |
| GEN · accessories and convenience | 0 | 12 | 0 | Brands, food checks and local policy |
| SRV · services | 0 | 4 | 0 | Centre authorisation and facilities |
| **Total** | **1,500** | **185** | **4** | **Zero released by import** |

The source split is 419 device records, 891 cosmetic records and 190 borderline records. Aisles are assigned separately using name and form cues. For example, an NMRA device dressing is filed under SUR with its Device classification preserved. All 198 exclusions are traceable by document and row. They comprise 161 date exclusions, 24 incomplete rows, six format problems, three identifier problems and four duplicates. National coverage outside the sampled records is unknown. No GTINs, branch prices or quantities were inferred. Unit labels are editable suggestions. Sinhala and Tamil interface text and selected search aliases need local language review. Registered product names stay in source language.

[Pharmacy guidance](https://www.nmra.gov.lk/pages/pharmacy), [medical devices](https://www.nmra.gov.lk/pages/medical-devices), [borderline products](https://www.nmra.gov.lk/pages/borderline-products), [cosmetics](https://www.nmra.gov.lk/pages/cosmetics) and [food regulations](https://eohfs.health.gov.lk/food/index.php?Itemid=159&id=18&lang=en&option=com_content&view=article) are review starting points. The device snapshot is dated 27 November 2026. Borderline filenames and row dates differ. Review the actual term and current authority record. Aisles and vocabulary were informed by [Healthguard devices](https://www.healthguard.lk/all-products/medical-devices), [diapers and wipes](https://www.healthguard.lk/all-products/mother-baby/diapers-wipes) and [PioneerRx](https://www.pioneerrx.com/blog/beyond-prescriptions-7-products-your-pharmacy-should-be-selling). No retailer price, image or stock claim is imported. No permission to republish the original documents is assumed. ORS, medicinal formulations and uncertain therapeutic claims require medicine register review. Infant formula is omitted. Food and optional services remain disabled until independently reviewed.

## Maintenance and verification

- Source refresh is manual. For extraction only, use Python with pdfplumber and pypdfium2 outside the runtime. Place the four original files in manifest order as 0.pdf through 3.pdf in a private folder. Run `python scripts/extract-retail.py <folder>` on a working branch. The script checks file hashes. Review the field mapping, selected terms and compatibility references before using new PDFs. Inspect diffs and exclusions. Keep stable codes and increment the version in `scripts/retail.mjs`. Regenerate and test against a disposable copy. Preview flags missing references for manual assessment. Changed identities are held with their proposed data in clinic.retail_conflict. Do not replace local variant identities or financial settings on refresh.
- For local tests use a clean, isolated checkout with Node 24, PostgreSQL tools on PATH, an unused CLINIC_PG_PORT and Playwright Chromium. Run `npm ci`, `npx playwright install chromium`, `npm run db:reset`, `npm run types`, `git diff --exit-code src/database.generated.ts`, `npm run verify`, and finally `npm run db:stop`. Reset recreates local pilot data. Never point these tests at a hosted or populated database.
- The database suite checks import order, reapplication, altered content, access control, two-centre pricing, serials, recalls, service activity, split tender, refunds and concurrent sales. The large lookup fixture adds 15,000 synthetic rows. Exact key lookup uses the primary index. A broad search returns 20 display rows and one lookahead, about 7.2 KB in this fixture. Local timings do not predict hosted latency. The shared list loads on demand, and a selected reference loads up to 32 shared variant suggestions. Branch inventory still uses the existing branch snapshot. Verify large-centre load and operational workflows before live use.
