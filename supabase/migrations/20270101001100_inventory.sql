-- Ceylon Clinic inventory. Applies after the NMRA migration. No sample balances.
create table clinic.inventory_counter (prefix text primary key, last_no bigint not null);
create function clinic.next_code(p text, annual boolean default false) returns text language plpgsql as $$
declare prefix_key text:=p||case when annual then '-'||to_char(clinic.day(),'YYYY') else '' end; n text;
begin
  insert into clinic.inventory_counter(prefix,last_no) values(prefix_key,1)
    on conflict(prefix) do update set last_no=clinic.inventory_counter.last_no+1 returning last_no::text into n;
  return prefix_key||'-'||lpad(n,greatest(6,length(n)),'0');
end$$;

alter table clinic.nmra_medicine add column item_no text unique;
-- The original release has immutable numeric source rows. Future records allocate once on insert.
with numbered as (select id,row_number() over(order by source_rows[1],id) n from clinic.nmra_medicine)
update clinic.nmra_medicine m set item_no='MED-'||lpad(n::text,6,'0') from numbered where m.id=numbered.id;
insert into clinic.inventory_counter select 'MED',count(*) from clinic.nmra_medicine;
alter table clinic.nmra_medicine alter column item_no set not null,
  alter column item_no set default clinic.next_code('MED');

alter table clinic.item
 add column item_no text, add column category text not null default 'GEN'
   check(category in ('MED','EQP','SUR','VIT','PER','BAB','COS','GEN','CON','SRV')),
 add column active boolean not null default true,
 add column unit text not null default 'Piece' check(length(trim(unit))>0),
 add column strip int not null default 1 check(strip>0),
 add column box int not null default 1 check(box>0),
 add column sealed boolean not null default false,
 add column minimum int not null default 10 check(minimum>=0),
 add column maximum int check(maximum>=0),
 add column replenish int not null default 50 check(replenish>0),
 add column rack text, add column shelf text,
 add column details jsonb not null default '{}',
 add column supplier uuid, add foreign key(branch,supplier) references clinic.supplier,
 alter column reorder set default 20;
alter table clinic.branch alter column warning set default 90,
 add column inventory_access jsonb not null default '{}';
alter table clinic.po add column code text unique default clinic.next_code('PO',true),
 add column approved_by uuid, add column lines jsonb not null default '[]';
alter table clinic.batch add column made date, add column received_at timestamptz;
alter table clinic.move add column reference text, add column before_qty int, add column after_qty int,
 add column approved_by uuid;
create index inventory_moves on clinic.move(branch,at desc);
create index inventory_fefo on clinic.batch(branch,item,state,expiry) where qty>0;
create index inventory_reference on clinic.item(branch,nmra_id);

create table clinic.inventory_document(
 branch uuid references clinic.branch, id uuid default gen_random_uuid(), code text unique not null,
 kind text not null, state text not null check(state in ('Draft','Pending','Completed','Reversed','Rejected')),
 payload jsonb not null, actor uuid not null, approved_by uuid, reversed_by uuid, reversal text,
 at timestamptz not null default now(), completed timestamptz, primary key(branch,id),
 foreign key(branch,actor) references clinic.member, foreign key(branch,approved_by) references clinic.member
);
create unique index grn_invoice on clinic.inventory_document(branch,(payload->>'supplier'),lower(trim(payload->>'invoice')))
 where kind='GRN' and state='Completed';
create table clinic.inventory_request(branch uuid, actor uuid, request uuid, operation text, result jsonb,
 primary key(branch,actor,request), foreign key(branch) references clinic.branch);
create table clinic.price_change(branch uuid,item uuid, actor uuid, at timestamptz default now(),
 old_price numeric(12,2),new_price numeric(12,2), foreign key(branch,item) references clinic.item);
do $privacy$ declare tab text; begin
 foreach tab in array array['inventory_counter','inventory_document','inventory_request','price_change'] loop
   execute format('alter table clinic.%I enable row level security',tab);
   execute format('revoke all on clinic.%I from public,anon,authenticated',tab);
 end loop;
end $privacy$;

-- Preserve a shared registration number across branches. Additional pack variants get distinct codes.
do $backfill$ declare i record; begin
 for i in select a.branch,a.id,m.item_no,
    case when a.service then 'SRV' when a.nmra_id is not null or a.rx then 'MED' else 'GEN' end cat,
    row_number() over(partition by a.branch,a.nmra_id order by a.id) variant
  from clinic.item a left join clinic.nmra_medicine m on m.id=a.nmra_id order by a.branch,a.id loop
   update clinic.item set category=i.cat,
     item_no=coalesce(case when i.variant=1 then i.item_no end,clinic.next_code(i.cat))
     where branch=i.branch and id=i.id;
 end loop;
