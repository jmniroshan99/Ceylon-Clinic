-- The branch gateway authenticates and serializes cashier writes.
-- Preserve server pricing, stock allocation, refunds and retry IDs from billing.
create or replace function clinic.sell(b uuid,x jsonb,r text,u uuid,m text) returns jsonb language plpgsql as $$
declare
 d clinic.branch; k uuid:=(x->>'id')::uuid; sh uuid; reserve boolean; opening numeric; z jsonb; basket jsonb:='[]'; it clinic.item; rec clinic.sale;
 n int; subtotal numeric:=0; due numeric; fee numeric; reduction numeric:=0; cut numeric; cash_in numeric(12,2);
 alt numeric(12,2); method_name text; approval uuid; c uuid:=(x->>'buyer')::uuid; buyer_name text; cap numeric;
 charge numeric:=0; draft uuid:=(x->>'draft')::uuid; ticket uuid:=(x->>'ticket')::uuid;
begin
 select * into rec from clinic.sale where branch=b and id=k and actor=u;
 if found then return to_jsonb(rec);end if;
 select * into strict d from clinic.branch where id=b;
 select id into sh from clinic.shift where branch=b and actor=u and closed is null;
 if sh is null and r='Cashier' and x ? 'opening' then
   opening:=(x->>'opening')::numeric;
   perform clinic.require(opening>=0 and opening<10000000000 and round(opening,2)=opening,'Check opening cash');
   insert into clinic.shift(branch,actor,float) values(b,u,opening) returning id into sh;
   insert into clinic.event(actor,role,org,branch,action,entity,result,fields)
    values(u,r,d.org,b,'shift',sh,'ok',array['opening','checkout']);
 end if;
 perform clinic.require(sh is not null,'Open a shift first');
 if c is not null then select label,credit_limit into strict buyer_name,cap from clinic.buyer where branch=b and id=c; end if;
 if draft is not null then
   delete from clinic.held_bill where branch=b and actor=u and id=draft and revision=(x->>'revision')::int;
   perform clinic.require(found,'Bill changed. Refresh stock.');
 end if;
 perform clinic.require(k is not null and jsonb_array_length(x->'lines') between 1 and 100);
 for z in select value from jsonb_array_elements(x->'lines') loop
   select * into strict it from clinic.item where branch=b and id=(z->>'item')::uuid;
   n:=(z->>'qty')::int;approval:=(z->>'approval')::uuid;
   perform clinic.require(n>0 and (it.service or (m<>'Clinic' and r<>'Receptionist')),'Invalid quantity');
   perform clinic.require(it.active and not clinic.blocked(b,it.id) and (not it.sealed or n%(it.strip*it.box)=0),'Inactive item or sealed pack');
   perform clinic.require(not(z?'price') or (z->>'price')::numeric=it.price,'Price changed');
   reserve:=it.rx and approval is null and r='Cashier' and coalesce(x->'reserve'='true'::jsonb,false);
   if reserve then
     -- A paid reservation allocates stock once. Only a subsequent clinical approval can create a fill.
     perform clinic.require((select count(*) from jsonb_array_elements(x->'lines') l where (l->>'item')::uuid=it.id)=1,'Separate prescription lines');
   elsif it.rx then
     perform clinic.pay_fill(b,approval,it.id,n,k);
     perform clinic.same_patient(b,k);
   else perform clinic.require(approval is null);end if;
   if not it.service then perform clinic.allocate(b,it.id,n,u,k);end if;
   cut:=case when coalesce((x->>'discount')::boolean,false) or coalesce((z->>'discount')::boolean,false) then round(it.price*n*d.discount/100,2) else 0 end;
   basket:=basket||jsonb_build_object('name',it.name,'item',it.id,'qty',n,'price',it.price,'approval',approval,'reserved',reserve,'discountAmount',cut,'unit',it.unit,'number',it.item_no);
   subtotal:=subtotal+it.price*n; reduction:=reduction+cut;
 end loop;
 if ticket is not null then
   update clinic.visit_extra e set sale=k where branch=b and visit=ticket and sale is null and
    exists(select from jsonb_array_elements(basket) l where (l->>'item')::uuid=e.service and (l->>'qty')::int=1);
   perform clinic.require(found,'Check consultation charge');
   perform clinic.require(not exists(select from clinic.fill f join clinic.rx p on p.branch=f.branch and p.id=f.rx
     join clinic.visit v on v.branch=p.branch and v.id=p.visit join clinic.visit w on w.branch=b and w.id=ticket
     where f.branch=b and f.sale=k and v.person<>w.person));
 end if;
 fee:=round((subtotal-reduction)*d.tax/100,2);due:=subtotal-reduction+fee;
 alt:=(x->>'other')::numeric;cash_in:=(x->>'cash')::numeric;method_name:=x->>'method';
 perform clinic.require(method_name=any(d.pay_methods) and (due=alt or 'Cash'=any(d.pay_methods))
  and ((alt=0 and method_name='Cash') or (alt>0 and method_name<>'Cash' and x->'confirmed'='true'::jsonb))
  and (alt<>due or alt=0 or cash_in=0) and alt<=due and cash_in>=due-alt and (x->>'expected')::numeric=due and cash_in=(x->>'cash')::numeric and alt=(x->>'other')::numeric,'Check payment and totals');
 if method_name='Customer credit' then
   perform clinic.require(d.credit_feature and cap>0 and c is not null and clinic.debt(b,c)+alt<=cap,'Credit limit exceeded');
   charge:=alt;
 end if;
 update clinic.branch set next_number=next_number+1 where id=b;
 insert into clinic.sale(branch,id,actor,shift,num,lines,total,cash,other,method,tendered,reduction,tax,buyer,credit,receipt_info)
 values(b,k,u,sh,d.next_number,basket,due,due-alt,alt-charge,method_name,cash_in,reduction,fee,c,charge,
 jsonb_build_object('address',d.address,'footer',d.footer,'header',d.header,'customer',buyer_name,'cashier',(select label from clinic.member where branch=b and uid=u),
 'invoice','INV-'||upper(d.slug)||'-'||to_char(clinic.day(),'YYYY')||'-'||lpad(d.next_number::text,greatest(6,length(d.next_number::text)),'0'))) returning * into rec;
 return to_jsonb(rec);
