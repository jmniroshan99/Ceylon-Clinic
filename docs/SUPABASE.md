# Connect Ceylon Clinic to Supabase

Already installed the pilot before the medicine register was added? Follow the [one-time medicine upgrade](MEDICINES.md#existing-supabase-project).

Use a fresh **Free** project and synthetic accounts. The browser needs only a Project URL and a publishable key. Keep database passwords, service-role keys, secret keys, access tokens and MFA codes out of chat, Git and frontend build variables.

## 1. Create the project

Open the [Supabase dashboard](https://supabase.com/dashboard), choose your free organization, and create a project named Ceylon Clinic. Review the region before creating it. Store the generated database password in a password manager. Do not put it in the app. Wait until the project is ready.

Use the feature/clinic-pilot branch. From the project directory run these commands after installing Node 24.

```sh
npm ci
npm run supabase:setup
```

The setup command creates an ignored .env.local only if it is missing and generates twelve SQL files under .local/supabase. It writes local files only, including a fresh owner template. For the [inventory upgrade](INVENTORY.md) alone, run `npm run inventory` to generate only 06 and 07.

## 2. Install the database once

In the **SQL Editor** of the new project, start a blank query, paste the entire contents of **01-install.sql** and run it once. This file combines the base migrations in order in a transaction. It includes the branch data model, access gateway, private storage bucket, audit trail and application functions. It contains no local users, demo credentials or sales.

The application tables are under the private **clinic** schema. Leave it out of the exposed schemas. Keep the Data API enabled for **public** so the app can call the restricted functions.

If this project already uses the CLI migrations, skip 01-install.sql. If you installed via SQL Editor, do not apply those versions again using db push. Manual SQL installation does not populate the CLI migration history. For an existing project, compare the existing schema and migration history with the repository before any changes. See [Supabase migrations](https://supabase.com/docs/guides/deployment/database-migrations) and [CLI deployment instructions](OPERATIONS.md).

## 3. Create the first administrator

1. In **Authentication**, keep email/password sign-in enabled, turn off public signups and enable authenticator app TOTP enrollment and verification. Set the pilot Site URL to `http://127.0.0.1:5174` while testing locally. For a hosted pilot use the actual HTTPS site URL and add only approved redirect URLs.
2. In **Authentication → Users**, use **Add user → Create new user** for a dedicated platform owner. For a synthetic account you control, set a strong unique password and confirm the email through the administrator's verified provisioning process. No invitation email or SMS is needed for this setup.
3. Copy that account's **User UID**. Open **02-owner.sql** in a new SQL Editor query, replace only `REPLACE_WITH_OWNER_USER_UUID` inside the quotes and run it. The owner cannot already hold a branch role. The script will refuse to replace an existing owner.
4. Run **03-verify.sql** in another query. All seven result columns should be true. If one fails, stop and inspect the matching grant, policy, bucket or account. Do not disable RLS.
5. Reserve a separate email for the first centre administrator. The setup below enables invitations from the application.
6. Install the [medicine catalogue](MEDICINES.md#existing-supabase-project) by running **04-medicines.sql** and then **05-medicines-finish.sql** in separate blank queries. Verify that the final result shows 6,647 entries.
7. Run **06-inventory.sql** in a blank query, then **07-inventory-verify.sql** in another. Expect 6,647 numbered entries followed by seven true checks. See the [inventory guide](INVENTORY.md).
8. Run **08-billing.sql**, then **09-billing-verify.sql** in separate queries. All seven checks should be true. Existing installations through step 7 can generate just these files with `npm run billing`. See the [billing guide](BILLING.md).
9. Run **10-admin-stock.sql** in a new query. Expect `installed`, `private_functions` and `nonnegative_stock` to be true. If you already completed 08 and 09, generate only this file with `node scripts/admin-stock.mjs`. Refresh Inventory as a Centre Admin to [add a batch](INVENTORY.md#centre-admin-deliveries).
10. For the billing defaults only, run **11-cashier-bill.sql** in a new query for the synthetic pilot. Generate it separately with `node scripts/cashier-bill.mjs`. Check that `installed` and `private_functions` are true. `products_updated` counts the existing product flags corrected across branches. Review [cashier billing](BILLING.md#cashier-guide) and refresh stock.
11. For the full payment workflow, run `node scripts/cashier-payment.mjs`. Apply **12-cashier-payment.sql** after **10-admin-stock.sql**. It includes 11 when missing and is safe to retry. Check that `installed`, `private_functions` and `balanced_payments` are all true. Refresh the cashier screen.

12. For [Receipts & Transactions](RECEIPTS.md), run `npm run supabase:setup` and apply only **13-receipts.sql** in a fresh SQL Editor query after 12. Look for `receipts_installed = true`. The installer is safe to repeat. Refresh the Receipts page.

13. For cashier bill history and centre-admin refund decisions, run **14-cashier-history.sql** after file 13. If 13 is already installed, use only file 14. Check that `cashier_history_installed` is true, then refresh the application.

14. For [performance and System Health](PERFORMANCE.md), run **15-performance.sql** after file 14. If 14 is already installed, run only 15. Expect `performance_installed = true`. This file can be run again safely. Apply it before updating the frontend. CLI migration users should apply `20270101001800_performance.sql` through their migration workflow instead.

15. Apply **16-staff-management.sql** after file 15. Confirm `staff_management_installed = true`.
16. Apply **17-staff-usernames.sql** after file 16 and confirm `staff_usernames_installed = true`. Deploy the [staff function and configure invitations](STAFF.md) before connecting the new frontend.
17. Apply **18-audit-performance.sql** after file 17. Confirm `audit_performance_installed = true`, then run **18-verify-audit.sql** in a separate query. Expect six true results. See [Audit & performance](AUDIT.md) for centre comparisons, alerts and reporting scope.
18. Follow [Retail catalogue and services](RETAIL.md) for upgrade 19. Run `npm run retail` to prepare only this upgrade. Use 19-00-retail.sql, then 19-preview.sql, references 19-01 through 19-07 in order and finally 19-verify.sql. Confirm all eight checks before using the new screens.

## 4. Connect the frontend

In the project's **Connect** dialog, copy its Project URL and **publishable** key. The latter starts with `sb_publishable_`. See [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys). In the repository root, edit the ignored **.env.local** file with those two values. Replace both examples.

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
```

Use the API origin only. Do not append /rest/v1. The setup supports a standard Supabase hosted URL or the local CLI API on port 54321.

```sh
npm run supabase:dev
```

The command first runs `npm run supabase:check`. This checks public key format and calls the read-only centre_info endpoint with empty lookup values. It never prints the key. It does not test a user's password, administrative privileges, MFA or SMS delivery.

Open [the connected platform](http://127.0.0.1:5174/platform). Sign in as the owner, scan the QR code privately with your authenticator and enter its current code. Choose **Add centre** and use the separate administrator email. Sign out, then sign in as that administrator to check the branch. Follow the [role guide](ROLES.md) to add staff and patients. The hosted database starts empty.

The synthetic local role switcher on port 5173 is a different profile. Running `npm run pilot` never connects that role switcher to the hosted database.

## 5. Netlify and SMS

Set the same two VITE variables for the intended Netlify deployment and rebuild. Keep secret values out of Netlify frontend variables. Add the site URL to Supabase Auth, then check the deployed /platform route. See [operations](OPERATIONS.md) for a second site and the optional phone Edge Function. Leave SMS disabled until the sender, consent, free allowance and server-only settings are verified. Admin TOTP does not require SMS.

| Symptom | Check |
| --- | --- |
| Missing variables | Edit .env.local in the repository root and restart the dev command |
| HTTP 401 or 403 | Verify that the key and URL belong to the same project, then review public grants |
| HTTP 404 | Confirm the public Data API, project URL and migration result. Wait for its schema cache to refresh |
| No active branch | Verify that the correct owner UID was assigned or that the user's branch membership is active |
| MFA enrollment fails | Confirm TOTP is enabled and the authenticator device time is correct. Never share the QR code |
| Authenticator code rejected | Select the matching authenticator if several are listed. Use the next six-digit code and check automatic time on the phone |
| Code accepted, workspace unavailable | Select Retry on the same page. A claim reference means staff assignment failed. A session reference means workspace loading failed. Share only the stage, HTTP status and short error code with the owner |
| Session expired after verification | Select Sign in again. If this repeats, check Supabase Auth and Data API logs at the sign-in time for the project in .env.local. Keep tokens and request headers private |
| Demo roles still appear | Use port 5174 with supabase:dev instead of the port 5173 pilot |
