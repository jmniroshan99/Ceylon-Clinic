import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
export const inventoryMigration = '20270101001100_inventory.sql'
const migration = readFileSync('supabase/migrations/' + inventoryMigration, 'utf8')
export const installInventory = `-- Run after 05-medicines-finish.sql. Atomic and safe to retry.
do $upgrade$
begin
  perform pg_advisory_xact_lock(20270101001100);
  if to_regprocedure('clinic.receive_checked(uuid,jsonb,uuid)') is null then
    if to_regprocedure('clinic.receive_batch(uuid,jsonb,uuid)') is null then
      raise exception 'Complete 04 and 05 medicines first.';
    end if;
    lock table clinic.item in access exclusive mode;
    ${migration}
  end if;
end $upgrade$;
select count(*) as numbered_medicines from clinic.nmra_medicine where item_no is not null;
`
export const verifyInventory = `-- Read only. All checks should return true.
select
 (select count(*)=6647 and count(distinct item_no)=6647 from clinic.nmra_medicine) as numbered_register,
 not exists(select from clinic.item where item_no is null) as numbered_products,
 not exists(select from clinic.item group by branch,item_no having count(*)>1) as unique_in_branch,
 not exists(select from clinic.batch where qty<0) as nonnegative,
 (select count(*)=4 and bool_and(rowsecurity) from pg_tables where schemaname='clinic'
 and tablename in ('inventory_document','inventory_request','price_change','inventory_counter')) as private_tables,
 not has_function_privilege('authenticated','clinic.save_product(uuid,jsonb,text)','execute')
 and not has_function_privilege('anon','clinic.inventory(text,uuid,jsonb,text,uuid)','execute') as private_functions,
 to_regprocedure('clinic.platform_stock(jsonb)') is not null as platform_monitor;
`
export function prepareInventory(path = '.local/supabase') {
  mkdirSync(path, { recursive: true })
  for (const [name, sql] of [
    ['06-inventory.sql', installInventory],
    ['07-inventory-verify.sql', verifyInventory],
  ]) {
    assert.ok(Buffer.byteLength(sql) < 750000)
    writeFileSync(path + '/' + name, sql)
  }
}
if (import.meta.main) prepareInventory()