end$$;

alter function clinic.billing(text,uuid,jsonb,text,uuid,text) rename to billing_before_payment;
create function clinic.billing(op text,b uuid,x jsonb,r text,u uuid,m text) returns jsonb language plpgsql as $$
declare res jsonb;
begin
  res:=clinic.billing_before_payment(op,b,x,r,u,m);
  if op='stock' and r='Cashier' then
    return res||jsonb_build_object('cashier_payment',true);
  end if;
  return res;
end$$;

-- The receipt records the original reservation. A linked fill records subsequent approval.
alter function clinic.care(text,uuid,jsonb,text,uuid) rename to care_before_payment;
create function clinic.care(op text,b uuid,x jsonb,r text,u uuid) returns jsonb language plpgsql as $$
declare res jsonb; med clinic.rx; paid clinic.sale; n int; k uuid;
begin
  if op='approve' and r='Pharmacist' and nullif(x->>'paid_sale','') is not null then
    select * into strict med from clinic.rx where branch=b and id=(x->>'id')::uuid;
    select * into strict paid from clinic.sale where branch=b and id=(x->>'paid_sale')::uuid
      and reversed is null and not requested for update;
    n:=(x->>'qty')::int;
    perform clinic.require(x->'confirm'='true'::jsonb and x->'verified'='true'::jsonb and n>0
      and exists(select from jsonb_array_elements(paid.lines) l where l->'reserved'='true'::jsonb
        and (l->>'item')::uuid=med.item and (l->>'qty')::int=n)
      and not exists(select from clinic.fill f where f.branch=b and f.sale=paid.id and f.item=med.item)
      and not exists(select from clinic.rx where branch=b and corrects=med.id)
      and n+(select coalesce(sum(qty),0) from clinic.fill where branch=b and rx=med.id)<=med.qty,
      'Check receipt and prescription');
    perform clinic.require(not clinic.blocked(b,med.item)
      and exists(select from clinic.item where branch=b and id=med.item and active and rx)
      and not exists(select from clinic.move v join clinic.batch a on a.branch=v.branch and a.id=v.batch
        where v.branch=b and v.sale=paid.id and (a.expiry<clinic.day() or a.state<>'Available')),
      'Not eligible for handover');
    perform clinic.require(not exists(select from clinic.visit_extra e join clinic.visit v on v.branch=e.branch and v.id=e.visit
      join clinic.visit w on w.branch=e.branch and w.id=med.visit where e.branch=b and e.sale=paid.id and v.person<>w.person),
      'Separate patient transactions');
    insert into clinic.fill(branch,rx,item,qty,pharmacist,sale) values(b,med.id,med.item,n,u,paid.id) returning id into k;
    perform clinic.same_patient(b,paid.id);
    return jsonb_build_object('id',k);
  end if;
  res:=clinic.care_before_payment(op,b,x,r,u);
  if op='care' and r='Pharmacist' then
    return res||jsonb_build_object('reservations',(
      select coalesce(jsonb_agg(jsonb_build_object('sale',s.id,'invoice',s.receipt_info->>'invoice','at',s.at,
        'item',l->>'item','name',l->>'name','qty',l->'qty','unit',l->>'unit') order by s.at),'[]')
      from clinic.sale s cross join lateral jsonb_array_elements(s.lines) l
      where s.branch=b and s.reversed is null and not s.requested and l->'reserved'='true'::jsonb
        and not exists(select from clinic.fill f where f.branch=b and f.sale=s.id and f.item=(l->>'item')::uuid)
    ));
  end if;
  return res;
end$$;
revoke all on function clinic.sell(uuid,jsonb,text,uuid,text),
  clinic.billing_before_payment(text,uuid,jsonb,text,uuid,text),clinic.billing(text,uuid,jsonb,text,uuid,text),
  clinic.care_before_payment(text,uuid,jsonb,text,uuid),clinic.care(text,uuid,jsonb,text,uuid)
  from public,anon,authenticated;