end $backfill$;
alter table clinic.item alter column item_no set not null,add unique(branch,item_no);
create function clinic.number_item() returns trigger language plpgsql as $$
begin
 if tg_op='UPDATE' then
   perform clinic.require(new.item_no=old.item_no,'Item number is permanent');
   return new;
 end if;
 if new.service then new.category:='SRV'; elsif new.nmra_id is not null then
   new.category:='MED';
   if new.item_no is null then
     select item_no into new.item_no from clinic.nmra_medicine where id=new.nmra_id;
     if exists(select from clinic.item where branch=new.branch and item_no=new.item_no) then new.item_no:=null;end if;
   end if;
 elsif new.rx then new.category:='MED';
 end if;
 new.item_no:=coalesce(new.item_no,clinic.next_code(new.category));
 new.barcode:=coalesce(nullif(trim(new.barcode),''),new.item_no);
 perform clinic.require(new.barcode=new.item_no or upper(new.barcode)!~'^[A-Z]{3}-[0-9]{6,}$','Barcode conflicts with item number');
 return new;
end$$;
create trigger number_product before insert or update of item_no on clinic.item for each row execute function clinic.number_item();
create function clinic.price_log() returns trigger language plpgsql as $$
begin
 if new.price is distinct from old.price then
   insert into clinic.price_change values(new.branch,new.id,auth.uid(),now(),old.price,new.price);
 end if;
 return new;
end$$;
create trigger item_price after update of price on clinic.item for each row execute function clinic.price_log();
create function clinic.record_move() returns trigger language plpgsql as $$
begin
 if tg_op<>'INSERT' then raise exception 'Permanent stock movement';end if;
 select qty into new.after_qty from clinic.batch where branch=new.branch and id=new.batch;
 new.before_qty:=new.after_qty-new.qty;
 new.reference:=coalesce(new.reference,nullif(current_setting('clinic.document',true),''),
   case when new.sale is not null then new.sale::text else
   clinic.next_code(case when new.reason='Received' then 'GRN' when new.reason like 'transfer %' then 'STR' else 'ADJ' end,true) end);
 return new;
end$$;
create trigger inventory_ledger before insert or update or delete on clinic.move for each row execute function clinic.record_move();
create or replace function clinic.available(b uuid,k uuid) returns int language sql stable as $$
 select coalesce(sum(a.qty),0)::int from clinic.batch a join clinic.item i on (i.branch,i.id)=(a.branch,a.item)
 where a.branch=b and a.item=k and i.active and a.expiry>=clinic.day() and a.state='Available'
$$;


create function clinic.save_product(b uuid,x jsonb,r text) returns uuid language plpgsql as $$
declare
 k uuid:=(x->>'id')::uuid; i clinic.item; med clinic.nmra_medicine; label text; code text; linked text;
 cat text:=coalesce(x->>'category','GEN'); meta jsonb:=coalesce(x->'details','{}');
