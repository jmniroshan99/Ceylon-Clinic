import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cashierInstall } from './cashier-bill.mjs'

export const paymentMigration = '20270101001500_cashier_payment.sql'
export const paymentInstall = `-- Pilot payment upgrade. Requires 10-admin-stock.sql. Includes 11 if missing.
begin;
${cashierInstall}
do $payments$
begin
 perform pg_advisory_xact_lock(20270101001500);
 if to_regprocedure('clinic.billing_before_payment(text,uuid,jsonb,text,uuid,text)') is null then
   ${readFileSync('supabase/migrations/' + paymentMigration, 'utf8')}
 end if;
end $payments$;
notify pgrst,'reload schema';
commit;
`
export const paymentVerify = `select
 to_regprocedure('clinic.billing_before_payment(text,uuid,jsonb,text,uuid,text)') is not null as installed,
 not has_function_privilege('authenticated','clinic.sell(uuid,jsonb,text,uuid,text)','execute')
 and not has_function_privilege('anon','clinic.care(text,uuid,jsonb,text,uuid)','execute')
 and not has_function_privilege('authenticated','clinic.billing(text,uuid,jsonb,text,uuid,text)','execute') as private_functions,
 not exists(select from clinic.sale where cash+other+credit<>total) as balanced_payments;`
export function preparePayment(path = '.local/supabase') {
  mkdirSync(path, { recursive: true })
  writeFileSync(path + '/12-cashier-payment.sql', paymentInstall + paymentVerify + '\n')
}
if (import.meta.main) preparePayment()
