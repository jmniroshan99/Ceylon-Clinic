import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
export const cashierMigration = '20270101001400_cashier_bill.sql'
export const cashierInstall = `-- Pilot upgrade after 10-admin-stock.sql. Safe to retry.
-- Correct untouched Centre Admin first receipts for unflagged I / II A products.
do $upgrade$
begin
 perform pg_advisory_xact_lock(20270101001400);
 if to_regprocedure('clinic.trade_before_admin_stock(text,uuid,jsonb,text,uuid,text)') is null then
   raise exception 'Complete 10-admin-stock.sql first.';
 end if;
 if to_regprocedure('clinic.save_product_before_cashier_bill(uuid,jsonb,text)') is null then
   ${readFileSync('supabase/migrations/' + cashierMigration, 'utf8')}
 end if;
end $upgrade$;
notify pgrst,'reload schema';
`
export const cashierVerify = `select
 to_regprocedure('clinic.save_product_before_cashier_bill(uuid,jsonb,text)') is not null as installed,
 not has_function_privilege('authenticated','clinic.save_product(uuid,jsonb,text)','execute')
 and not has_function_privilege('anon','clinic.save_product_before_cashier_bill(uuid,jsonb,text)','execute') as private_functions,
 (select count(*) from clinic.event where action='cashier_bill_default') as products_updated;`
export function prepareCashier(path = '.local/supabase') {
  mkdirSync(path, { recursive: true })
  writeFileSync(path + '/11-cashier-bill.sql', cashierInstall + cashierVerify + '\n')
}
if (import.meta.main) prepareCashier()