begin
 perform clinic.require(r in ('Admin','Pharmacist','Super Admin') and cat<>'SRV' and jsonb_typeof(meta)='object');
 perform clinic.require(coalesce(nullif(meta->>'lead','')::numeric,0)>=0 and
   coalesce(nullif(meta->>'warning','')::int,90) between 1 and 3650 and
   coalesce(nullif(meta->>'critical','')::int,30) between 1 and coalesce(nullif(meta->>'warning','')::int,(select warning from clinic.branch where id=b)) and
   coalesce(nullif(meta->>'tax','')::numeric,0) between 0 and 100 and
   coalesce(nullif(meta->>'discount','')::numeric,0) between 0 and 100 and
   coalesce(nullif(meta->>'supplierDiscount','')::numeric,0) between 0 and 100,'Check product details');
 if k is not null then
   select * into strict i from clinic.item where branch=b and id=k and not service for update;
   perform clinic.require(r<>'Pharmacist' or (select inventory_access @> '{"pricePharmacy":true}' from clinic.branch where id=b)
       or ((x->>'price')::numeric=i.price and nullif(x->>'ceiling','')::numeric is not distinct from i.ceiling),'Admin sets prices');
   cat:=i.category;
   linked:=i.nmra_id;
 else linked:=nullif(x->>'nmra_id','');end if;
 if nullif(x->>'ceiling','')::numeric is distinct from i.ceiling then
   perform clinic.require((x->>'ceiling_checked')::boolean,'Verify the price ceiling');
 end if;
 label:=trim(x->>'name');
 if linked is not null then
   select * into strict med from clinic.nmra_medicine where id=linked;
   perform clinic.require(cardinality(med.flags)=0,'Registration needs review');
   label:=coalesce(nullif(med.brand,''),med.generic)||' · '||med.reg_no;
   cat:='MED';
   meta:=meta||jsonb_build_object('registration',med.reg_no,'schedule',med.schedule,'brand',med.brand,
     'manufacturer',med.manufacturer,'country',med.country);
 end if;
 perform clinic.require(length(label)>0 and (x->>'price')::numeric>0 and
   coalesce((x->>'minimum')::int,10)<=coalesce((x->>'reorder')::int,20)
   and coalesce(nullif(x->>'maximum','')::int,2147483647)>=coalesce((x->>'reorder')::int,20),'Check product details');
 perform clinic.require(coalesce((x->>'strip')::int,1)::bigint*coalesce((x->>'box')::int,1)<=2147483647);
 if coalesce((x->>'sealed')::boolean,false) then
   perform clinic.require(not exists(select from clinic.batch where branch=b and item=k
      and qty%(coalesce((x->>'strip')::int,1)*coalesce((x->>'box')::int,1))<>0),'Sealed pack');
 end if;
 if cat='MED' then perform clinic.require(length(trim(x->>'strength'))>0,'Check strength');end if;
 if k is null then
   insert into clinic.item(branch,barcode,name,category,nmra_id,price,rx)
   values(b,x->>'barcode',label,cat,linked,(x->>'price')::numeric,
     case when cat='MED' then true else coalesce((x->>'rx')::boolean,false) end)
   returning id into k;
 else
   perform clinic.require((i.unit=coalesce(x->>'unit',i.unit) and i.strip=coalesce((x->>'strip')::int,1)
       and i.box=coalesce((x->>'box')::int,1) and (not i.sealed or (x->>'sealed')::boolean)
       and (linked is null or i.strength=x->>'strength'))
       or not exists(select from clinic.batch where branch=b and item=k),'Create a separate pack variant');
 end if;
 update clinic.item set name=label, generic=coalesce(med.generic,x->>'generic'),form=coalesce(med.form,x->>'form'),
   strength=x->>'strength',price=(x->>'price')::numeric,ceiling=nullif(x->>'ceiling','')::numeric,
   reorder=coalesce((x->>'reorder')::int,20), minimum=coalesce((x->>'minimum')::int,10),
   maximum=nullif(x->>'maximum','')::int, replenish=coalesce((x->>'replenish')::int,50),
   unit=coalesce(x->>'unit',unit),strip=coalesce((x->>'strip')::int,1),box=coalesce((x->>'box')::int,1),
   sealed=coalesce((x->>'sealed')::boolean,false),rack=x->>'rack',shelf=x->>'shelf',
   active=coalesce((x->>'active')::boolean,true),supplier=nullif(x->>'supplier','')::uuid,
   details=meta,rx=case when r='Pharmacist' and (linked is null or replace(med.schedule,' ','') in ('I','IIA'))
      then coalesce((x->>'rx')::boolean,rx) else rx end
 where branch=b and id=k;
 return k;
end$$;

-- Preserve NMRA validation on both manual and linked receipts. Transfers call this with the source item.
alter function clinic.receive(uuid,jsonb,uuid) rename to receive_checked;
create function clinic.receive(b uuid,x jsonb,u uuid) returns uuid language plpgsql as $$
declare i clinic.item; src clinic.item; h uuid; k uuid; transfer_id text:=nullif(current_setting('clinic.transfer',true),'');
begin
 x:=x||jsonb_build_object('barcode',trim(x->>'barcode'));
 perform clinic.require(x->>'nmra_id' is null or exists(select from clinic.nmra_medicine where id=x->>'nmra_id' and cardinality(flags)=0),'Registration needs review');
 perform clinic.require(length(x->>'barcode')>0 and length(trim(x->>'name'))>0,'Check batch details');
 select * into i from clinic.item where branch=b and barcode=x->>'barcode';
 if transfer_id is not null then
   select * into strict src from clinic.item where branch=transfer_id::uuid and id=(x->>'id')::uuid;
 end if;
 if i.id is null then
   perform clinic.require(src.id is not null or nullif(x->>'ceiling','') is null or (x->>'ceiling_checked')::boolean,'Verify the price ceiling');
   insert into clinic.item(branch,barcode,name,generic,strength,form,price,ceiling,rx,reorder,nmra_id,
     item_no,category,unit,strip,box,sealed)
   values(b,x->>'barcode',x->>'name',x->>'generic',x->>'strength',x->>'form',(x->>'price')::numeric,
     nullif(x->>'ceiling','')::numeric,(x->>'rx')::boolean,coalesce((x->>'reorder')::int,20),x->>'nmra_id',
     src.item_no,coalesce(src.category,x->>'category','GEN'),coalesce(src.unit,'Piece'),coalesce(src.strip,1),
     coalesce(src.box,1),coalesce(src.sealed,false)) returning * into i;
 end if;
 perform clinic.require(i.active and not i.service and i.strength is not distinct from (x->>'strength')
   and i.generic is not distinct from (x->>'generic') and i.form is not distinct from (x->>'form')
   and (src.id is null or (i.item_no=src.item_no and i.unit=src.unit)),'Catalogue conflict');
 perform clinic.require(not i.sealed or ((x->>'packs')::int*(x->>'units')::int)%(i.strip*i.box)=0,'Sealed pack');
 h:=clinic.receive_checked(b,x,u);
 update clinic.batch set made=nullif(x->>'made','')::date,received_at=now() where branch=b and id=h;
 perform clinic.require(not exists(select from clinic.batch where branch=b and id=h and made>expiry),'Check batch details');
 return h;
