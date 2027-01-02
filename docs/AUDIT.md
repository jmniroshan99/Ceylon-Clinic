# Audit & performance

## Enable the dashboard

For an existing project with staff usernames installed, run **18-audit-performance.sql** once in the Supabase SQL Editor, then run **18-verify-audit.sql** separately. Expect `audit_performance_installed = true` and six true checks. Both scripts are in the generated `.local/supabase` folder. The [migration](../supabase/migrations/20270101002100_audit_performance.sql) and [read-only check](../scripts/supabase/18-verify-audit.sql) are also available directly in the repository. A fresh project should follow [the complete installation order](SUPABASE.md).

The migration preserves existing events. It builds indexes on the event table, so schedule a quiet window for a busy database and verify the backup first. The existing authenticated RPC serves the new screens. There is no additional Edge Function for this dashboard.

## Compare centres

1. Sign in as Super Admin and open **Audit & performance** at `/platform/audit`. Start with the last seven days or choose a period of up to 366 days. Dates use Asia/Colombo.
2. Open **All centres** to select centres or filter by organisation, district, type and status. Use **Centre performance** to sort by net sales, select columns and compare centres. Select a centre name to open its detail page.
3. In **Activity logs**, switch from **Business** to **All** to include routine system activity. Search the underlying action or narrow the list by result, staff identifier or request ID. Open an entry to see the available details.
4. Use **Staff performance** to check recorded activity, shifts, sales and approvals. Use **Alerts & security** to adjust thresholds for a centre, acknowledge a warning or record its resolution. Enter a short operational note without patient information. Decisions apply to the centre, warning type and exact reporting dates. The latest 500 matching decisions are returned. Acknowledgements leave the underlying transactions unchanged.
5. Use **Refresh** after a change elsewhere. Reports support local PDF, print, CSV and Excel. Activity and staff exports include the current page. Summary exports cover the selected centres, including centres outside the visible table page. The app records the export or print request. It does not upload the generated file to Supabase.

Centre Admins enter from their own centre at `/c/<slug>/audit`. Access is checked by the database. Cashiers and other staff cannot use these reporting operations. Platform events appear only in the unfiltered platform scope.

## Read the figures

- **Gross sales** totals issued bills after discounts, including recorded tax. **Net sales** deducts full reversals on their reversal date and approved partial refunds on the decision date. A return for a previous bill can make the current period negative. Pending requests have no effect on net sales.
- **Payment methods** show positive original tenders including credit. Each part of a split payment contributes once. Collections, expenses, refunds and outstanding balances are shown separately. These figures describe the app records. External bank settlement is outside this report.
- **Growth** compares net sales with the preceding period of equal length. A dash means the previous net was zero or negative, or a measure was unavailable. Gross profit estimates exclude tax and require matched batch costs for all sale lines with no refunds or service lines.
- **Inventory today**, outstanding credit, pending refunds, current team and open shifts are snapshots. Stock movements, sales and visits use the date filter. Expiry counts cover positive quantities in available batches for active products. The 30, 60 and 90 day windows overlap.
- **Active staff** counts distinct actors per centre with recorded sales or successful business events. Staff working at multiple centres can contribute to each. A shift duration includes only the selected part of closed shifts. Staff metrics do not measure attendance or quality of care.
- **Activity** covers application events. Supabase sign-in failures before the app receives a session are outside this feed. Repeated successful session, overview and audit reads are coalesced for 15 minutes per actor, role, action and scope. Failed requests remain separate. New stock receipts and adjustments can include a matched before and after quantity. Historical records are left intact.

## Verification and pilot limits

Use an isolated synthetic database for the test suite. The database tests cover role checks, cross-centre rejection, split payments, dates, alert decisions, repeated migration installation and paging through 12,000 same-time events. The browser test checks navigation, exports, mobile layout, three languages and role changes. Review query plans with representative volumes before production.

Keep the pilot on synthetic data. Before live use, review who can view or export staff activity, staff notices, retention and deletion schedules, backups, overseas processing and relevant legal requirements with the responsible privacy lead. Consult the [Sri Lankan Data Protection Authority](https://www.dpa.gov.lk/background) for official information.
