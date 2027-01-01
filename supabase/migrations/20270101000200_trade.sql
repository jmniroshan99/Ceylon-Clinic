create table clinic.item(branch uuid references clinic.branch,id uuid default gen_random_uuid(),barcode text not null,name text not null,generic text,strength text,form text,price numeric(12,2) not null check(price>0),ceiling numeric(12,2) check(ceiling>=price),rx boolean not null default false,service boolean not null default false,reorder int default 5 check(reorder>=0),primary key(branch,id),unique(branch,barcode));
create table clinic.supplier(branch uuid references clinic.branch,id uuid default gen_random_uuid(),name text not null,primary key(branch,id),unique(branch,name));
create table clinic.po(branch uuid,id uuid default gen_random_uuid(),supplier uuid not null,description text not null,at timestamptz default now(),received boolean default false,primary key(branch,id),foreign key(branch,supplier) references clinic.supplier);
create table clinic.batch(branch uuid,id uuid default gen_random_uuid(),item uuid not null,lot text not null,expiry date not null,qty int not null check(qty>=0),cost numeric(12,2) not null check(cost>=0),state text default 'Available' check(state in ('Available','Quarantine','Recalled')),purchase uuid,primary key(branch,id),foreign key(branch,item) references clinic.item,foreign key(branch,purchase) references clinic.po);
create unique index batch_once on clinic.batch(branch,item,lot) where state='Available';
create table clinic.shift(branch uuid, id uuid default gen_random_uuid(),actor uuid,opened timestamptz default now(),float numeric(12,2) not null check(float>=0),closed timestamptz,counted numeric(12,2) check(counted>=0),primary key(branch,id),foreign key(branch,actor) references clinic.member);
create unique index shift_open on clinic.shift(branch,actor) where closed is null;
create table clinic.sale(branch uuid,id uuid,actor uuid,shift uuid not null,num int not null,at timestamptz default now(),lines jsonb not null,total numeric(12,2) not null,cash numeric(12,2) not null,other numeric(12,2) not null,method text not null,tendered numeric(12,2) not null,reduction numeric(12,2),tax numeric(12,2),requested boolean default false,reversed timestamptz,approved_by uuid,primary key(branch,id),unique(branch,num),foreign key(branch,shift) references clinic.shift,foreign key(branch,actor) references clinic.member);
create table clinic.move(branch uuid,batch uuid,qty int not null,actor uuid,reason text,at timestamptz default now(),sale uuid,foreign key(branch,batch) references clinic.batch,foreign key(branch,sale) references clinic.sale deferrable initially deferred);
create function clinic.available(b uuid,k uuid) returns int language sql stable as $$select coalesce(sum(qty),0)::int from clinic.batch where branch=b and item=k and expiry>=clinic.day() and state='Available'$$;
create function clinic.allocate(b uuid,k uuid,amount int,u uuid,s uuid) returns void language plpgsql as $$
declare a clinic.batch; n int;
begin
 perform clinic.require(amount>0,'Invalid quantity');
 for a in select * from clinic.batch where branch=b and item=k and expiry>=clinic.day() and state='Available' and qty>0 order by expiry,id for update loop
 n:=least(amount,a.qty);
 update clinic.batch set qty=qty-n where branch=b and id=a.id;
 insert into clinic.move(branch,batch,qty,actor,reason,sale) values(b,a.id,-n,u,'Sale',s);
 amount:=amount-n;exit when amount=0;
 end loop;
 perform clinic.require(amount=0,'Insufficient eligible stock');