end$$;

create function clinic.grn(b uuid,x jsonb,u uuid) returns jsonb language plpgsql as $$
declare
 line jsonb; i clinic.item; n int; bonus int; cost numeric; total numeric:=0; h uuid;
 supplier_id uuid:=(x->>'supplier')::uuid; p uuid:=nullif(x->>'purchase','')::uuid;
 lines jsonb:='[]'; paid numeric:=(x->>'paid')::numeric;
begin
 perform clinic.require(exists(select from clinic.supplier where branch=b and id=supplier_id)
  and length(trim(x->>'invoice'))>0 and (x->>'invoice_date')::date<=(x->>'received_date')::date
  and (x->>'received_date')::date<=clinic.day() and jsonb_array_length(x->'lines') between 1 and 100
  and x->>'method' in ('Cash','Bank','Card','Credit','LankaQR'),'Check invoice');
 if p is not null then
   perform clinic.require(exists(select from clinic.po where branch=b and id=p and supplier=supplier_id
     and approved_by is not null and not received),'Purchase order needs approval');
 end if;
 for line in select value from jsonb_array_elements(x->'lines') loop
   select * into strict i from clinic.item where branch=b and id=(line->>'item')::uuid and active and not service;
   n:=(line->>'boxes')::int*i.box*i.strip+(line->>'strips')::int*i.strip+(line->>'pieces')::int;
   bonus:=(line->>'bonus')::int;
   cost:=round((line->>'amount')::numeric-(line->>'discount')::numeric,2);
   perform clinic.require((line->>'boxes')::int>=0 and (line->>'strips')::int>=0 and (line->>'pieces')::int>=0
     and coalesce(nullif(line->>'made','')::date,(x->>'received_date')::date)<=(x->>'received_date')::date
     and bonus>=0 and n>0 and cost>=0 and (line->>'discount')::numeric>=0 and (line->>'checked')::boolean
     and (line->>'expiry')::date>=clinic.day() and (line->>'unit')=i.unit and (line->>'strip')::int=i.strip
     and (line->>'box')::int=i.box and (line->>'price')::numeric=i.price,'Check batch details');
   h:=clinic.receive(b,to_jsonb(i)||jsonb_build_object('packs',1,'units',n+bonus,'lot',trim(line->>'lot'),
     'expiry',line->>'expiry','made',line->>'made','purchase',p,'cost',round(cost/(n+bonus),2)),u);
   lines:=lines||jsonb_build_object('batch',h,'qty',n+bonus,'total',cost,'number',i.item_no,'input',line);
   total:=total+cost;
 end loop;
 perform clinic.require(paid between 0 and total,'Check payment and totals');
 return x||jsonb_build_object('received',lines,'total',total,'outstanding',total-paid);
end$$;


create function clinic.inventory(op text,b uuid,x jsonb,r text,u uuid) returns jsonb language plpgsql as $$
<<inventory>>
declare
 k uuid:=(x->>'id')::uuid; d clinic.inventory_document; a clinic.batch; n int;
 line jsonb; kind text; reason text; post boolean:=false; ref text; status text; payload jsonb;
