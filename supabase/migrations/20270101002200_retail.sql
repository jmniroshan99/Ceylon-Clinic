-- Incremental after 18. Retain immutable local numbers and the existing gateway.
do $upgrade$
declare fn regprocedure; body text; old_body text;
begin
 perform pg_advisory_xact_lock(20270101002200);
 if to_regprocedure('clinic.monitor_summary(uuid[],date,date)') is null then raise exception 'Install 18-audit-performance.sql first'; end if;
 if to_regclass('clinic.retail_ref') is not null then return; end if;

create table clinic.retail_ref(
 code text primary key check(code~'^[A-Z0-9_.-]{3,64}$'),
 family text not null, category text not null check(category in ('DEV','EQP','SUR','CON','VIT','SUP','PER','BAB','COS','GEN','SRV')),
 label text not null check(length(label) between 2 and 220),
 unit text not null, source text not null, page int, attrs jsonb not null, keywords text not null,
 review text not null default 'Pending' check(review in ('Pending','Released','Held','Archived')),
 classification text, evidence text, reviewed_by uuid, reviewed_at timestamptz, review_until date,
 release text not null, fingerprint text not null);
create index retail_category on clinic.retail_ref(category,code);
create index retail_queue on clinic.retail_ref(review,code);
create index retail_label on clinic.retail_ref(label,code);
create index retail_terms on clinic.retail_ref using gin(to_tsvector('simple',keywords));
create table clinic.retail_import(
 version text, part int, checksum text not null, rows int not null, at timestamptz default now(),primary key(version,part));
create table clinic.retail_conflict(
 version text, code text, proposed jsonb, primary key(version,code));
create table clinic.retail_variant(
 id uuid primary key default gen_random_uuid(), code text not null references clinic.retail_ref,
 variant text not null, unit text not null, gtin text unique, tracking text not null, undated boolean not null,
 details jsonb not null, created_at timestamptz default now(), primary_actor uuid not null);
create unique index retail_shared_identity on clinic.retail_variant(code,lower(variant));
alter table clinic.retail_variant enable row level security;
revoke all on clinic.retail_variant from public,authenticated,anon;
create table clinic.retail_service(
 branch uuid references clinic.branch, code text references clinic.retail_ref, authorised_by uuid not null,
 evidence text not null, practitioner uuid not null, fee numeric(12,2) not null check(fee>=0),
 active boolean not null, primary key(branch,code), foreign key(branch,practitioner) references clinic.member);
create table clinic.retail_decision(
 code text references clinic.retail_ref, actor uuid not null, at timestamptz default clock_timestamp(),
 decision text not null, classification text,evidence text not null);
alter table clinic.retail_ref enable row level security;
alter table clinic.retail_service enable row level security;
alter table clinic.retail_import enable row level security;
alter table clinic.retail_conflict enable row level security;
alter table clinic.retail_decision enable row level security;
revoke all on clinic.retail_ref,clinic.retail_service,clinic.retail_import,clinic.retail_conflict,clinic.retail_decision from public,anon,authenticated;

alter table clinic.item add column retail_key text references clinic.retail_ref,
 add column variant_id uuid references clinic.retail_variant,add column variant text,add column tracking text not null default 'Lot' check(tracking in ('Lot','Quantity','Serial','Lot + serial')),
 add column undated boolean not null default false,add column internal_use boolean not null default false,
 add column aliases text,add column compatibility text,add column local_tax numeric(5,2) check(local_tax between 0 and 100),add column warranty_months int check(warranty_months between 0 and 600),
 add constraint valid_undated check(not undated or (retail_key is not null and not rx and not service and category in ('DEV','EQP','GEN','PER','BAB','CON','SUR')));
create unique index retail_local_variant on clinic.item(branch,retail_key,lower(variant)) where retail_key is not null;
create index retail_adopted on clinic.item(retail_key,branch) where retail_key is not null;
alter table clinic.batch alter column expiry drop not null,add column serial text,add column vendor_lot text;
create unique index unit_serial on clinic.batch(branch,item,upper(serial)) where serial is not null and state<>'Quarantine';
create index retail_fifo on clinic.batch(branch,item,expiry,received_at,id) where state='Available' and qty>0;
create function clinic.retail_barcode(code text) returns boolean language sql immutable as $$
 select code ~ '^(\d{8}|\d{12,14})$' and (select sum(substr(reverse(code),n,1)::int * case when n%2=1 then 1 else 3 end)%10=0
 from generate_series(1,length(code)) n where code ~ '^[0-9]+$')