end$$;
create function clinic.receive(b uuid,x jsonb,u uuid) returns uuid language plpgsql as $$
declare k uuid; h uuid; n int:=(x->>'packs')::int*(x->>'units')::int; p uuid:=nullif(x->>'purchase','')::uuid;
begin
 perform clinic.require((x->>'packs')::int>0 and (x->>'units')::int>0 and length(trim(x->>'lot'))>0 and length(trim(x->>'barcode'))>0,'Check batch details');
 select id into k from clinic.item where branch=b and barcode=x->>'barcode' and not service;
 if k is null then
 insert into clinic.item(branch,barcode,name,generic,strength,form,price,ceiling,rx,reorder)
 values(b,x->>'barcode',x->>'name',x->>'generic',x->>'strength',x->>'form',(x->>'price')::numeric,nullif(x->>'ceiling','')::numeric,(x->>'rx')::boolean,coalesce((x->>'reorder')::int,5)) returning id into k;
 else perform clinic.require(exists(select from clinic.item where branch=b and id=k and name=x->>'name' and rx=(x->>'rx')::boolean and price=(x->>'price')::numeric),'Catalogue conflict');end if;
 perform clinic.require(not exists(select from clinic.batch where branch=b and item=k and lot=x->>'lot'),'Duplicate batch');
 insert into clinic.batch(branch,item,lot,expiry,qty,cost,purchase) values(b,k,x->>'lot',(x->>'expiry')::date,n,(x->>'cost')::numeric,p) returning id into h;
 insert into clinic.move(branch,batch,qty,actor,reason) values(b,h,n,u,'Received');
 update clinic.po set received=true where branch=b and id=p;
 return h;
end$$;
create function clinic.trade(op text,b uuid,x jsonb,r text,u uuid,m text) returns jsonb language plpgsql as $$
declare
 k uuid:=(x->>'id')::uuid; h uuid; sh uuid; dest uuid; z jsonb; basket jsonb:='[]';
 it clinic.item; lot clinic.batch; rec clinic.sale; n int; seq int; subtotal numeric:=0; due numeric; fee numeric; reduction numeric; cash_in numeric(12,2); alt numeric(12,2); method_name text; approval uuid;