begin
 perform clinic.require(r in ('Admin','Pharmacist'));
 if op='product' then return jsonb_build_object('id',clinic.save_product(b,x,r));end if;
 if op='approve_order' and r='Admin' then
   update clinic.po set approved_by=u where branch=b and id=k and not received and approved_by is null;
   perform clinic.require(found);
   return '{}'::jsonb;
 end if;
 if op='document' then
   kind:=x->>'kind'; status:=x->>'state'; payload:=x->'payload';
   if kind='GRN' and k is not null and payload->'attachment' is null then
     select inventory.payload || jsonb_build_object('attachment',v.payload->'attachment','attached',true)
       into line from clinic.inventory_document v where v.branch=b and v.id=k and v.payload ? 'attachment';
     if found then payload:=line;end if;
   end if;
   perform clinic.require(kind in ('GRN','Count','Adjustment','Issue','Return','Quarantine','Disposal')
     and r='Pharmacist' and status in ('Draft','Pending','Completed') and jsonb_typeof(payload)='object');
   if kind<>'GRN' then
     select * into strict a from clinic.batch where branch=b and id=(payload->>'batch')::uuid;
     perform clinic.require(length(trim(payload->>'reason'))>=3 and (payload->>'expected')::int=a.qty,'Refresh stock and check the reason');
     if kind in ('Adjustment','Count') then status:='Pending'; end if;
   end if;
   if k is null then
     ref:=clinic.next_code(case kind when 'GRN' then 'GRN' when 'Issue' then 'STI' when 'Return' then 'RTN' else 'ADJ' end,true);
     insert into clinic.inventory_document(branch,code,kind,state,payload,actor) values(b,ref,kind,status,payload,u) returning * into d;
   else
     update clinic.inventory_document set payload=inventory.payload,state=status
     where branch=b and id=k and state='Draft' and actor=u and inventory_document.kind=inventory.kind returning * into d;
     perform clinic.require(found,'Document already processed');
   end if;
   post:=status='Completed';
 elsif op in ('approve_document','reject_document') then
   select * into strict d from clinic.inventory_document where branch=b and id=k and state='Pending' for update;
   perform clinic.require(case when d.kind='GRN' then r='Pharmacist'
     else d.actor<>u and (r='Admin' or (r='Pharmacist' and (select inventory_access @> '{"approvePharmacy":true}' from clinic.branch where id=b))) end);
   if op='reject_document' then
     update clinic.inventory_document set state='Rejected',approved_by=u where branch=b and id=k;
   else post:=true;end if;
 elsif op='reverse_grn' and r='Pharmacist' then
   select * into strict d from clinic.inventory_document where branch=b and id=k and inventory_document.kind='GRN' and state='Completed' for update;
   perform clinic.require(length(trim(x->>'reason'))>=3);
   perform set_config('clinic.document',d.code,true);
   for line in select value from jsonb_array_elements(d.payload->'received') loop
     select * into strict a from clinic.batch where branch=b and id=(line->>'batch')::uuid for update;
     perform clinic.require(a.qty=(line->>'qty')::int and a.state='Available' and
       (select count(*)=1 from clinic.move where branch=b and batch=a.id),'Batch already used');
     update clinic.batch set qty=0,state='Quarantine' where branch=b and id=a.id;
     insert into clinic.move(branch,batch,qty,actor,reason) values(b,a.id,-a.qty,u,'GRN reversal '||(x->>'reason'));
   end loop;
   update clinic.po set received=false where branch=b and id=nullif(d.payload->>'purchase','')::uuid;
   update clinic.inventory_document set state='Reversed',reversed_by=u,reversal=x->>'reason' where branch=b and id=k;
 else raise exception 'Access denied';end if;
 if post then
   perform set_config('clinic.document',d.code,true);
   if d.kind='GRN' then
     d.payload:=clinic.grn(b,d.payload,u);
   else
     select * into strict a from clinic.batch where branch=b and id=(d.payload->>'batch')::uuid for update;
     perform clinic.require(a.qty=(d.payload->>'expected')::int,'Stock changed. Count again.');
     reason:=d.payload->>'reason';
     n:=(d.payload->>'qty')::int;
     if d.kind='Quarantine' then
       perform clinic.require(a.state='Available');
       update clinic.batch set state='Quarantine' where branch=b and id=a.id;
       n:=0;
     elsif d.kind in ('Issue','Disposal','Return') then
       perform clinic.require(n>0 and (d.kind<>'Issue' or (a.state='Available' and a.expiry>=clinic.day())));
       n:=-n;
     else
       perform clinic.require(a.state='Available');
       if d.kind='Count' then n:=n-a.qty;end if;
     end if;
     perform clinic.require(n+a.qty>=0 and exists(select from clinic.item where branch=b and id=a.item
       and (not sealed or (n+a.qty)%(strip*box)=0)),'Check quantity or sealed pack');
     update clinic.batch set qty=qty+n where branch=b and id=a.id;
     insert into clinic.move(branch,batch,qty,actor,reason,approved_by)
       values(b,a.id,n,d.actor,d.kind||' '||reason,u);
   end if;
   update clinic.inventory_document set state='Completed',completed=now(),payload=d.payload,approved_by=u where branch=b and id=d.id;
 end if;
 return jsonb_build_object('id',d.id,'code',d.code);
end$$;

alter function clinic.trade(text,uuid,jsonb,text,uuid,text) rename to trade_base;
create function clinic.trade(op text,b uuid,x jsonb,r text,u uuid,m text) returns jsonb language plpgsql as $$
declare
 result jsonb; row_data jsonb; line jsonb; i clinic.item; a clinic.batch;
 request_id uuid:=(x->>'inventory_request')::uuid; reference text; k uuid:=(x->>'id')::uuid;
 can_sell boolean:=r='Cashier' or (select (r='Admin' and inventory_access @> '{"sellAdmin":true}')
   or (r='Pharmacist' and inventory_access @> '{"sellPharmacy":true}') from clinic.branch where id=b);