$$;

-- A held source blocks previously adopted items too. Never alter original prescription controls.
alter function clinic.blocked(uuid,uuid) rename to blocked_before_retail;
create function clinic.blocked(b uuid,k uuid) returns boolean language sql stable as $$
 select clinic.blocked_before_retail(b,k) or exists(
 select from clinic.item i join clinic.retail_ref c on c.code=i.retail_key
 where i.branch=b and i.id=k and (i.internal_use or c.review<>'Released' or c.review_until<clinic.day()
   or c.classification in ('Medicine','Internal') or c.category<>i.category
   or (i.service and not exists(select from clinic.retail_service a join clinic.member p on p.uid=a.practitioner and p.branch=a.branch
       where a.branch=b and a.code=c.code and a.active and p.active and p.role='Pharmacist' and a.fee=i.price))))
$$;
create function clinic.retail_batch_guard() returns trigger language plpgsql as $$
declare i clinic.item; prev clinic.batch;
begin
 select * into strict i from clinic.item where branch=new.branch and id=new.item;
 perform clinic.require((new.expiry is null)=i.undated and not i.service,'Check expiry policy');
 if i.retail_key is null then return new; end if;
 if tg_op='INSERT' then
   if new.state='Quarantine' then
     select * into prev from clinic.batch where branch=new.branch and item=new.item and lot=new.lot and serial is not null limit 1;
     new.serial:=prev.serial;new.vendor_lot:=prev.vendor_lot;
   else
     perform clinic.require(new.expiry is null or (isfinite(new.expiry) and new.expiry>=clinic.day()),'Check batch details');
     perform clinic.require(current_setting('clinic.retail_receipt',true)=i.id::text,'Use the retail receipt form');
   end if;
 end if;
 if i.tracking in ('Serial','Lot + serial') then
   perform clinic.require(length(trim(new.serial)) between 1 and 80 and new.qty<=1,'Check serial number');
   if tg_op='UPDATE' then perform clinic.require(new.qty<=old.qty,'Receive each serial separately'); end if;
 end if;
 return new;
end$$;
create trigger retail_batch before insert or update on clinic.batch for each row execute function clinic.retail_batch_guard();

-- Reuse audited, versioned helpers. Only change the exact predicates in this installation.
for fn in select oid::regprocedure from pg_proc where pronamespace='clinic'::regnamespace
 and proname in ('allocate','available','billing','monitor_summary','platform_stock','overview','inventory','trade_base','till_products') loop
 body:=pg_get_functiondef(fn);old_body:=body;
 body:=regexp_replace(body,'((a\.|lot\.)?expiry)>=clinic.day\(\)','(\1 is null or \1>=clinic.day())','g');
 body:=replace(body,'order by expiry,id for update','order by expiry nulls last,received_at,id for update');
 body:=replace(body,'i.details->>''manufacturer'')),','i.details->>''manufacturer'',i.variant,i.aliases)),');
 body:=replace(body,'jsonb_agg(number),''[]'') from clinic.catalogue_hold)','jsonb_agg(number),''[]'') from (select number from clinic.catalogue_hold union select item_no from clinic.item where branch=b and retail_key is not null and clinic.blocked(b,id)) holds)');
 if body<>old_body then execute body; end if;
