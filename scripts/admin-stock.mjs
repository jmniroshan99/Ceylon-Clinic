import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
export const stockMigration = '20270101001300_admin_stock.sql'
export const stockInstall = `-- Run after 09-billing-verify.sql. Safe to retry.
do $upgrade$
begin
 perform pg_advisory_xact_lock(20270101001300);
 if to_regprocedure('clinic.billing(text,uuid,jsonb,text,uuid,text)') is null then
   raise exception 'Complete 08-billing.sql first.';
 end if;
 if to_regprocedure('clinic.trade_before_admin_stock(text,uuid,jsonb,text,uuid,text)') is null then
   ${readFileSync('supabase/migrations/' + stockMigration, 'utf8')}
 end if;
end $upgrade$;
notify pgrst,'reload schema';
`
export const stockVerify = `-- Read only. All checks should be true.
select
 to_regprocedure('clinic.trade_before_admin_stock(text,uuid,jsonb,text,uuid,text)') is not null as installed,
 not has_function_privilege('authenticated','clinic.trade(text,uuid,jsonb,text,uuid,text)','execute')
 and not has_function_privilege('anon','clinic.trade_before_admin_stock(text,uuid,jsonb,text,uuid,text)','execute') as private_functions,
 not exists(select from clinic.batch where qty<0) as nonnegative_stock;`
export function prepareStock(path = '.local/supabase') {
  mkdirSync(path, { recursive: true })
  writeFileSync(path + '/10-admin-stock.sql', stockInstall + stockVerify + '\n')
}
if (import.meta.main) prepareStock()
