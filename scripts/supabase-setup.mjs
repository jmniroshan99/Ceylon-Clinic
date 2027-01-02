import { retailMigration, prepareRetail } from './retail.mjs'
import { stockMigration, prepareStock } from './admin-stock.mjs'
import { cashierMigration, prepareCashier } from './cashier-bill.mjs'
import { paymentMigration, preparePayment } from './cashier-payment.mjs'
import { billingMigration, prepareBilling } from './billing.mjs'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { medicineMigration, writeMedicineParts } from './medicines.mjs'
import { inventoryMigration, prepareInventory } from './inventory.mjs'

export function installer() {
  const names = readdirSync('supabase/migrations')
    .filter(
      (n) =>
        n.endsWith('.sql') &&
        ![
          retailMigration,
          medicineMigration,
          inventoryMigration,
          billingMigration,
          stockMigration,
          cashierMigration,
          paymentMigration,
          '20270101001600_receipts.sql',
          '20270101001700_cashier_history.sql',
          '20270101001800_performance.sql',
          '20270101001900_staff_management.sql',
          '20270101002000_staff_usernames.sql',
          '20270101002100_audit_performance.sql',
        ].includes(n),
    )
    .sort()
  const versions = names.map((name) => name.split('_')[0])
  if (!names.length || new Set(versions).size !== names.length || versions.some((v) => !/^\d{14}$/.test(v))) {
    throw Error('Check Supabase migration filenames and versions')
  }
  return [
    '-- Ceylon Clinic. Run this entire file once in the SQL Editor of a NEW pilot project.',
    '-- Do not combine this installer with supabase db push for the same versions.',
    'begin;',
    "do $$ begin if to_regnamespace('clinic') is not null then raise exception 'Ceylon Clinic schema already exists. Use the verification script instead.'; end if; end $$;",
    ...names.map((name) => '-- ' + name + '\n' + readFileSync('supabase/migrations/' + name, 'utf8').trim()),
    "notify pgrst, 'reload schema';",
    'commit;',
    "select 'Schema installed. Create the verified owner account next.' as result;",
    '',
  ].join('\n\n')
}

export function receiptInstall() {
  const receipts = readFileSync('supabase/migrations/20270101001600_receipts.sql', 'utf8')
  return `-- Apply after 12-cashier-payment.sql
begin;
do $install_receipts$
begin
 perform pg_advisory_xact_lock(20270101001600);
 if to_regprocedure('clinic.billing_before_payment(text,uuid,jsonb,text,uuid,text)') is null then
   raise exception 'Run 12-cashier-payment.sql first';
 end if;
 if to_regprocedure('clinic.billing_before_receipts(text,uuid,jsonb,text,uuid,text)') is null then
   ${receipts}
 end if;
end $install_receipts$;
commit;
select to_regprocedure('clinic.receipts(uuid,jsonb,text,uuid)') is not null as receipts_installed;
`
}
export function cashierHistoryInstall() {
  const migration = readFileSync('supabase/migrations/20270101001700_cashier_history.sql', 'utf8')
  return `-- Apply after 13-receipts.sql
begin;
do $cashier_history$
begin
 perform pg_advisory_xact_lock(20270101001700);
 if to_regprocedure('clinic.billing_before_receipts(text,uuid,jsonb,text,uuid,text)') is null then
   raise exception 'Run 13-receipts.sql first';
 end if;
 if to_regprocedure('clinic.billing_before_cashier_history(text,uuid,jsonb,text,uuid,text)') is null then
   ${migration}
 end if;
end $cashier_history$;
commit;
select to_regprocedure('clinic.billing_before_cashier_history(text,uuid,jsonb,text,uuid,text)') is not null as cashier_history_installed;
`
}

export function performanceInstall() {
  const sql = readFileSync('supabase/migrations/20270101001800_performance.sql', 'utf8')
  return `-- Apply after 14-cashier-history.sql
begin;
do $performance$
begin
 perform pg_advisory_xact_lock(20270101001800);
 if to_regprocedure('clinic.billing_before_cashier_history(text,uuid,jsonb,text,uuid,text)') is null then
  raise exception 'Run 14-cashier-history.sql first';
 end if;
 if to_regprocedure('clinic.billing_before_performance(text,uuid,jsonb,text,uuid,text)') is null then
  ${sql}
 end if;
end $performance$;
commit;
select to_regprocedure('clinic.system_health()') is not null as performance_installed;
`
}

export function staffInstall() {
  const sql = readFileSync('supabase/migrations/20270101001900_staff_management.sql', 'utf8')
  return `-- Apply after 15-performance.sql
begin;
do $staff_management$
begin
 perform pg_advisory_xact_lock(20270101001900);
 if to_regprocedure('clinic.system_health()') is null then
  raise exception 'Run 15-performance.sql first';
 end if;
 if to_regclass('clinic.employee') is null then
  ${sql}
 end if;
end $staff_management$;
commit;
select to_regprocedure('clinic.claim_staff(uuid)') is not null as staff_management_installed;
`
}

export function usernameInstall() {
  return readFileSync('supabase/migrations/20270101002000_staff_usernames.sql', 'utf8')
}

export function monitorInstall() {
  return readFileSync('supabase/migrations/20270101002100_audit_performance.sql', 'utf8')
}

export function prepare() {
  const path = resolve('.local/supabase')
  mkdirSync(path, { recursive: true })
  writeFileSync(path + '/01-install.sql', installer())
  writeMedicineParts(path)
  prepareInventory(path)
  prepareBilling(path)
  prepareStock(path)
  prepareCashier(path)
  preparePayment(path)
  writeFileSync(path + '/13-receipts.sql', receiptInstall())
  writeFileSync(path + '/14-cashier-history.sql', cashierHistoryInstall())
  writeFileSync(path + '/15-performance.sql', performanceInstall())
  writeFileSync(path + '/16-staff-management.sql', staffInstall())
  writeFileSync(path + '/17-staff-usernames.sql', usernameInstall())
  writeFileSync(path + '/18-audit-performance.sql', monitorInstall())
  prepareRetail(path)
  for (const script of ['02-owner.sql', '03-verify.sql', '18-verify-audit.sql']) {
    writeFileSync(path + '/' + script, readFileSync('scripts/supabase/' + script))
  }
  if (!existsSync('.env.local')) {
    writeFileSync(
      '.env.local',
      '# Browser values only. Paste from Supabase Connect.\nVITE_SUPABASE_URL=\nVITE_SUPABASE_PUBLISHABLE_KEY=\n',
      { flag: 'wx', mode: 0o600 },
    )
  }
  console.log('Dashboard SQL files prepared in', path)
  console.log('Open docs/SUPABASE.md for the installation order. Existing .env.local settings are preserved.')
  console.log('No remote changes were made.')
}
if (import.meta.main) prepare()