end loop;
-- Add the new operation inside the existing authenticated, branch-locked and audited RPC.
body:=pg_get_functiondef('public.clinic_rpc(text,uuid,jsonb)'::regprocedure);
body:=replace(body,'case when op=''catalogue'' and x->>''number''','case when op=''retail'' and exists(select from clinic.retail_ref where code=x->>''code'') then array_remove(array[x->>''code'',case when x->>''decision'' in (''Held'',''Released'',''Archived'') then x->>''decision'' end,outcome->>''reference'',outcome->>''number''],null) when op=''catalogue'' and x->>''number''');
body:=replace(body,'if op=''session'' then','if op=''retail'' then outcome:=clinic.retail(b,x,r,u); elsif op=''session'' then');
body:=replace(body,'case when op in (''billing_policy''','case when op=''retail'' then case when x->>''action'' in (''list'',''review'',''revise'',''receive'',''service'',''request'',''report'',''perform'',''transfer'') then ''Retail ''||(x->>''action'') else ''Retail'' end when op in (''billing_policy''');
perform clinic.require(strpos(body,'clinic.retail(b,x,r,u)')>0 and strpos(body,'Retail ')>0,'Unexpected gateway version');
execute body;
body:=pg_get_functiondef('clinic.access_action(text,jsonb)'::regprocedure);
execute replace(body,'select case','select case when op=''retail'' then case when x->>''action'' in (''list'',''report'') then ''View'' when x->>''action'' in (''review'',''service'',''revise'',''transfer'') then ''Edit'' else ''Create'' end');
-- Keep linked identity and protected catalogue entries out of the ordinary product editor.
create function clinic.retail_identity() returns trigger language plpgsql as $$
begin
 if tg_op='UPDATE' and old.retail_key is not null then
   perform clinic.require((old.retail_key,old.nmra_id,old.category,old.name,old.barcode,old.rx,old.service,old.unit,old.box,old.strip,old.sealed,old.details,old.variant)
    is not distinct from (new.retail_key,new.nmra_id,new.category,new.name,new.barcode,new.rx,new.service,new.unit,new.box,new.strip,new.sealed,new.details,new.variant)
    or current_setting('clinic.retail_edit',true)=old.id::text,'Use the retail receipt form');
 elsif new.retail_key is null and new.nmra_id is null and not new.rx and
     (tg_op='INSERT' or old.name is distinct from new.name or old.details is distinct from new.details or old.rx) then
   perform clinic.require(not exists(select from clinic.retail_ref c where
     lower(trim(c.label))=lower(trim(new.name)) or c.code=upper(new.barcode) or
     c.attrs->>'registration'=nullif(new.details->>'registration','') or
     c.attrs->>'gtin'=new.barcode) and not exists(select from clinic.item i where i.branch=new.branch and i.retail_key is not null
       and lower(i.name)=lower(new.name)),'Use the shared catalogue');
 end if;
 return new;
end$$;
create trigger retail_identity before insert or update on clinic.item for each row execute function clinic.retail_identity();

