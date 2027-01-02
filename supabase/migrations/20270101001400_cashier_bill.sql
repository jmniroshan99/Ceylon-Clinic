-- Mirror the pilot's existing catalogue allowlist for the initial Centre Admin default.
-- Read the private register, never caller-provided schedule or product details.
create function clinic.direct_bill_default(source_id text) returns boolean language sql stable as $$
  select exists(select from clinic.nmra_medicine m where m.id=source_id
    and cardinality(m.flags)=0 and replace(m.schedule,' ','') in ('I','IIA'))
$$;
alter function clinic.save_product(uuid,jsonb,text) rename to save_product_before_cashier_bill;
create function clinic.save_product(b uuid,x jsonb,r text) returns uuid language plpgsql as $$
declare k uuid;
begin
  k:=clinic.save_product_before_cashier_bill(b,x,r);
  -- Updating prices, receiving another lot or replaying a request cannot clear an Rx restriction.
  if r='Admin' and x->>'id' is null and coalesce((x->>'rx')::boolean,false)=false then
    update clinic.item i set rx=false where i.branch=b and i.id=k
      and clinic.direct_bill_default(i.nmra_id);
  end if;
  return k;
end$$;
revoke all on function clinic.direct_bill_default(text),clinic.save_product(uuid,jsonb,text),
  clinic.save_product_before_cashier_bill(uuid,jsonb,text) from public,anon,authenticated;

-- Correct only first receipts traceable to the old Add stock form. Leave manually
-- edited products, clinical records, holds and ambiguous provenance untouched.
lock table clinic.item,clinic.rx,clinic.till_request in share row exclusive mode;
with corrected as (
  update clinic.item i set rx=false
  where i.rx and i.active and not i.service and clinic.direct_bill_default(i.nmra_id)
    and not clinic.blocked(i.branch,i.id)
    and exists(select from clinic.inventory_request q
      where q.branch=i.branch and q.operation='admin_stock'
      and q.result->>'item'=i.id::text and q.result->'input'->>'item' is null
      and q.result->'input'->>'nmra_id'=i.nmra_id and not (q.result->'input' ? 'rx'))
    and not exists(select from clinic.event e where e.branch=i.branch and e.entity=i.id
      and e.action='product' and e.result='ok')
    and not exists(select from clinic.rx p where p.branch=i.branch and p.item=i.id)
  returning i.branch,i.id,i.item_no
), closed as (
  update clinic.till_request t set completed=now() from corrected c
  where t.branch=c.branch and t.number=c.item_no and t.kind='review' and t.completed is null
  returning t.branch,t.number
)
insert into clinic.event(role,branch,org,action,entity,result,fields)
select 'System',c.branch,b.org,'cashier_bill_default',c.id,'ok',
  array['rx',c.item_no,(select count(*)::text from closed where branch=c.branch and number=c.item_no)]
from corrected c join clinic.branch b on b.id=c.branch;
