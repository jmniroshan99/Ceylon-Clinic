-- Centre Admin receipt of one physical batch. Retain all existing role-specific operations.
alter function clinic.trade(text,uuid,jsonb,text,uuid,text) rename to trade_before_admin_stock;
create function clinic.trade(op text,b uuid,x jsonb,r text,u uuid,m text)
returns jsonb language plpgsql as $$
declare
  i clinic.item;
  med clinic.nmra_medicine;
  result jsonb;
  k uuid;
  request_id uuid;
  batch_id uuid;
  qty int;
  cost numeric;
  price numeric;
  batch_lot text;
  expires date;
  ref text;
  unit_name text;
begin
  if r<>'Admin' or m='Clinic' or op not in ('stock','receive') then
    return clinic.trade_before_admin_stock(op,b,x,r,u,m);
  end if;
  if op='stock' then
    return clinic.trade_before_admin_stock(op,b,x,r,u,m)||jsonb_build_object('admin_stock',true);
  end if;

  -- The RPC checks the active membership, MFA, branch lock and Create permission.
  perform clinic.require(x->'quick'='true'::jsonb and x->'checked'='true'::jsonb
    and not (x ? 'items' or x ? 'id') and x->>'inventory_request' is not null);
  request_id:=(x->>'inventory_request')::uuid;
  select q.result into result from clinic.inventory_request q
   where branch=b and actor=u and request=request_id and operation='admin_stock';
  if found then
    perform clinic.require(result->'input'=x,'Receipt already submitted');
    return result-'input';
  end if;
  qty:=(x->>'qty')::int;
  cost:=(x->>'cost')::numeric;
  price:=(x->>'price')::numeric;
  batch_lot:=trim(x->>'lot');
  expires:=(x->>'expiry')::date;
  perform clinic.require(qty>0 and length(batch_lot) between 1 and 80 and isfinite(expires) and expires>=clinic.day()
    and cost>=0 and cost<10000000000 and round(cost,2)=cost
    and price>0 and price<10000000000 and round(price,2)=price,'Check batch details');

  if x->>'item' is not null then
    k:=(x->>'item')::uuid;
  else
    -- First receipt and product creation must succeed or roll back together.
    select * into med from clinic.nmra_medicine where id=x->>'nmra_id';
    perform clinic.require(found and cardinality(med.flags)=0,'Registration needs review');
    perform clinic.require(not exists(select from clinic.item where branch=b and nmra_id=med.id),
      'Product already exists. Refresh inventory.');
    unit_name:=trim(x->>'unit');
    perform clinic.require(length(trim(x->>'strength')) between 1 and 160 and length(unit_name) between 1 and 40
      and length(coalesce(x->>'barcode',''))<=80,'Check product details');
    k:=clinic.save_product(b,jsonb_build_object(
      'nmra_id',med.id,'strength',trim(x->>'strength'),'unit',unit_name,'price',price,
      'barcode',nullif(trim(x->>'barcode'),''),'ceiling',x->>'ceiling','ceiling_checked',x->'checked'
    ),r);
  end if;
  select * into i from clinic.item where branch=b and id=k and active and not service for update;
  perform clinic.require(found and i.price=price and i.unit=x->>'unit','Check product details');
  perform clinic.require(not clinic.blocked(b,k),'Catalogue hold');
  perform clinic.require(not exists(select from clinic.batch a where a.branch=b and a.item=k and lower(trim(a.lot))=lower(batch_lot)),'Duplicate batch');
  perform set_config('clinic.transfer','',true);
  ref:=clinic.next_code('GRN',true);
  perform set_config('clinic.document',ref,true);
  batch_id:=clinic.receive(b,to_jsonb(i)||jsonb_build_object(
    'lot',batch_lot,'expiry',expires,'cost',cost,'packs',1,'units',qty
  ),u);
  result:=jsonb_build_object('id',batch_id,'item',k,'number',i.item_no,'reference',ref,'stock',clinic.available(b,k));
  insert into clinic.inventory_request(branch,actor,request,operation,result)
    values(b,u,request_id,'admin_stock',result||jsonb_build_object('input',x));
  return result;
end$$;
revoke all on function clinic.trade(text,uuid,jsonb,text,uuid,text) from public,anon,authenticated;
revoke all on function clinic.trade_before_admin_stock(text,uuid,jsonb,text,uuid,text) from public,anon,authenticated;