begin
 if op='stock' and r in ('Cashier','Admin','Pharmacist') then
  return jsonb_build_object(
   'items',(select coalesce(jsonb_agg(to_jsonb(i)||jsonb_build_object('stock',clinic.available(b,i.id)) order by i.name),'[]') from clinic.item i where branch=b),
   'batches',case when r<>'Cashier' then (select coalesce(jsonb_agg(t order by expiry),'[]') from clinic.batch t where branch=b) end,
   'suppliers',case when r<>'Cashier' then (select coalesce(jsonb_agg(t),'[]') from clinic.supplier t where branch=b) end,
   'orders',case when r<>'Cashier' then (select coalesce(jsonb_agg(t),'[]') from clinic.po t where branch=b) end,
   'shifts',(select coalesce(jsonb_agg(t),'[]') from clinic.shift t where branch=b and actor=u and closed is null),
   'sales',(select coalesce(jsonb_agg(t order by at desc),'[]') from clinic.sale t where branch=b and (r='Admin' or actor=u)),
   'approvals',clinic.ready(b,r));
 elsif op='service' and r='Admin' and m<>'Pharmacy' then
  insert into clinic.item(branch,barcode,name,price,service) values(b,x->>'barcode',x->>'name',(x->>'price')::numeric,true)
  on conflict(branch,barcode) do update set price=excluded.price,name=excluded.name where item.service;
  perform clinic.require(found);
 elsif op='supplier' and r in ('Admin','Pharmacist') then insert into clinic.supplier(branch,name) values(b,x->>'name');
 elsif op='order' and r in ('Admin','Pharmacist') then insert into clinic.po(branch,supplier,description) values(b,(x->>'supplier')::uuid,x->>'description');
 elsif op='receive' and r='Pharmacist' and m<>'Clinic' then
  perform clinic.require(jsonb_array_length(x->'items') between 1 and 100);
  for z in select value from jsonb_array_elements(x->'items') loop h:=clinic.receive(b,z,u);end loop;
  return jsonb_build_object('id',h);
 elsif op in ('adjust','recall','transfer') and r='Pharmacist' then
  select * into strict lot from clinic.batch where branch=b and id=k for update;
  if op='recall' then update clinic.batch set state='Recalled' where branch=b and item=lot.item and batch.lot=lot.lot;
  else
   perform clinic.require(lot.state='Available' and length(trim(x->>'reason'))>=3);
   n:=(x->>'qty')::int;
   if op='transfer' then
    dest:=(x->>'dest')::uuid;
    perform clinic.require(n>0 and dest<>b and lot.expiry>=clinic.day() and exists(select from clinic.member a join clinic.branch d on d.id=a.branch where d.id=dest and d.active and d.mode<>'Clinic' and d.org=(select org from clinic.branch where id=b) and a.active and a.uid=u and a.role='Pharmacist'));
    perform 1 from clinic.branch where id=dest and active for update nowait;
    perform clinic.require(found);
    select * into strict it from clinic.item where branch=b and id=lot.item;
    h:=clinic.receive(dest,to_jsonb(it)||jsonb_build_object('packs',1,'units',n,'lot',lot.lot,'expiry',lot.expiry,'cost',lot.cost),u);
    n:=-n;
   end if;
   update clinic.batch set qty=qty+n where branch=b and id=k;
   insert into clinic.move(branch,batch,qty,actor,reason) values(b,k,n,u,op||' '||left(x->>'reason',100));
  end if;
 elsif op='shift' and r='Cashier' then insert into clinic.shift(branch,actor,float) values(b,u,(x->>'float')::numeric);
 elsif op='close' and r='Cashier' then
  perform clinic.require((x->>'counted')::numeric>=0);
  update clinic.shift set closed=now(),counted=(x->>'counted')::numeric where branch=b and actor=u and closed is null;perform clinic.require(found);
 elsif op='checkout' and r='Cashier' then
  select * into rec from clinic.sale where branch=b and id=k and actor=u;
  if found then return to_jsonb(rec);end if;
  select id into sh from clinic.shift where branch=b and actor=u and closed is null;
  perform clinic.require(sh is not null,'Open a shift first');
  perform clinic.require(k is not null and jsonb_array_length(x->'lines') between 1 and 100);
  for z in select value from jsonb_array_elements(x->'lines') loop
    select * into strict it from clinic.item where branch=b and id=(z->>'item')::uuid;
    n:=(z->>'qty')::int;approval:=(z->>'approval')::uuid;
    perform clinic.require(n>0 and (it.service or m<>'Clinic'),'Invalid quantity');
    if it.rx then perform clinic.pay_fill(b,approval,it.id,n,k);else perform clinic.require(approval is null);end if;
    if it.rx then perform clinic.same_patient(b,k);end if;
    if not it.service then perform clinic.allocate(b,it.id,n,u,k);end if;
    basket:=basket||jsonb_build_object('name',it.name,'item',it.id,'qty',n,'price',it.price,'approval',approval);
    subtotal:=subtotal+it.price*n;
  end loop;
  select round(subtotal*(case when (x->>'discount')::boolean then discount else 0 end)/100,2),tax,next_number into reduction,fee,seq from clinic.branch where id=b;
  fee:=round((subtotal-reduction)*fee/100,2);due:=subtotal-reduction+fee;
  alt:=(x->>'other')::numeric;cash_in:=(x->>'cash')::numeric;method_name:=x->>'method';
  perform clinic.require(method_name in ('Cash','Card','Bank','LankaQR') and ((alt=0 and method_name='Cash') or (alt>0 and method_name<>'Cash' and (x->>'confirmed')::boolean)) and alt<=due and cash_in>=due-alt and (x->>'expected')::numeric=due,'Check payment and totals');
  update clinic.branch set next_number=next_number+1 where id=b;
  insert into clinic.sale(branch,id,actor,shift,num,lines,total,cash,other,method,tendered,reduction,tax)
  values(b,k,u,sh,seq,basket,due,due-alt,alt,method_name,cash_in,reduction,fee) returning * into rec;
  return to_jsonb(rec);
 elsif op='refund' and r='Cashier' then
  update clinic.sale set requested=true where branch=b and id=k and actor=u and reversed is null and not requested;perform clinic.require(found);
 elsif op='reverse' and r='Admin' then
  update clinic.sale set reversed=now(),approved_by=u where branch=b and id=k and actor<>u and requested and reversed is null returning * into rec;
  perform clinic.require(found);
  for lot in select a.* from clinic.batch a join clinic.move v on v.branch=a.branch and v.batch=a.id where v.branch=b and v.sale=k group by a.branch,a.id loop
   select -sum(qty) into n from clinic.move where branch=b and sale=k and batch=lot.id;
   insert into clinic.batch(branch,item,lot,expiry,qty,cost,state) values(b,lot.item,lot.lot,lot.expiry,n,lot.cost,'Quarantine') returning id into h;
   insert into clinic.move(branch,batch,qty,actor,reason,sale) values(b,h,n,u,'Reversal',k);
  end loop;
 elsif op='report' and r='Admin' then return clinic.report(b,x);
 else raise exception 'Access denied';end if;
 return '{}'::jsonb;
end$$;