create function clinic.retail_report(b uuid,x jsonb) returns jsonb language sql stable as $$
 with bounds as (select clinic.midnight((x->>'from')::date) lo,clinic.midnight((x->>'to')::date+1) hi),
 items as materialized(
  select i.branch,i.id,i.category,i.name,i.item_no,i.reorder,i.service,d.name centre,s.name supplier
  from clinic.item i join clinic.branch d on d.id=i.branch left join clinic.supplier s on s.branch=i.branch and s.id=i.supplier
  where (b is null or i.branch=b) and (nullif(x->>'site','') is null or i.branch=(x->>'site')::uuid)
   and (nullif(x->>'category','') is null or i.category=x->>'category')
   and (nullif(x->>'query','') is null or strpos(lower(i.name||' '||i.item_no),lower(x->>'query'))>0)
 ), stock as (
  select a.branch,a.item,sum(qty) filter(where state='Available' and (expiry is null or expiry>=clinic.day())) units,
   sum(qty*cost) filter(where state='Available' and (expiry is null or expiry>=clinic.day())) value,
   sum(qty) filter(where expiry<clinic.day()) expired,sum(qty) filter(where expiry between clinic.day() and clinic.day()+30) due
  from clinic.batch a join items i on a.branch=i.branch and a.item=i.id group by 1,2
 ), moves as (
  select a.branch,a.item,sum(v.qty*a.cost) filter(where reason='Received') purchases,
   sum(v.qty) filter(where reason='Received') received,sum(v.qty) movement,
   sum(-v.qty*a.cost) filter(where v.sale is not null and v.qty<0) cost,
   sum(-v.qty) filter(where v.sale is not null and v.qty<0) sold
  from clinic.move v join clinic.batch a on a.branch=v.branch and a.id=v.batch join items i on i.branch=a.branch and i.id=a.item,bounds
  where v.at>=lo and v.at<hi group by 1,2
 ), bills as (
  select s.branch,s.id,s.at,s.reversed,s.total,s.tax,
   (l->>'item')::uuid item,(l->>'qty')::int n,
   (l->>'qty')::numeric*(l->>'price')::numeric-coalesce((l->>'discountAmount')::numeric,0) revenue
  from clinic.sale s cross join lateral jsonb_array_elements(s.lines) l,bounds
  where (b is null or s.branch=b) and ((s.at>=lo and s.at<hi) or (s.reversed>=lo and s.reversed<hi)
    or exists(select from clinic.journal j where j.branch=s.branch and j.sale=s.id and j.kind='Partial refund' and j.accepted and j.decided>=lo and j.decided<hi))
 ), allocated as (
  select *,sum(revenue) over(partition by branch,id) subtotal from bills
 ), revenue as (
  select v.branch,v.item,sum(n) filter(where v.at>=lo and v.at<hi) n,
    sum(revenue) filter(where v.at>=lo and v.at<hi) sales,
    round(sum(case when v.reversed>=lo and v.reversed<hi then revenue else 0 end
     +coalesce((select sum(j.amount) from clinic.journal j where j.branch=v.branch and j.sale=v.id and j.kind='Partial refund' and j.accepted and j.decided>=lo and j.decided<hi)*revenue/nullif(subtotal,0),0)),2) refunds
  from allocated v,bounds group by 1,2
 ), result as (
  select i.branch,i.centre,i.reorder,i.service,i.category,i.name,i.item_no,i.supplier,s.units,s.value,s.expired,s.due,m.received,m.purchases,m.movement,r.n,r.sales,r.refunds,
   case when r.n=m.sold and coalesce(r.refunds,0)=0 and not i.service then r.sales-m.cost end profit
  from items i left join stock s on s.branch=i.branch and s.item=i.id left join moves m on m.branch=i.branch and m.item=i.id
  left join revenue r on r.branch=i.branch and r.item=i.id
 )
 select jsonb_build_object('rows',coalesce((select jsonb_agg(q) from (select * from result order by centre,category,item_no,name,branch limit 100 offset greatest(0,(x->>'start')::int)) q),'[]'),
 'totals',(select coalesce(jsonb_agg(q),'[]') from (select branch,centre,category,count(*) filter(where not service and coalesce(units,0)<=reorder) low,sum(sales) sales,sum(refunds) refunds,sum(value) value,sum(purchases) purchases,sum(due) due,sum(expired) expired,
  case when count(*) filter(where profit is null and (sales is not null or refunds>0))=0 then sum(profit) end profit
  from result group by branch,centre,category order by centre,category,branch) q),'count',(select count(*) from result))
$$;
create function clinic.retail(b uuid,x jsonb,r text,u uuid) returns jsonb language plpgsql as $$
declare
 act text:=x->>'action'; c clinic.retail_ref; i clinic.item; chosen clinic.item; bat clinic.batch;
 curr_item uuid;shared clinic.retail_variant;
 q text:=left(lower(trim(coalesce(x->>'query',''))),120); start_at int:=greatest(0,(x->>'start')::int);
 exact_match boolean:=false;key text:=x->>'code'; ver uuid:=(x->>'request')::uuid; outp jsonb; proof text:=trim(x->>'evidence');
 price numeric; unit_cost numeric; qty int; cnt int; factor int; lot text:=nullif(trim(x->>'lot'),'');
 sn text:=nullif(upper(trim(x->>'serial')),''); expiry date:=nullif(x->>'expiry','')::date; ref text;
 barcode text:=nullif(trim(x->>'barcode'),''); extra jsonb; kind text:=x->>'classification';
 who uuid:=(x->>'practitioner')::uuid; destination uuid; variant_name text:=trim(coalesce(x->>'variant',''));
