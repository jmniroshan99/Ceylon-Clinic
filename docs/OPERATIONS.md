# Ceylon Clinic pilot operations

## Safe environments

Use only disposable synthetic records. Keep the local pilot, hosted pilot and any future live service separate. This repository contains no production onboarding, no payment capture and no automatic credit purchases. A synthetic-data banner is a reminder. It cannot identify or prevent real information being typed.

### Full local Supabase option

Install Docker and the Supabase CLI. Use a fresh stack. Run `supabase start`, then `supabase db reset --local` **only on a disposable local stack**. The reset applies the ordered migrations and replaces previous local data. Set LOCAL_SERVICE_ROLE_KEY in your shell from the local Supabase status. Run `node scripts/supabase-seed.mjs` once. It targets port 54321 for local Auth and 54322 for local PostgreSQL and refuses populated Auth. A generated login file goes to .local/supabase-logins.json. Keep it private, remove the shell key and rotate or securely discard synthetic credentials when finished.

Copy .env.example to .env.local and configure only VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY from the local project for the UI. Use `npm run dev` to exercise Auth and real MFA. Use `supabase functions serve phone` for local Edge testing with SMS disabled. Stop the stack with `supabase stop`. The separate npm run pilot path does not require Docker and uses verified test identities instead of Supabase Auth.

## Hosted Supabase pilot

1. Choose an isolated Free project. Review the region and hosting terms. Record remaining free quotas. Keep upgrades and automatic charges off. Never reuse a production database or a service-role key in the frontend.
2. Configure Auth with public signup disabled, verified test accounts, authenticator TOTP enrollment and verification enabled, and exact allowed site URLs. Disable unused providers. Restrict Data API schemas to public. Review grants and ensure the clinic schema and raw storage objects are inaccessible. Keep the private bucket closed. Do not publish clinic tables to Realtime.
3. Authenticate the Supabase CLI locally. Run `supabase link --project-ref YOUR_PILOT_REF`, inspect `supabase db push --dry-run`, then apply `supabase db push` only after confirming the empty pilot target. Do not run scripts/local.sql or the fixture inserts against hosted Auth.
4. The project owner provisions one verified, dedicated platform identity and separate synthetic branch identities in Auth. Use unique generated passwords, never put them in Git, and do not rely on public signup or email delivery. Enroll the owner under supervision and use a password manager. Use a verified out-of-band identity check before any recovery. For a lost authenticator, the authorized project owner must revoke existing sessions, review factors and re-enroll in a controlled session. Record the action separately in the operator log.
5. Run the following once as database owner in the intended project's private SQL editor. Substitute a verified Auth UUID. Confirm one inserted row. The singleton primary key prevents adding a second owner through this process.

```sql
insert into clinic.owner_account(uid)
select id from auth.users u
where id = 'REPLACE_WITH_VERIFIED_UUID'::uuid
  and email_confirmed_at is not null
  and not exists (select from clinic.member m where m.uid=u.id);
```

6. Set the phone function secrets with Supabase secret management. Use SMS_MODE=disabled and a comma-separated ALLOWED_ORIGINS list of exact HTTPS origins. Run `supabase functions deploy phone`. The function checks the access token with Auth before it calls a service-only function. The service key must remain in the function environment. Manual support and unverified profiles work without SMS.
7. After frontend deployment, visit /platform, enroll TOTP and complete an authenticated challenge. Create a branch using its verified administrator email. Use Team for other staff. Use Receptionist to link a verified synthetic patient account after an independent check. Repeat the browser scenarios against the hosted pilot and verify cross-branch denials before any broader trial.

## Netlify deployment and second site

- Import jmniroshan99/Ceylon-Clinic into a Netlify Free project. Pick feature/clinic-pilot until it has been reviewed and merged. The base is the repository root. Use npm run build and dist as specified by netlify.toml. Leave the public environment limited to the project URL and publishable key. Use a separate synthetic backend for previews or disable untrusted previews. Never publish Vite dev servers.
- Use the generated netlify.app URL to avoid a domain fee. Configure the approved HTTPS URL in Supabase Auth and ALLOWED_ORIGINS. Add its hostname without scheme or path to Deployments if it is a dedicated branch site. The default shared site serves /c/lotus and /c/fern without a dedicated mapping.
- For an independent pharmacy repeat the import in a second Free site with the same code and backend. Register its distinct hostname and branch. Configure that exact URL in Auth and the Edge Function origin allowlist. Check the public heading, hours, queue and login in a new browser context. Ensure a user with no membership cannot read protected data. No cookies, persistent tokens or password transfers between sites are required.
- Verify a direct refresh of /platform, /c/SLUG, /c/SLUG/pos and /c/SLUG/patient. Check CSP and frame headers on HTML, verify signed-out screens reveal no private rows and compare the deployed commit to the recorded build. Approved sites receive a last-client timestamp and short commit from authenticated branch sessions. Observations older than 24 hours are stale. No observation means unknown. These self-reports cannot prove uptime, origin or deployment integrity. Disabling the registry entry removes its public branding. Suspend the centre to block new protected operations. Take the site offline in Netlify for a complete shutdown.
- Roll back frontend failures to the last reviewed working Netlify deployment. Check database compatibility first. Use reviewed forward migrations or an isolated tested restore for schema problems. Keep the original environment read-only during reconciliation.

## SMS troubleshooting and cost controls

The local profile uses a separate in-memory inbox for test users only. Enter a synthetic Sri Lankan-format number, save, reopen Profile, request the code and copy it from the local test inbox. There is no delivery. Save the phone first. A rejected request can mean an invalid or changed number, a verified account, a rate limit, a disabled gateway, an expired challenge or missing authorization. Wait 60 seconds before resending. Codes expire after five minutes or five wrong attempts. Only one simultaneous submission can succeed.

