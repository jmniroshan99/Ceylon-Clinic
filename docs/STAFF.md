# Staff and centre administrators

## One-time setup by the project owner

Keep public signup disabled. Preserve the existing owner, MFA configuration and private credentials. Use a staging project with synthetic identities first.

1. For a dashboard installation through file 15, run `npm run supabase:setup` and execute `.local/supabase/16-staff-management.sql` in the project SQL Editor. Check for `staff_management_installed = true`. For a CLI-managed database apply migration `20270101001900_staff_management.sql` through the existing migration workflow instead. Existing memberships receive IDs. Unknown historical joining dates stay blank.

   If file 16 is already installed, start here. Run `npm run supabase:setup` to generate `.local/supabase/17-staff-usernames.sql`, run file 17 in the SQL Editor and confirm `staff_usernames_installed = true`. The corresponding CLI migration is `20270101002000_staff_usernames.sql`. Update the staff function to version 3 and publish the frontend together. Keep existing passwords and memberships.
2. In the Supabase project, configure the Edge Function secret `ALLOWED_ORIGINS` as a comma-separated list of trusted app origins without paths or trailing slashes. Include the existing phone function's origins. The function already allows `http://127.0.0.1:5174` and `http://localhost:5174`. Use HTTPS for hosted sites.

On Windows, check that `.env.local` points to the intended project and double-click **Install Staff.bat**. Use Node 24 and sign in to Supabase as a project owner if prompted. This deploys only the staff function and checks its version. To check without deploying, run `node --use-system-ca scripts/install-staff.mjs --check`.

For the dashboard alternative, run that check to build `.local/supabase/staff-index.ts` even if the version check fails. In Edge Functions create or update **staff**, paste the entire generated file into `index.ts`, match the repository's `verify_jwt = false` setting for this function only and deploy. The function validates the bearer token itself. Repeat the check to confirm that version 3 responds.

For manual CLI deployment from the repository root, run the following command.

```sh
npx supabase@3.8.0 functions deploy staff --remote=YOUR_PROJECT_REF --use-api
```

The function validates the bearer token with Auth. The database uses the caller's token and enforces branch and MFA checks. Only Auth email delivery and issuing new staff invitations use the server-only service credential. The function expects the built-in SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY in its runtime. Keep privileged credentials out of the Vite build, repository and browser. See [Edge Function secrets](https://supabase.com/docs/guides/functions/secrets).

3. Set the Supabase Auth Site URL to the trusted app origin, without a trailing slash. Configure a sender for Auth emails. Supabase's [default email service](https://supabase.com/docs/guides/auth/auth-smtp) restricts delivery to project team addresses. For ordinary staff addresses configure custom SMTP. Keep delivery within your provider's allowances. Existing verified accounts can sign in directly.
4. Update both [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates). In **Invite user**, use this link.

```html
<a href="{{ .SiteURL }}/activate#type=invite&token_hash={{ .TokenHash }}">Activate Ceylon Clinic account</a>
```

In **Reset password**, use this link.

```html
<a href="{{ .SiteURL }}/activate#type=recovery&token_hash={{ .TokenHash }}">Reset Ceylon Clinic password</a>
```

Use a single trusted site for these links. Disable email click tracking. The app removes the fragment and verifies the token when the recipient submits a password. Keep the link private. Email invitations and recovery links go directly to the recipient. An existing authenticator may be required. Sign in again after setting a password.

5. Publish the frontend after the database, email and function configuration. Check the app's /activate route via the SPA fallback, then test an invitation, a sign-in, MFA for an administrator and a reset with synthetic accounts that you control. Check the resulting access in a separate browser. Never share live credentials in a screenshot.

## Create a centre username without a personal email

1. Open **Team → Add staff** or **Administrators → Add administrator**. Choose **Temporary password**, enter the person's name, select the role or centres and optionally enter a Sri Lankan mobile number. Check the suggested username and edit it if needed. Use 1 to 32 English letters or digits with optional internal dots, hyphens and underscores. For a name entirely in Sinhala or Tamil, enter an English username. The login address updates as you type.
2. Save and verify the recipient. **Open WhatsApp** prepares a draft with the username and login address and, on HTTPS, an activation link. A local address only works on that computer. Use **Copy** or the device share sheet to send the one-time password separately and privately. Closing the dialog discards the displayed code. No message is sent automatically.
3. The employee opens the link or chooses **Temporary password** on the sign-in screen, supplies their login address and code, and sets a private password of at least 12 characters. Sign in with the username on the home centre’s page or the full generated address on any sign-in page. Existing MFA rules still apply.

For example, `kasun.perera` at `/c/colombo` gets `kasun.perera@colombo.staff.invalid`. The same username at `/c/kandy` is a different account. For a multi-centre administrator the first selected centre is the home centre. The username and domain remain fixed when the employee's name changes. The database reserves the address and rejects duplicates, including removed invitations. Use a different username for a replacement.

This uses a new login address for each account and a [Supabase invitation code](https://supabase.com/docs/reference/javascript/auth-admin-generatelink). This path needs no SMTP. The generated address has no inbox. Legacy CC- staff IDs and personal email logins continue to work. Employee numbers are separate. Use the email option instead when email recovery or an existing login is needed.

If a code expires, is lost, or fails to issue, remove its pending assignments before creating a replacement. For a lost permanent password on an internal login, suspend the old memberships and replace the login after checking identity. Ensure another administrator remains active. The app cannot recover old codes or reset another user's existing password.

If the function is missing, adding by email can still link a verified user. A new address stays pending without delivery. After installing, resend the email invitation from the directory. If a request timed out, refresh the directory before trying again. A session error after the automatic retry means the administrator should sign in again.

## Day-to-day use

- **Super Admin → Administrators → Add administrator** allows one or more centres. One row represents one centre membership. The counts reflect memberships. Multiple selections commit together. If a selected centre already has that user, deselect it and retry. The last active administrator cannot be suspended or removed. During **Add centre**, the first administrator can be new.
- **Centre Admin → Team → Add staff** accepts a name, email and role. Personal details are optional. Use **Create and add another** for repeated entries. Verify the recipient address before submitting. An existing verified user receives the selected access immediately. Use separate patient and staff identities. New email invitees must verify their email before access. Each employee number is permanent even if the role changes.
- **…** opens profile information, activity, account recovery and membership controls. **Staff permissions** can narrow the role's default actions. **Reset to default** restores that role's defaults when saved. The action groups follow the existing backend permissions. Revocation is checked on the next backend request. Other open clients update at their next session check. Removing a membership preserves its history. Use the Removed filter to restore a previously linked account.
- Pending assignments expire after seven days. Auth links can expire earlier. After a failed send, check the directory and choose **Resend invitation**. If the account has already verified, ask the recipient to sign in again. Recovery is sent only to the verified address. Delivery is separate from database changes. An invitation audit event records intent, not inbox delivery. Sending is throttled, and Supabase and SMTP quotas still apply. No paid integration or extra seat subscription was added.
- The local pilot simulates roles. It does not send email or create real Auth credentials. `spare@example.invalid` and `newadmin@example.invalid` are available in a fresh synthetic pilot. Older local pilot databases need the incremental migration too. Keep the hosted and local databases separate.

## Checks

`npm run verify` includes the directory tests, a 100-person fixture, duplicate requests, role isolation, membership changes, mobile layouts, and a mocked Auth browser test. The mocks exercise invitation, recovery and sign-in without contacting a hosted project. Run `deno check --no-config --no-lock --node-modules-dir=none supabase/functions/staff/index.ts` to type-check the Edge Function independently.