begin
 if op='stock' then
   result:=clinic.trade_base(op,b,x,r,u,m);
   if r='Cashier' then
     return result||jsonb_build_object('items',(select coalesce(jsonb_agg(v-'details'-'supplier'),'[]')
        from jsonb_array_elements(result->'items') as items(v)));
   end if;
   return result||jsonb_build_object('inventory_version',1,
     'approvals',case when can_sell then clinic.ready(b,'Cashier') else '[]'::jsonb end,
     'inventory_sales',case when r='Pharmacist' then (select coalesce(jsonb_agg(jsonb_build_object(
        'id',s.id,'at',s.at,'reduction',s.reduction,'lines',(select jsonb_agg(l-'approval'-'name')
          from jsonb_array_elements(s.lines) as lines(l)))),'[]')
        from clinic.sale s where s.branch=b and s.reversed is null) end,
     'movements',(select coalesce(jsonb_agg(v order by at desc),'[]') from clinic.move v where branch=b),
     'documents',(select coalesce(jsonb_agg(to_jsonb(d) #- '{payload,attachment}' order by at desc),'[]') from clinic.inventory_document d where branch=b),
     'changes',(select coalesce(jsonb_agg(p order by at desc),'[]') from clinic.price_change p where branch=b),
     'staff',(select coalesce(jsonb_object_agg(uid::text,label),'{}') from clinic.member where branch=b and role<>'Patient'));
 end if;
 if op='invoice_file' and r in ('Admin','Pharmacist') then
   return jsonb_build_object('attachment',(select payload->>'attachment' from clinic.inventory_document where branch=b and id=k));
 end if;
 if request_id is not null then
   select q.result into result from clinic.inventory_request q where branch=b and actor=u and request=request_id and operation=op;
   if found then return result;end if;
 end if;
 perform set_config('clinic.document','',true);
 perform set_config('clinic.transfer','',true);
 if op='product' and r='Super Admin' then
   result:=jsonb_build_object('id',clinic.save_product(b,x,r));
 elsif op='adjust' then
   raise exception 'Use Stock adjustments and request approval';
 elsif op in ('product','document','approve_document','reject_document','reverse_grn','approve_order') then
   perform clinic.require(m<>'Clinic');
   result:=clinic.inventory(op,b,x,r,u);
 elsif op='order' and r in ('Admin','Pharmacist') then
   perform clinic.require(length(trim(x->>'description'))>0 and jsonb_typeof(coalesce(x->'lines','[]'))='array');
   for line in select value from jsonb_array_elements(x->'lines') loop
     perform clinic.require((line->>'qty')::int>0 and exists(select from clinic.item
       where branch=b and id=(line->>'item')::uuid and active and not service),'Check product details');
   end loop;
   insert into clinic.po(branch,supplier,description,lines) values(b,(x->>'supplier')::uuid,x->>'description',coalesce(x->'lines','[]')) returning id into k;
   result:=jsonb_build_object('id',k);
 else
   if op='checkout' and can_sell and not exists(select from clinic.sale where branch=b and id=k and actor=u) then
     for line in select value from jsonb_array_elements(x->'lines') loop
       select * into strict i from clinic.item where branch=b and id=(line->>'item')::uuid;
       perform clinic.require(i.active and (not i.sealed or (line->>'qty')::int%(i.strip*i.box)=0),'Inactive item or sealed pack');
     end loop;
   elsif op in ('transfer','recall') and r='Pharmacist' then
     select * into strict a from clinic.batch where branch=b and id=k;
     select * into strict i from clinic.item where branch=b and id=a.item;
     perform clinic.require(op='recall' or (i.active and (not i.sealed or (x->>'qty')::int%(i.strip*i.box)=0)),'Inactive item or sealed pack');
     if op='transfer' then
       perform set_config('clinic.transfer',b::text,true);
       perform set_config('clinic.document',clinic.next_code('STR',true),true);
     end if;
   elsif op='receive' and r='Pharmacist' then
     perform set_config('clinic.document',clinic.next_code('GRN',true),true);
     for line in select value from jsonb_array_elements(x->'items') loop
       if nullif(line->>'purchase','') is not null then
         perform clinic.require(exists(select from clinic.po where branch=b and id=(line->>'purchase')::uuid and approved_by is not null and not received),'Purchase order needs approval');
       end if;
     end loop;
   end if;
   result:=clinic.trade_base(op,b,x,case when can_sell and op in ('shift','close','checkout','refund') then 'Cashier' else r end,u,m);
   if op='recall' then
     insert into clinic.move(branch,batch,qty,actor,reason) values(b,k,0,u,'Recall');
   end if;
 end if;
 if request_id is not null then
   insert into clinic.inventory_request values(b,u,request_id,op,result);
 end if;
 return result;
end$$;


create function clinic.platform_stock(x jsonb) returns jsonb language sql stable as $$
 with flow as (
 select v.branch,a.item,sum(-v.qty) filter(where v.sale is not null) sold,
 count(*) filter(where v.sale is null and v.qty<0) removals,
 count(*) filter(where v.reference like 'STR-%') transfers
 from clinic.move v join clinic.batch a on a.branch=v.branch and a.id=v.batch
 where clinic.day(v.at) between (x->>'from')::date and (x->>'to')::date group by v.branch,a.item
 ), costs as (
 select a.branch,a.item,sum(a.cost*a.qty) filter(where state='Available' and expiry>=clinic.day()) as value,
 sum(a.cost*a.qty) filter(where expiry<clinic.day()) expired,
 sum(a.cost*a.qty) filter(where state='Available' and expiry between clinic.day() and clinic.day()+coalesce(nullif(product.details->>'warning','')::int,d.warning)) expiring,
 sum(a.qty) filter(where state='Quarantine') held
 from clinic.batch a join clinic.branch d on d.id=a.branch join clinic.item product on product.branch=a.branch and product.id=a.item group by a.branch,a.item
 )
 select coalesce(jsonb_agg(jsonb_build_object('branch',d.name,'branch_id',d.id,'district',d.district,'organisation',o.name,
   'number',i.item_no,'_item',i.id,'category',i.category,'name',i.name,'supplier',s.name,'stock',clinic.available(i.branch,i.id),
   'reorder',i.reorder,'value',coalesce(c.value,0),'expired',coalesce(c.expired,0),'expiring',coalesce(c.expiring,0),
   'held',coalesce(c.held,0),'sold',coalesce(f.sold,0),'removals',coalesce(f.removals,0),'transfers',coalesce(f.transfers,0))
   order by d.name,i.item_no),'[]')
 from clinic.item i join clinic.branch d on d.id=i.branch join clinic.org o on o.id=d.org
 left join costs c on c.item=i.id and c.branch=i.branch left join flow f on f.item=i.id and f.branch=i.branch
 left join clinic.supplier s on s.branch=d.id and s.id=i.supplier
 where not i.service and i.active
$$;
revoke all on all functions in schema clinic from public,anon,authenticated;

create or replace function public.clinic_rpc(op text,b uuid default null,x jsonb default '{}') returns jsonb language plpgsql security definer set search_path=pg_catalog,clinic as $$
declare u uuid:=auth.uid();r text;o uuid;outcome jsonb; err text;req uuid:=gen_random_uuid();target uuid;active_now boolean; m text;
begin
 begin
 perform clinic.require(u is not null and jsonb_typeof(x)='object' and length(x::text)<150000);
 if exists(select from owner_account where uid=u) then r:='Super Admin'; end if;
 if b is not null then
  select active,org,mode into active_now,o,m from branch where id=b for update;
  perform clinic.require(found);
  if r is null then select role into r from member where branch=b and uid=u and active; perform clinic.require(active_now and r is not null); end if;
 end if;
 if r in ('Admin','Super Admin') or (op='session' and exists(select from member where uid=u and active and role='Admin')) then perform clinic.require(auth.jwt()->>'aal'='aal2','MFA required');end if;
 if op='session' then
  if x->>'build' ~ '^[a-z0-9-]{6,48}$' then
   update site s set seen=now(),version=x->>'build' where s.host=x->>'host' and s.enabled and exists(select from member a join branch d on d.id=a.branch where a.uid=u and a.branch=s.branch and a.active and d.active);
  end if;
  outcome:=jsonb_build_object('owner',r is not null and r='Super Admin','uid',u,'branches',(select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'org',d.org,'name',d.name,'slug',d.slug,'role',e.role,'label',e.label,'mode',d.mode,'header',d.header,'tax',d.tax,'discount',d.discount,'warning',d.warning,'inventory_access',d.inventory_access) order by d.name),'[]') from member e join branch d on e.branch=d.id where e.uid=u and e.active and d.active));
 elsif op='logout' then outcome:='{}';
 elsif op in ('audit','create','status','site','staff','appoint','settings') then
  outcome:=clinic.admin(op,b,x,r,u);
  if op='settings' and r='Admin' and x ? 'sellAdmin' then
    update clinic.branch set inventory_access=jsonb_build_object(
      'sellAdmin',x->'sellAdmin'='true'::jsonb,'sellPharmacy',x->'sellPharmacy'='true'::jsonb,
      'pricePharmacy',x->'pricePharmacy'='true'::jsonb,'approvePharmacy',x->'approvePharmacy'='true'::jsonb)
      where id=b;
  end if;
  if op='create' then b:=(outcome->>'id')::uuid; select org into o from branch where id=b; end if;
 elsif op='platform_stock' and r='Super Admin' then
   if b is not null and x ? 'id' then
     select to_jsonb(i)||jsonb_build_object('stock',clinic.available(i.branch,i.id)) into strict outcome
       from item i where i.branch=b and i.id=(x->>'id')::uuid and not i.service;
   elsif x->>'view'='Purchase orders' then
     select coalesce(jsonb_agg(jsonb_build_object('branch',d.name,'district',d.district,'organisation',o.name,
       'supplier',s.name,'category',i.category,'number',i.item_no,'name',i.name,'Units',l->>'qty',
       'Reference',p.code,'Status',case when p.received then 'Received' when p.approved_by is not null then 'Approved' else 'Pending' end,
       'Date',to_char(p.at at time zone 'Asia/Colombo','DD/MM/YYYY HH24:MI')) order by p.at desc),'[]') into outcome
     from po p join supplier s on s.branch=p.branch and s.id=p.supplier
     join branch d on d.id=p.branch join org o on o.id=d.org
     left join lateral jsonb_array_elements(p.lines) l on true
     left join item i on i.branch=p.branch and i.id=(l->>'item')::uuid
     where clinic.day(p.at) between (x->>'from')::date and (x->>'to')::date;
   elsif x->>'view'='movements' then
     select coalesce(jsonb_agg(jsonb_build_object('branch',d.name,'district',d.district,'organisation',o.name,
       'category',i.category,'supplier',s.name,'number',i.item_no,'name',i.name,'Batch',a.lot,
       'Reference',v.reference,'Change',v.qty,'Date',to_char(v.at at time zone 'Asia/Colombo','DD/MM/YYYY HH24:MI'))
       order by v.at desc),'[]') into outcome
     from move v join batch a on a.branch=v.branch and a.id=v.batch
      join item i on i.branch=v.branch and i.id=a.item join branch d on d.id=i.branch join org o on o.id=d.org
      left join supplier s on s.branch=i.branch and s.id=i.supplier
     where clinic.day(v.at) between (x->>'from')::date and (x->>'to')::date
      and (v.reference like 'STR-%' or v.reference like 'ADJ-%');
   else outcome:=clinic.platform_stock(x);end if;
 elsif op='product' and r='Super Admin' and active_now and m<>'Clinic' then
   outcome:=clinic.trade(op,b,x,r,u,m);
 elsif op='export' and r in ('Pharmacist','Super Admin') then outcome:='{}';
 elsif op='print' and r='Super Admin' then outcome:='{}';
 elsif op='overview' and r in ('Admin','Super Admin') then outcome:=clinic.overview(b,x,r);
 elsif op='export' and b is not null and r='Admin' then outcome:='{}';
 elsif op='print' and b is not null and r in ('Doctor','Patient','Pharmacist','Cashier','Admin') then outcome:='{}';
 elsif b is not null and r is not null and r<>'Super Admin' then
  if op in ('care','register','link','schedule','book','visit','sign','release','approve','handover','profile','search') then
   perform clinic.require(m<>'Pharmacy' or op in ('care','approve','handover','profile'));
   outcome:=clinic.care(op,b,x,r,u);
  else outcome:=clinic.trade(op,b,x,r,u,m);end if;
 else raise exception 'Access denied';end if;
 if x->>'id' is not null then target:=(x->>'id')::uuid;elsif jsonb_typeof(outcome)='object' then target:=(outcome->>'id')::uuid;end if;
 exception when raise_exception then err:=sqlerrm;
 when unique_violation then err:='Duplicate or already booked';
 when others then err:='Invalid request';
 end;
 insert into event(actor,role,org,branch,action,entity,request,result,reason,fields)
 values(u,r,o,b,case when op in ('session','logout','audit','create','status','site','staff','appoint','settings','overview','print','export','care','register','link','schedule','book','visit','sign','release','approve','handover','profile','search','stock','receive','shift','close','checkout','refund','reverse','adjust','transfer','order','supplier','service','report','recall','platform_stock','product','document','invoice_file','approve_document','reject_document','reverse_grn','approve_order') then op else 'unknown' end,target,req,case when err is null then 'ok' else 'failed' end,coalesce(err,case when op='status' then x->>'reason' end),
 array(select key from jsonb_object_keys(case when jsonb_typeof(x)='object' then x else '{}' end) key where key in ('active','hours','role','name','price','qty','notes','patient','doctor','phone','branch','status','tax','discount','items','lines','mode','header','warning','address','summary','dose')));
 return jsonb_build_object('data',case when err is null then outcome end,'error',err,'request',req);
end$$;
revoke all on function public.clinic_rpc(text,uuid,jsonb) from public,anon;
grant execute on function public.clinic_rpc(text,uuid,jsonb) to authenticated;