For a controlled SMSlenz trial, get the provider's confirmation that OTP traffic is allowed for the approved non-demo sender. Use a dedicated trial-only account with no paid balance, no top-up and no billing agreement. Confirm available free units and recipient consent before setting SMS_MODE=trial, SMS_OTP_APPROVED=true, SMS_ALLOWED_NUMBERS to the exact comma-separated E.164 test list, SMS_FREE_CAP to an integer no greater than 10 or the confirmed free allowance, and SMS_FREE_CONFIRMED_UNTIL to a short future UTC timestamp. Configure SMS_SENDER, SMS_USER_ID, SMS_API_KEY and a high-entropy OTP_SECRET of at least 32 characters on the server. Do not put these in any VITE variable.

The cap counts database challenge reservations, including failed delivery attempts. The operator confirms the balance manually. There is no live balance reconciliation. Leave the gateway disabled if allocation, charges, sender approval, proxy IP behavior or consent are uncertain. No automatic retries. Do not send medical details. Review provider retention for message content. Do not copy payloads into logs. Re-disable immediately after the controlled test. Consult the [SMSlenz FAQ](https://www.smslenz.lk/faq) and [POST API contract](https://www.smslenz.lk/developers/api).

## Free budget and capacity

| Resource | Example pilot usage | Limit and response |
| --- | --- | --- |
| Netlify Free | One app, two production deploys per month use 30 credits at 15 per deploy, before traffic | [300 credits per month](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/credit-based-pricing-plans/). [Credit exhaustion can pause all team sites](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/). Check before deploying each site |
| Supabase Free | One shared database and a small synthetic catalogue | [500 MB database per project, two active free projects and inactivity pauses after one week](https://supabase.com/pricing). Inspect total size, egress, active users, storage and function quotas weekly |
| Audit history | For planning only, 1,000 rows/day at 1 KB/row is about 30 MB/month before indexes | Measure actual sizes with pg_total_relation_size. Investigate at 60% usage, stop onboarding at 80%, archive only under an approved retention policy |
| Auth and communications | Pre-provisioned accounts, authenticator MFA, no email or SMS baseline | [Default email delivery is restricted](https://supabase.com/docs/guides/auth/auth-smtp). No paid fallback |
| Backup media | Use existing approved encrypted storage only | If separate secured media, key custody and restoration capacity are unavailable, keep the pilot synthetic |

Quotas can change. Recheck current dashboards before any rollout. A free service cannot be assumed to provide continuous clinical availability.

## Auditing, continuity and launch gates

Application events include session checks, sign-out requests, reads, orders, clinical actions, stock, cashier and administrator writes, print/export requests, failed operations and audit reads. Exceptions roll back business changes inside a subtransaction and the envelope writes a redacted failure row. A client transaction rollback, system outage, malformed API request before entry, direct privilege denial or inaccessible provider log can prevent an event being recorded. Supabase Auth password failures and provider-side events require separate provider log review. A button click does not prove that paper printed or a file was saved. The database owner can alter records. Separate ownership, protected off-site copies, periodic access reviews and a retention policy are required.

| Owner | Required action |
| --- | --- |
| Project owner | Assign named individuals, confirm recovery objectives, review access monthly and maintain an incident contact list |
| Backup operator | Take regular encrypted off-site copies. The [Supabase backup guide](https://supabase.com/docs/guides/platform/backups) recommends separate exports on Free. Include application schema, migrations, grants, required identity mapping and policies. Handle Auth using a supported project transfer procedure. Copy private object bytes separately from metadata |
| Independent recovery reviewer | Maintain a second encrypted copy and verify checksums. Keep recovery keys in a separate vault with controlled access. Each month restore to an isolated project with outbound traffic disabled. Compare receipt numbers, ledger, balances, identities, file checksums and access boundaries. Record elapsed time and gaps before accepting recovery |
| Branch lead | During outages stop digital checkout and handovers. Use the approved numbered paper downtime process, reconcile payments and batch counts after recovery and require two-person review before entering missed transactions |
| Clinical lead and privacy lead | Verify prescribing, dispensing, records retention, pricing, tax, cross-border processing, consent, breach response, vendor agreements, training, backup custody and clinical safety. Review current [Sri Lankan DPA guidance](https://www.dpa.gov.lk/) and [NMRA requirements](https://www.nmra.gov.lk/) with qualified local professionals |

For a database backup, use a trusted operator workstation, restricted local permissions, a verified PostgreSQL service definition and a managed encryption recipient. Example for the application schema on an approved backup host with a binary-safe shell, pg_dump and age installed.

```bash
set -o pipefail
umask 077
pg_dump --dbname=service=ceylon_backup --schema=clinic --format=custom |
  age -R /secure/recipients.txt -o /secure/exports/clinic.dump.age
sha256sum /secure/exports/clinic.dump.age > /secure/exports/clinic.sha256
```

Verify the checksum before decryption. Decrypt only on the isolated recovery host. Inspect the archive with pg_restore --list, restore using pg_restore --exit-on-error into a prepared empty target with required identity and extension dependencies, and reapply reviewed public gateway definitions and permissions. Never point a restore at the running project. Export private objects via the authorized Storage API to encrypted media with a path and checksum manifest, restore into a private bucket and recheck direct denials. The local drill covers synthetic PostgreSQL only. Hosted backups, object transfer, key recovery, external copies and schedules are operator responsibilities.