begin
 perform clinic.require(r='Super Admin' or (b is not null and r in ('Admin','Pharmacist','Cashier') and exists(select from clinic.branch where id=b and mode<>'Clinic' and active)));
 if act='report' then
   perform clinic.require(r in ('Super Admin','Admin') and (x->>'to')::date-(x->>'from')::date between 0 and 365);
   return clinic.retail_report(b,x);
 end if;
 if act='list' then
   exact_match:=q<>'' and exists(select from clinic.retail_ref where code=upper(q));
   with page as (
    select a.* from clinic.retail_ref a
    where (not coalesce((x->>'physical')::boolean,false) or a.category<>'SRV') and (nullif(x->>'category','') is null or a.category=x->>'category')
     and (nullif(x->>'review','') is null or a.review=x->>'review' or (x->>'review'='Conflict' and (a.attrs->>'conflict'='true' or exists(select from clinic.retail_conflict f where f.code=a.code))))
     and (nullif(x->>'source','') is null or a.source=x->>'source')
     and (r<>'Cashier' or (a.category<>'SRV' and a.review='Released' and a.classification not in ('Medicine','Internal')
       and (a.review_until is null or a.review_until>=clinic.day())))
     and (not exact_match or a.code=upper(q)) and (exact_match or q='' or a.attrs->>'gtin'=q or strpos(a.keywords,q)>0 or
       to_tsvector('simple',a.keywords) @@ plainto_tsquery('simple',q) or
       exists(select from clinic.retail_variant v where v.code=a.code and (v.gtin=q or strpos(lower(concat_ws(' ',v.variant,v.details->>'model',v.details->>'size')),q)>0)))
    order by (a.code=upper(q)) desc,a.label,a.code limit 21 offset start_at
   ) select jsonb_build_object('rows',coalesce(jsonb_agg((to_jsonb(p)-'keywords'-'reviewed_by'-'fingerprint'-'evidence')||
     jsonb_build_object('requested',exists(select from clinic.till_request z where z.branch=b and z.number=p.code and z.completed is null and (r<>'Cashier' or z.actor=u)),
       'variants',case when r in ('Admin','Pharmacist') and exact_match then (select coalesce(jsonb_agg(v),'[]') from (
        select variant,unit,gtin,tracking,undated,details from clinic.retail_variant where code=p.code order by variant limit 32) v) end,
       'enabled',exists(select from clinic.retail_service z where z.branch=b and z.code=p.code and z.active),
       'adopted',exists(select from clinic.item z where z.branch=b and z.retail_key=p.code),
       'conflict',exists(select from clinic.retail_conflict z where z.code=p.code)) order by (p.code=upper(q)) desc,p.label,p.code),'[]'),
     'team',case when r='Admin' then (select coalesce(jsonb_agg(jsonb_build_object('uid',uid,'name',label)),'[]') from clinic.member where branch=b and active and role='Pharmacist') end,
     'requests',case when r in ('Admin','Pharmacist') then (select coalesce(jsonb_agg(distinct a.code),'[]') from clinic.till_request z join clinic.retail_ref a on a.code=z.number where z.branch=b and z.completed is null) end)
     into outp from page p;
   return outp;
 end if;
 if act='review' then
   perform clinic.require(r='Super Admin' and b is null and length(proof) between 4 and 200);
   select * into strict c from clinic.retail_ref where code=key for update;
   perform clinic.require(expiry is null or isfinite(expiry));
   perform clinic.require(x->>'decision' in ('Held','Released','Archived'));
   if x->>'decision'='Released' then
     perform clinic.require(not coalesce((c.attrs->>'conflict')::boolean,false) and not exists(select from clinic.retail_conflict where code=key),'Catalogue conflict');
     perform clinic.require(case c.source when 'MD' then kind='Device' when 'COS' then kind='Cosmetic'
       when 'BPA' then kind='Borderline' when 'BPB' then kind='Borderline' else
       case when c.category='SRV' then kind='Service' when c.family='Convenience' then kind='Food'
        when c.category in ('VIT','SUP') then kind in ('Borderline','Food') when c.category='DEV' then kind='Device'
        when c.category='COS' then kind='Cosmetic' else kind in ('General','Device','Cosmetic','Internal') end end,'Check classification');
     perform clinic.require((kind in ('General','Internal') or expiry is not null) and (expiry is null or expiry>=clinic.day()) and
       (c.attrs->>'validTo' is null or expiry<=(c.attrs->>'validTo')::date),'Check review date');
   end if;
   update clinic.retail_ref set review=x->>'decision',classification=case when x->>'decision'='Released' then kind else classification end,
    evidence=proof,review_until=expiry,reviewed_by=u,reviewed_at=now() where code=key;
   insert into clinic.retail_decision values(key,u,default,x->>'decision',kind,proof);
   return jsonb_build_object('code',key);
 end if;
 perform clinic.require(b is not null and r<>'Super Admin');
 select * into strict c from clinic.retail_ref where code=key for share;
 perform clinic.require(c.review='Released' and (c.review_until is null or c.review_until>=clinic.day()) and c.classification<>'Medicine','Review required');
 if act='request' then
   perform clinic.require(r='Cashier' and c.category<>'SRV' and c.classification<>'Internal');
   insert into clinic.till_request(branch,actor,number,kind) values(b,u,key,'stock') on conflict do nothing;
   return jsonb_build_object('code',key);
 end if;
 perform clinic.require(r in ('Admin','Pharmacist') and ver is not null);
 select result into outp from clinic.inventory_request where branch=b and actor=u and request=ver and operation='retail';
 if found then perform clinic.require(outp->'input'=x,'Receipt already submitted');return outp-'input';end if;
 perform clinic.require(x->'checked'='true'::jsonb);
 price:=(x->>'price')::numeric;
 if act='service' then
   perform clinic.require(c.category='SRV' and r='Admin' and length(proof) between 4 and 200 and price between 0 and 99999999 and price=round(price,2));
   perform clinic.require(exists(select from clinic.member where branch=b and uid=who and role='Pharmacist' and active),'Select a pharmacist');
   insert into clinic.retail_service values(b,key,u,proof,who,price,(x->>'active')::boolean)
    on conflict(branch,code) do update set practitioner=excluded.practitioner,active=excluded.active,fee=excluded.fee,evidence=excluded.evidence,authorised_by=u;
   update clinic.item set active=(x->>'price')::numeric>0 and (x->>'active')::boolean,price=case when (x->>'price')::numeric>0 then (x->>'price')::numeric else clinic.item.price end
    where branch=b and retail_key=key returning * into i;
   if not found and price>0 then
     insert into clinic.item(branch,retail_key,variant,barcode,name,price,service,category,unit,active)
      values(b,key,'',null,c.label,price,true,'SRV','Service',(x->>'active')::boolean) returning * into i;
   end if;
   outp:=jsonb_build_object('id',i.id,'code',key);
 elsif act='perform' then
   perform clinic.require(r='Pharmacist' and exists(select from clinic.retail_service where branch=b and code=key and practitioner=u and active));
   outp:=jsonb_build_object('code',key,'fee',(select fee from clinic.retail_service where branch=b and code=key));
 elsif act='revise' then
   perform clinic.require(r='Admin' and c.category<>'SRV' and price=round(price,2) and price>0);
   update clinic.item set local_tax=nullif(x->>'tax','')::numeric,active=coalesce((x->>'active')::boolean,active),price=(x->>'price')::numeric,ceiling=nullif(x->>'ceiling','')::numeric,
     rack=x->>'rack',shelf=x->>'shelf',reorder=coalesce(nullif(x->>'reorder','')::int,5),
     supplier=nullif(x->>'supplier','')::uuid
    where branch=b and id=(x->>'item')::uuid and retail_key=key returning * into strict i;
   perform clinic.require(i.supplier is null or exists(select from clinic.supplier where branch=b and id=i.supplier));
   outp:=jsonb_build_object('item',i.id);
 elsif act='receive' then
   perform clinic.require(c.category<>'SRV' and length(variant_name) between 1 and 100,'Check variant');
   select * into i from clinic.item where branch=b and retail_key=key and lower(variant)=lower(variant_name) for update;
   if i.id is null then
     perform clinic.require(r='Admin' and x->>'item' is null and length(trim(x->>'unit')) between 1 and 32,'Ask the Centre Admin to add this variant');
     perform clinic.require(price>0 and price<10000000000 and round(price,2)=price and
       (barcode is null or clinic.retail_barcode(barcode)),'Check price and barcode');
     perform clinic.require(coalesce(c.attrs->>'gtin',barcode,'')=coalesce(barcode,''),'Check barcode');
     perform clinic.require(not coalesce((x->>'undated')::boolean,false) or
       (c.classification in ('General','Device') and (c.category='EQP' or c.label ~* '(thermometer|monitor|meter|weighing scale|nebulis|nebuliz|crutch|wheelchair|wheel chair|walking stick|walking frame|commode chair|shower chair|pump|oximeter|scissors|tweezers|organiser|tablet cutter)') and
        c.label !~* '(diaper|nappies|strip|glove|sterile|lancet|syringe|condom|solution|wipe|dressing|test kit|catheter|lubricant|cream|gel|mask|bandage|swab)'),'Check expiry policy');
     perform clinic.require(not exists(select from clinic.nmra_medicine where lower(brand) in (lower(c.label),lower(variant_name),lower(nullif(trim(x->>'brand'),''))) or lower(generic) in (lower(c.label),lower(variant_name))),'Use the medicine register');
     extra:=jsonb_strip_nulls(c.attrs||jsonb_build_object('brand',coalesce(c.attrs->>'brand',nullif(x->>'brand','')),
       'subcategory',c.family,'size',x->>'size','colour',x->>'colour','model',x->>'model','material',x->>'material',
       'dimensions',x->>'dimensions','terms',x->>'terms','compatible',coalesce(c.attrs->>'compatible',x->>'compatible'),'pack',x->>'pack','storage',x->>'storage','sterile',x->>'sterile','singleUse',x->>'singleUse',
       'manufacturer',coalesce(c.attrs->>'manufacturer',nullif(x->>'manufacturer',''))));
     perform clinic.require(length(extra::text)<8000 and length(variant_name)<=100);
     insert into clinic.retail_variant(code,variant,unit,gtin,tracking,undated,details,primary_actor)
     values(key,variant_name,trim(x->>'unit'),barcode,x->>'tracking',coalesce((x->>'undated')::boolean,false),extra,u)
     on conflict do nothing;
     select * into shared from clinic.retail_variant where code=key and lower(variant)=lower(variant_name);
     perform clinic.require(found and shared.unit=trim(x->>'unit') and shared.tracking=x->>'tracking'
       and shared.undated=coalesce((x->>'undated')::boolean,false) and shared.gtin is not distinct from barcode
       and shared.details=extra,'Catalogue conflict');
     insert into clinic.item(branch,retail_key,variant_id,variant,barcode,name,price,category,unit,tracking,undated,internal_use,
        warranty_months,details,compatibility,local_tax,aliases,sealed,rack,shelf,reorder,minimum,supplier,ceiling)
     values(b,key,shared.id,variant_name,barcode,c.label||' · '||variant_name,price,c.category,trim(x->>'unit'),x->>'tracking',
       coalesce((x->>'undated')::boolean,false),c.classification='Internal' or coalesce((x->>'internal')::boolean,false),
       nullif(x->>'warranty','')::int,extra,extra->>'compatible',nullif(x->>'tax','')::numeric,concat_ws(' ',key,c.keywords,extra->>'brand',extra->>'size',extra->>'model',extra->>'colour',extra->>'manufacturer',extra->>'compatible'),
       true,x->>'rack',x->>'shelf',coalesce(nullif(x->>'reorder','')::int,5),0,nullif(x->>'supplier','')::uuid,nullif(x->>'ceiling','')::numeric)
       returning * into i;
     curr_item:=i.id;
     perform clinic.require(i.supplier is null or exists(select from clinic.supplier where branch=b and id=i.supplier));
   end if;
   perform clinic.require((x->>'item' is not null or i.id is not distinct from curr_item) and i.active and i.price=price and i.unit=x->>'unit' and (x->>'item' is null or i.id=(x->>'item')::uuid)
     and (barcode is null or i.barcode=barcode),'Check product details');
   cnt:=(x->>'count')::int;factor:=(x->>'factor')::int;qty:=cnt*factor;
   unit_cost:=(x->>'cost')::numeric;
   perform clinic.require(cnt>0 and factor>0 and qty between 1 and 10000000 and unit_cost>=0 and unit_cost<10000000000
     and round(unit_cost,2)=unit_cost and (expiry is null)=i.undated,'Check batch details');
   perform clinic.require(i.tracking not in ('Lot','Lot + serial') or length(lot) between 1 and 80,'Enter the manufacturer lot');
   perform clinic.require((i.tracking in ('Serial','Lot + serial'))=(sn is not null) and (sn is null or qty=1),'Check serial number');
   if sn is not null then
     perform pg_advisory_xact_lock(hashtextextended(key||sn,22));
     perform clinic.require(not exists(select from clinic.batch a join clinic.item j on j.branch=a.branch and j.id=a.item
       where j.retail_key=key and a.serial=sn),'Duplicate serial');
   end if;
   ref:=clinic.next_code('GRN',true);
   perform set_config('clinic.retail_receipt',i.id::text,true);
   insert into clinic.batch(branch,item,lot,expiry,qty,cost,received_at,serial,vendor_lot)
     values(b,i.id,coalesce(sn,lot,ref),expiry,qty,unit_cost,now(),sn,lot) returning * into bat;
   insert into clinic.move(branch,batch,qty,actor,reason,reference) values(b,bat.id,qty,u,'Received',ref);
   update clinic.till_request set completed=now(),handled_by=u where branch=b and number=key and completed is null;
   outp:=jsonb_build_object('id',bat.id,'item',i.id,'reference',ref,'number',i.item_no,'stock',clinic.available(b,i.id));
 elsif act='transfer' then
   destination:=(x->>'dest')::uuid;qty:=(x->>'qty')::int;
   perform clinic.require(r='Pharmacist' and destination<>b and exists(select from clinic.branch d join clinic.member m on m.branch=d.id
     where d.id=destination and d.active and d.mode<>'Clinic' and d.org=(select org from clinic.branch where id=b)
       and m.uid=u and m.active and m.role='Pharmacist' and not (m.denied && array['View','Create','Edit'])));
   perform 1 from clinic.branch where id=destination for update nowait;
   select * into strict bat from clinic.batch aa where aa.branch=b and aa.id=(x->>'batch')::uuid and aa.state='Available'
     and (aa.expiry is null or aa.expiry>=clinic.day()) and aa.qty>=1 for update;
   select * into strict i from clinic.item where branch=b and id=bat.item and retail_key=key and active;
   select * into chosen from clinic.item where branch=destination and retail_key=key and variant_id=i.variant_id
      and active and tracking=i.tracking and unit=i.unit and undated=i.undated and internal_use=i.internal_use;
   perform clinic.require(found and qty between 1 and bat.qty,'Match the variant in both centres');
   ref:=clinic.next_code('STR',true);
   update clinic.batch set qty=clinic.batch.qty-(x->>'qty')::int where branch=b and id=bat.id;
   insert into clinic.move(branch,batch,qty,actor,reason,reference) values(b,bat.id,-qty,u,'transfer out',ref);
   perform set_config('clinic.retail_receipt',chosen.id::text,true);
   insert into clinic.batch(branch,item,lot,expiry,qty,cost,received_at,serial,vendor_lot)
    values(destination,chosen.id,ref,bat.expiry,qty,bat.cost,now(),bat.serial,bat.vendor_lot) returning * into bat;
   insert into clinic.move(branch,batch,qty,actor,reason,reference) values(destination,bat.id,qty,u,'transfer in',ref);
   outp:=jsonb_build_object('id',bat.id,'reference',ref);
 else raise exception 'Access denied';end if;
 insert into clinic.inventory_request(branch,actor,request,operation,result) values(b,u,ver,'retail',outp||jsonb_build_object('input',x));
 return outp;
end$$;

-- Block the old barcode-based transfer route for managed variants.
body:=pg_get_functiondef('clinic.trade_before_admin_stock(text,uuid,jsonb,text,uuid,text)'::regprocedure);
execute replace(body,'if op=''transfer'' then','if op=''transfer'' then perform clinic.require(i.retail_key is null,''Use the retail transfer form'');');
revoke all on function clinic.retail(uuid,jsonb,text,uuid),clinic.retail_report(uuid,jsonb),clinic.retail_barcode(text),
 clinic.retail_batch_guard(),clinic.retail_identity(),clinic.blocked(uuid,uuid),clinic.blocked_before_retail(uuid,uuid) from public,anon,authenticated;
end $upgrade$;
select to_regclass('clinic.retail_ref') is not null as retail_installed;
