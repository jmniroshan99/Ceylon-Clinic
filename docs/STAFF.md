# Staff and centre administrators

## One-time setup by the project owner

Keep public signup disabled. Preserve the existing owner, MFA configuration and private credentials. Use a staging project with synthetic identities first.

1. For a dashboard installation through file 15, run `npm run supabase:setup` and execute **only** `.local/supabase/16-staff-management.sql` in the project SQL Editor. Check for `staff_management_installed = true`. For a CLI-managed database apply migration `20270101001900_staff_management.sql` through the existing migration workflow instead. Existing memberships receive IDs. Unknown historical joining dates stay blank.
2. In the Supabase project, configure the Edge Function secret `ALLOWED_ORIGINS` as a comma-separated list of trusted app origins without paths or trailing slashes. Include the existing phone function's origins. For local development the origin is `http://127.0.0.1:5174`. Use HTTPS for hosted sites. Deploy with the Supabase CLI from the repository root.

```sh
supabase functions deploy staff --project-ref YOUR_PROJECT_REF
```

The function validates the bearer token with Auth. The database uses the caller's token and enforces branch and MFA checks. Only the email operation uses the server-only service credential. The function expects the built-in SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY in its runtime. Keep privileged credentials out of the Vite build, repository and browser. See [Edge Function secrets](https://supabase.com/docs/guides/functions/secrets).

3. Set the Supabase Auth Site URL to the trusted app origin, without a trailing slash. Configure a sender for Auth emails. Supabase's [default email service](https://supabase.com/docs/guides/auth/auth-smtp) restricts delivery to project team addresses. For ordinary staff addresses configure custom SMTP. Keep delivery within your provider's allowances. Existing verified accounts can sign in directly.
4. Update both [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates). In **Invite user**, use this link.

```html
<a href="{{ .SiteURL }}/activate#type=invite&token_hash={{ .TokenHash }}">Activate Ceylon Clinic account</a>
```

In **Reset password**, use this link.

```html
<a href="{{ .SiteURL }}/activate#type=recovery&token_hash={{ .TokenHash }}">Reset Ceylon Clinic password</a>
```

Use a single trusted site for these links. Disable email click tracking. The app removes the fragment and verifies the token when the recipient submits a password. Keep the link private. The app never displays the password or activation token to a manager. An existing authenticator may be required. Sign in again after setting a password.

5. Publish the frontend after the database, email and function configuration. Check the app's /activate route via the SPA fallback, then test an invitation, a sign-in, MFA for an administrator and a reset with synthetic accounts that you control. Check the resulting access in a separate browser. Never share live credentials in a screenshot.

## Day-to-day use

- **Super Admin → Administrators → Add administrator** allows one or more centres. One row represents one centre membership. The counts reflect memberships. Multiple selections commit together. If a selected centre already has that user, deselect it and retry. The last active administrator cannot be suspended or removed. During **Add centre**, the first administrator can be new.
- **Centre Admin → Team → Add staff** accepts a name, email and role. Personal details are optional. Use **Create and add another** for repeated entries. Verify the recipient address before submitting. An existing verified user receives the selected access immediately. Use separate patient and staff identities. New users must verify their email before access. Each employee number is permanent even if the role changes.
- **…** opens profile information, activity, account recovery and membership controls. **Staff permissions** can narrow the role's default actions. **Reset to default** restores that role's defaults when saved. The action groups follow the existing backend permissions. Revocation is checked on the next backend request. Other open clients update at their next session check. Removing a membership preserves its history. Use the Removed filter to restore a previously linked account.
- Pending assignments expire after seven days. Auth links can expire earlier. After a failed send, check the directory and choose **Resend invitation**. If the account has already verified, ask the recipient to sign in again. Recovery is sent only to the verified address. Delivery is separate from database changes. An invitation audit event records intent, not inbox delivery. Sending is throttled, and Supabase and SMTP quotas still apply. No paid integration or extra seat subscription was added.
- The local pilot simulates roles. It does not send email or create real Auth credentials. `spare@example.invalid` and `newadmin@example.invalid` are available in a fresh synthetic pilot. Older local pilot databases need the incremental migration too. Keep the hosted and local databases separate.

## Checks

`npm run verify` includes the directory tests, a 100-person fixture, duplicate requests, role isolation, membership changes, mobile layouts, and a mocked Auth browser test. The mocks exercise invitation, recovery and sign-in without contacting a hosted project. Run `deno check --no-config --no-lock --node-modules-dir=none supabase/functions/staff/index.ts` to type-check the Edge Function independently.
