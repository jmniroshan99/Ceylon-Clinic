import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
export const billingMigration = '20270101001200_billing.sql'
export const billingInstall = `-- After 06-inventory.sql and 07-inventory-verify.sql. Safe to retry.
do $install$
begin
 perform pg_advisory_xact_lock(20270101001200);
 if to_regprocedure('clinic.billing(text,uuid,jsonb,text,uuid,text)') is null then
  if to_regprocedure('clinic.platform_stock(jsonb)') is null then raise exception 'Complete the inventory migration first';end if;
  ${readFileSync('supabase/migrations/' + billingMigration, 'utf8')}
 end if;
end $install$;
notify pgrst,'reload schema';
`
export const billingVerify = `-- Read only. All columns should be true.
select
 (select count(*)=6 and bool_and(rowsecurity) from pg_tables where schemaname='clinic' and tablename in ('buyer','journal','held_bill','till_request','catalogue_hold','visit_extra')) as private_tables,
 not has_function_privilege('authenticated','clinic.sell(uuid,jsonb,text,uuid,text)','execute') as private_checkout,
 not has_function_privilege('anon','public.clinic_rpc(text,uuid,jsonb)','execute') as private_gateway,
 has_function_privilege('authenticated','public.clinic_rpc(text,uuid,jsonb)','execute') as authorised_gateway,
 not exists(select from clinic.sale where cash+other+credit<>total or credit<0) as balanced_sales,
 not exists(select from clinic.batch where qty<0) as nonnegative_stock,
 not exists(select from clinic.journal where actor=approved_by) as independent_approval;
`
export function prepareBilling(path = '.local/supabase') {
  mkdirSync(path, { recursive: true })
  writeFileSync(path + '/08-billing.sql', billingInstall)
  writeFileSync(path + '/09-billing-verify.sql', billingVerify)
}
if (import.meta.main) prepareBilling()
