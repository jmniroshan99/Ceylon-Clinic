# Sri Lanka medicine catalogue

## Inventory

Admins and pharmacists can open **Inventory → Medicine catalogue**. Empty branches open the catalogue first. Search with the English terms printed in the register, including brand, generic description, strength, form, manufacturer, agent or NMRA number. Expand a row for its pack, registration date, dossier and source row. The interface supports English, Sinhala and Tamil. Product descriptions stay in their source language.

The catalogue is a dated reference for a synthetic pilot. It cannot verify today's registration status, physical availability, a specific batch, or suitability for a patient. Check the actual pack and current [NMRA information](https://www.nmra.gov.lk/), [recalls and revocations](https://www.nmra.gov.lk/announcements/public-safty-notifications-medicines-recall-and-revocation-database-since-2020), [price controls](https://www.nmra.gov.lk/pages/price-controls) and [pharmacy guidance](https://www.nmra.gov.lk/pages/pharmacy) independently. The app does not synchronize those notices or assert regulatory compliance.

Only pharmacists can choose **Receive** on eligible entries. Check the exact manufacturer, registration, pack, strength, schedule, pricing and recalls. Enter the actual barcode, strength, lot, expiry, pack quantities and prices. The registration number stays in the product name. The pharmacist must confirm the checks. Linked receipts retain the prescription check for schedule II B. For I and II A the check starts enabled and requires pharmacist judgment. These are conservative pilot controls, not a dispensing classification service. Manual and CSV receipts remain independent of catalogue validation. Sales use only branch stock.

## Existing Supabase project

For a project installed through the SQL Editor, run `npm run medicines` to prepare two files under **.local/supabase**. It leaves the owner bootstrap file untouched. If a previous query was too large, open the regenerated files from disk. Replace the old editor contents completely. The SQL Editor checks the size of each submission.

1. Run **04-medicines.sql** alone in a blank query. Expect **3,324 entries** on first import.
2. Run **05-medicines-finish.sql** alone in another blank query. Expect **6,647 entries**, **6,635 distinct registration numbers** and **188 review-only entries**.

Both parts are safe to retry. The first creates a private RLS-protected table. The second completes the import, adds a nullable item reference and activates receipt checks atomically. Neither part seeds branch items or changes batch quantities. If a checksum fails, recopy that entire file. An already completed installation reports 6,647 entries even after repeating part 1.

For projects managed exclusively by CLI migrations, use the regular migration workflow. The CLI migration includes the full dataset. The SQL Editor installer keeps the dataset separate from 01-install.sql. A browser publishable key cannot install the database upgrade.

The app loads a public static reference file generated from the same migration, so browsing works before upgrading. Older databases lack the item link and additional receipt checks. If an earlier item has the same barcode, check it before creating a linked receipt. The app rejects catalogue conflicts. Keep the private clinic schema unexposed.

## Source and quality review

The [NMRA homepage](https://www.nmra.gov.lk/) links to the [16 December 2026 valid registrations workbook](https://cdn.prod.website-files.com/666d0695ca3ba7fa496a5068/6b249c6612fc2c5e88828510_MEDICINE%20VALID%20REGISTRATIONS%2016.12.2026.xls). The workbook's registration dates span 16 December 2021 through 4 December 2026. An [older database notice](https://www.nmra.gov.lk/announcements/medicine-registration-database) documents a previous reporting lag. The date printed in the download is the snapshot date. No expiry date or current market supply was inferred.

- All 6,653 data rows from the single sheet are accounted for. Six exact repeats were consolidated before whitespace normalization. Spreadsheet row numbers are retained. Asterisks and N/A in brand or agent fields are shown as missing.
- The review filter covers 114 occurrences of a single brand label on disparate ingredients, 25 entries with repeated or nonstandard registration fields and 51 entries with schedules outside I, II A and II B, including missing or unusual values. Two entries meet multiple rules. The filter is a screening aid. Further source errors may remain.
- A registration number alone can identify more than one row. The stable link uses the snapshot date and first source row. The generic description includes the published strength text. No dose, indication, numeric strength, sale price, barcode or quantity is inferred.

## Reproduction and updates

The workbook SHA-256 is `57c2f57d68dcf0d1acf7d67338f6bc76cfdc851d711584866374ea842367e593`. For a reproducibility check use Python with `xlrd==2.0.2` and run `python scripts/nmra.py path/to/workbook.xls`, then `npm run medicines` and `npm run verify`. Normal app builds require only Node and the committed migration. The reference asset is fetched when the catalogue opens.

For a newer release, confirm the NMRA download and review its layout, schedule values, duplicate numbers and brand anomalies. Generate a new versioned migration and point the build script to the reviewed release. Preserve historical item links and reconcile changes with a pharmacist. Do not overwrite a previously applied migration or assume a delisted entry has been recalled.
