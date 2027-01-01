-- Ceylon Clinic billing extension. Apply after the inventory migration.
alter table clinic.member add column denied text[] not null default '{}', add column take_payment boolean not null default false;
alter table clinic.branch add column pay_methods text[] not null default array['Cash','Card','Debit card','Credit card','Bank','LankaQR','Other QR'],
 add column footer text not null default '',add column plan text not null default 'Free', add column credit_feature boolean not null default false;
alter table clinic.item drop constraint item_category_check, add constraint item_category_check check(category in ('MED','EQP','SUR','VIT','PER','BAB','COS','GEN','CON','SRV','DEV','SUP'));
create table clinic.buyer(
 branch uuid references clinic.branch, id uuid default gen_random_uuid(), label text not null check(length(trim(label)) between 2 and 60),
 credit_limit numeric(12,2) not null default 0 check(credit_limit>=0), primary key(branch,id), unique(branch,label));
alter table clinic.sale add column buyer uuid,add foreign key(branch,buyer) references clinic.buyer,
 add column receipt_info jsonb,add column credit numeric(12,2) not null default 0 check(credit>=0);
create index sale_history on clinic.sale(branch,actor,at desc);
create table clinic.held_bill(
 branch uuid, actor uuid,id uuid,changed timestamptz not null default now(),revision int not null default 1, contents jsonb not null,
 primary key(branch,actor,id), foreign key(branch,actor) references clinic.member);
create table clinic.till_request(
 branch uuid,actor uuid,id uuid default gen_random_uuid(),at timestamptz default now(),kind text not null check(kind in ('stock','review')),
 number text not null, completed timestamptz,handled_by uuid,primary key(branch,id),
 foreign key(branch,actor) references clinic.member,foreign key(branch,handled_by) references clinic.member);
create unique index one_open_request on clinic.till_request(branch,actor,number,kind) where completed is null;
create table clinic.journal(
 branch uuid, actor uuid,id uuid, at timestamptz default now(),kind text not null check(kind in ('Expense','Withdrawal','Collection','Partial refund')),
 shift uuid not null, sale uuid, amount numeric(12,2) not null check(amount>0),reason text not null check(length(trim(reason)) between 2 and 120),
 decided timestamptz,approved_by uuid,accepted boolean,primary key(branch,id),
 foreign key(branch,actor) references clinic.member,foreign key(branch,approved_by) references clinic.member,
 foreign key(branch,shift) references clinic.shift,foreign key(branch,sale) references clinic.sale);
create index journal_by_sale on clinic.journal(branch,sale);
create table clinic.catalogue_hold(number text primary key references clinic.nmra_medicine(item_no), placed timestamptz default now());
create table clinic.visit_extra(branch uuid,visit uuid,diagnosis text,lab text,service uuid,sale uuid,
 primary key(branch,visit),foreign key(branch,visit) references clinic.visit, foreign key(branch,service) references clinic.item,
 foreign key(branch,sale) references clinic.sale deferrable initially deferred);
alter table clinic.buyer enable row level security;
alter table clinic.held_bill enable row level security;
alter table clinic.till_request enable row level security;
alter table clinic.journal enable row level security;
alter table clinic.catalogue_hold enable row level security;
alter table clinic.visit_extra enable row level security;
revoke all on clinic.buyer,clinic.held_bill,clinic.till_request,clinic.journal,clinic.catalogue_hold,clinic.visit_extra from public,anon,authenticated;

create function clinic.access_action(op text,x jsonb) returns text language sql immutable as $$
 select case
 when op in ('stock','care','overview','audit','report','search','invoice_file','billing_policy') then 'View'
 when op='print' then 'Print' when op='export' then 'Export'
 when op in ('approve','approve_order','approve_document','reject_document','decide_cash','handover') then 'Approve'
 when op in ('refund','reverse','reverse_grn') or (op='cash_entry' and x->>'kind'='Partial refund') then 'Refund'
 when op in ('shift','checkout','hold_bill','request_item','new_buyer','receive','order','supplier','document','register','schedule','book','sign','service','cash_entry') or (op='product' and x->>'id' is null) or op='visit_details' then 'Create'
 else 'Edit' end
$$;
create function clinic.seller(b uuid,u uuid) returns boolean language sql stable as $$
 select coalesce((select e.role='Cashier' or (e.role='Receptionist' and e.take_payment and d.mode<>'Pharmacy')
 or (e.role='Admin' and d.inventory_access @> '{"sellAdmin":true}') or
 (e.role='Pharmacist' and d.inventory_access @> '{"sellPharmacy":true}')
 from clinic.member e join clinic.branch d on d.id=e.branch where e.uid=u and e.branch=b and e.active),false)
$$;
create function clinic.balance(b uuid,k uuid) returns numeric language sql stable as $$
 select s.credit-coalesce((select sum(j.amount) from clinic.journal j where j.branch=b and j.sale=k and j.kind='Collection' and j.accepted),0)
 from clinic.sale s where s.branch=b and s.id=k and s.reversed is null
$$;
create function clinic.debt(b uuid,c uuid) returns numeric language sql stable as $$
 select coalesce(sum(clinic.balance(b,s.id)),0) from clinic.sale s where s.branch=b and s.buyer=c and credit>0 and reversed is null
$$;
create function clinic.blocked(b uuid,k uuid) returns boolean language sql stable as $$
 select exists(select from clinic.item i join clinic.nmra_medicine m on m.id=i.nmra_id join clinic.catalogue_hold h on h.number=m.item_no where i.branch=b and i.id=k)
$$;

-- Reuse allocation and signed-fill checks. The gateway already holds the branch lock.
create function clinic.sell(b uuid,x jsonb,r text,u uuid,m text) returns jsonb language plpgsql as $$
declare
 d clinic.branch; k uuid:=(x->>'id')::uuid; sh uuid; z jsonb; basket jsonb:='[]'; it clinic.item; rec clinic.sale;
 n int; subtotal numeric:=0; due numeric; fee numeric; reduction numeric:=0; cut numeric; cash_in numeric(12,2);
 alt numeric(12,2); method_name text; approval uuid; c uuid:=(x->>'buyer')::uuid; buyer_name text; cap numeric;
 charge numeric:=0; draft uuid:=(x->>'draft')::uuid; ticket uuid:=(x->>'ticket')::uuid;
begin
 select * into rec from clinic.sale where branch=b and id=k and actor=u;
 if found then return to_jsonb(rec);end if;
 select * into strict d from clinic.branch where id=b;
 select id into sh from clinic.shift where branch=b and actor=u and closed is null;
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
   if it.rx then
     perform clinic.pay_fill(b,approval,it.id,n,k);
     perform clinic.same_patient(b,k);
   else perform clinic.require(approval is null);end if;
   if not it.service then perform clinic.allocate(b,it.id,n,u,k);end if;
   cut:=case when coalesce((x->>'discount')::boolean,false) or coalesce((z->>'discount')::boolean,false) then round(it.price*n*d.discount/100,2) else 0 end;
   basket:=basket||jsonb_build_object('name',it.name,'item',it.id,'qty',n,'price',it.price,'approval',approval,'discountAmount',cut,'unit',it.unit,'number',it.item_no);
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
  and alt<=due and cash_in>=due-alt and (x->>'expected')::numeric=due and cash_in=(x->>'cash')::numeric and alt=(x->>'other')::numeric,'Check payment and totals');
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

create function clinic.billing(op text,b uuid,x jsonb,r text,u uuid,m text) returns jsonb language plpgsql as $$
declare
 k uuid:=(x->>'id')::uuid; can_sell boolean:=clinic.seller(b,u); res jsonb; z jsonb;
 d clinic.branch; n text:=x->>'number'; kind_name text:=x->>'kind'; sh uuid; a numeric:=(case when op='cash_entry' then x->>'amount' end)::numeric;
 sale_id uuid; entry clinic.journal; methods text[]; rev int;
begin
 select * into strict d from clinic.branch where id=b;
 if op='billing_policy' and r='Admin' then
   return jsonb_build_object('staff',(select coalesce(jsonb_agg(jsonb_build_object('uid',uid,'label',label,'role',role,'denied',denied,'pay',take_payment) order by label),'[]')
     from clinic.member where branch=b and role not in ('Patient','Admin') and active),
     'methods',d.pay_methods,'credit',d.credit_feature,'footer',d.footer,'logo',d.logo);
 elsif op='permissions' and r='Admin' then
   update clinic.member set denied=array(select jsonb_array_elements_text(x->'denied')),
    take_payment=case when role='Receptionist' then coalesce(x->'pay'='true'::jsonb,false) else false end
    where branch=b and uid=k and active and role not in ('Patient','Admin') and role=x->>'role';
   perform clinic.require(found and jsonb_typeof(x->'denied')='array');
   perform clinic.require((select denied<@array['View','Create','Edit','Approve','Print','Export','Refund'] from clinic.member where branch=b and uid=k));
 elsif op='till_settings' and r='Admin' then
   methods:=array(select distinct jsonb_array_elements_text(x->'methods'));
   perform clinic.require('Cash'=any(methods) and methods<@array['Cash','Card','Credit card','Debit card','Bank','LankaQR','Other QR','Customer credit']
     and (d.credit_feature or not('Customer credit'=any(methods))) and length(x->>'footer')<=200);
   perform clinic.require(coalesce(x->>'logo','')='' or (length(x->>'logo')<90000 and x->>'logo' like 'data:image/png;base64,%'));
   update clinic.branch set pay_methods=methods,footer=x->>'footer',logo=x->>'logo' where id=b;
 elsif op='stock' and (r in ('Admin','Pharmacist') or can_sell) then
   res:=clinic.trade('stock',b,'{}',case when r='Receptionist' then 'Cashier' else r end,u,m);
   if r='Receptionist' then
    res:=res||jsonb_build_object('items',(select coalesce(jsonb_agg(v),'[]') from jsonb_array_elements(res->'items') v where v->>'service'='true'),'approvals','[]'::jsonb);
   end if;
   return res||jsonb_build_object('billing',true,'methods',d.pay_methods,'logo',d.logo,
    'attempts',(select coalesce(jsonb_agg(q),'[]') from (select at,case when action='cancel_bill' then 'Cancelled' else 'Failed' end as status,entity from clinic.event
     where actor=u and branch=b and ((action='checkout' and result='failed') or (action='cancel_bill' and result='ok')) and at>now()-interval '1 day' order by at desc limit 8) q),
    'requests',(select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'number',q.number,'kind',q.kind,'at',q.at,'name',coalesce(i.name,nullif(med.brand,''),med.generic),'item',i.id,'actor',q.actor,'completed',q.completed) order by q.at desc),'[]')
      from clinic.till_request q left join clinic.item i on i.branch=b and i.item_no=q.number left join clinic.nmra_medicine med on med.item_no=q.number
      where q.branch=b and ((q.actor=u and q.completed>now()-interval '1 day') or (q.completed is null and (q.actor=u or r='Pharmacist')))),
    'drafts',(select coalesce(jsonb_agg(to_jsonb(h)-'branch'-'actor' order by changed desc),'[]') from clinic.held_bill h where h.branch=b and h.actor=u and can_sell),
    'buyers',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'label',c.label,'cap',c.credit_limit,'debt',clinic.debt(b,c.id)) order by c.label),'[]') from clinic.buyer c where branch=b and (can_sell or r='Admin')),
    'tickets',(select coalesce(jsonb_agg(jsonb_build_object('visit',e.visit,'token',v.token,'at',v.at,'item',e.service)),'[]')
       from clinic.visit_extra e join clinic.visit v on v.branch=b and v.id=e.visit where e.branch=b and can_sell and e.service is not null and e.sale is null and v.status not in ('Cancelled','No-show')),
    'journal',(select coalesce(jsonb_agg(j order by j.at desc),'[]') from clinic.journal j where branch=b and (actor=u or r='Admin')),
    'closed',(select coalesce(jsonb_agg(t order by closed desc),'[]') from clinic.shift t where branch=b and actor=u and closed is not null and closed>now()-interval '30 days'),
    'blocked',(select coalesce(jsonb_agg(number),'[]') from clinic.catalogue_hold),
    'reasons',(select coalesce(jsonb_object_agg(id,reasons),'{}') from (
     select i.id,array_agg(distinct case when a.state='Available' then 'Expired' else a.state end) reasons
     from clinic.item i join clinic.batch a on a.branch=b and a.item=i.id where i.branch=b and a.qty>0 and (a.state<>'Available' or a.expiry<clinic.day()) group by i.id) q),
    'sales',(select coalesce(jsonb_agg(to_jsonb(s)||jsonb_build_object('balance',clinic.balance(b,s.id),'returned',coalesce((select sum(j.amount) from clinic.journal j where j.branch=b and j.sale=s.id and j.kind='Partial refund' and j.accepted),0)) order by at desc),'[]')
     from clinic.sale s where s.branch=b and (r='Admin' or s.actor=u)));
 elsif op='new_buyer' and (can_sell or r='Admin') then
   insert into clinic.buyer(branch,label) values(b,trim(x->>'label')) returning id into k;
 elsif op='credit_limit' and r='Admin' and d.credit_feature then
   update clinic.buyer set credit_limit=(x->>'cap')::numeric where branch=b and id=k;
   perform clinic.require(found);
 elsif op='request_item' and can_sell and r<>'Receptionist' then
   perform clinic.require(exists(select from clinic.item where branch=b and item_no=n and active and not service and (kind_name='stock' or rx))
    or (kind_name='stock' and exists(select from clinic.nmra_medicine where item_no=n)));
   perform clinic.require(not exists(select from clinic.catalogue_hold where number=n));
   insert into clinic.till_request(branch,actor,number,kind) values(b,u,n,kind_name) on conflict do nothing;
   select id into strict k from clinic.till_request where branch=b and actor=u and number=n and kind=kind_name and completed is null;
 elsif op='finish_request' and r='Pharmacist' then
   update clinic.till_request set handled_by=u,completed=now() where branch=b and id=k and completed is null;
   perform clinic.require(found);
 elsif op='hold_bill' and can_sell then
   perform clinic.require(jsonb_typeof(x->'lines')='array' and jsonb_typeof(x->'waiting')='array' and
    jsonb_array_length(x->'lines')+jsonb_array_length(x->'waiting') between 1 and 100);
   if x->>'buyer' is not null then perform clinic.require(exists(select from clinic.buyer where branch=b and id=(x->>'buyer')::uuid));end if;
   for z in select value from jsonb_array_elements(x->'lines') loop
     perform clinic.require((z->>'qty')::int>0 and exists(select from clinic.item where branch=b and id=(z->>'item')::uuid and (r<>'Receptionist' or service)));
   end loop;
   for z in select value from jsonb_array_elements(x->'waiting') loop
     perform clinic.require(r<>'Receptionist' and (exists(select from clinic.item where branch=b and item_no=z->>'number') or exists(select from clinic.nmra_medicine where item_no=z->>'number')));
   end loop;
   if coalesce((x->>'revision')::int,0)=0 then
    insert into clinic.held_bill(branch,actor,id,contents) values(b,u,k,x-'id'-'revision') returning revision into rev;
   else
    update clinic.held_bill set contents=x-'id'-'revision',revision=revision+1,changed=now() where branch=b and actor=u and id=k and revision=(x->>'revision')::int returning revision into rev;
    perform clinic.require(found,'Bill changed. Refresh stock.');
   end if;
 elsif op='cancel_bill' and can_sell then
   delete from clinic.held_bill where branch=b and actor=u and id=k and revision=(x->>'revision')::int;
   perform clinic.require(found);
 elsif op='checkout' and can_sell then return clinic.sell(b,x,r,u,m);
 elsif op in ('shift','close','refund') and can_sell then
   if op='close' then
     perform clinic.require((x->>'counted')::numeric=round((x->>'counted')::numeric,2));
     perform clinic.require(not exists(select from clinic.journal where branch=b and actor=u and decided is null),'Pending cash approval');
   elsif op='refund' then
     perform clinic.require(not exists(select from clinic.journal where branch=b and sale=k and accepted is not false),'Check previous adjustments');
   end if;
   return clinic.trade(op,b,x,'Cashier',u,m);
 elsif op='reverse' and r='Admin' then
   perform clinic.require(not exists(select from clinic.journal where branch=b and sale=k and accepted is not false),'Check previous adjustments');
   res:=clinic.trade(op,b,x,r,u,m);
   update clinic.visit_extra set sale=null where branch=b and sale=k;
   return res;
 elsif op='cash_entry' and can_sell then
   select id into sh from clinic.shift where branch=b and actor=u and closed is null;
   perform clinic.require(sh is not null,'Open a shift first');
   if exists(select from clinic.journal where branch=b and actor=u and id=k) then return jsonb_build_object('id',k); end if;
   perform clinic.require(a>0 and a=round(a,2) and a<10000000000);
   if kind_name in ('Collection','Partial refund') then
     sale_id:=(x->>'sale')::uuid;
     perform clinic.require(exists(select from clinic.sale where branch=b and id=sale_id and reversed is null and not requested and (actor=u or r='Admin')));
     if kind_name='Collection' then perform clinic.require(a<=clinic.balance(b,sale_id) and x->'confirmed'='true'::jsonb);
     else perform clinic.require((select s.credit=0 and s.cash=s.total and a+coalesce((select sum(j.amount) from clinic.journal j where j.branch=b and j.sale=s.id and accepted is not false),0)<s.total from clinic.sale s where s.branch=b and s.id=sale_id),'Check refund amount');end if;
   end if;
   insert into clinic.journal(branch,id,actor,kind,shift,sale,amount,reason,decided,accepted) values(b,k,u,kind_name,sh,sale_id,a,x->>'reason',
    case when kind_name='Collection' then now() end,case when kind_name='Collection' then true end);
 elsif op='decide_cash' and r='Admin' then
   update clinic.journal set accepted=(x->>'accept')::boolean,decided=now(),approved_by=u where branch=b and id=k and actor<>u and decided is null and jsonb_typeof(x->'accept')='boolean'
    and exists(select from clinic.shift s where s.branch=b and s.id=journal.shift and s.closed is null) returning * into entry;
   perform clinic.require(found);
 else raise exception 'Access denied';end if;
 return jsonb_build_object('id',k);
end$$;

create function clinic.drawer(b uuid,k uuid) returns numeric language sql stable as $$
 select coalesce(sum(case when kind='Collection' then amount else -amount end),0) from clinic.journal where branch=b and shift=k and accepted
$$;
create or replace function clinic.overview(b uuid,x jsonb,r text) returns jsonb language sql stable as $$
with dates as (select coalesce(nullif(x->>'from','')::date,clinic.day()) f,coalesce(nullif(x->>'to','')::date,clinic.day()) t),
summary as (select d.*,
(select coalesce(jsonb_object_agg(method,amount),'{}') from (
 select method,sum(v) amount from (
 select split.method,split.v from clinic.sale s cross join lateral (values ('Cash',s.cash),(s.method,s.other)) split(method,v)
 where s.branch=d.id and s.reversed is null and clinic.day(s.at) between f and t and split.v>0
 union all select 'Cash',case when j.kind='Collection' then j.amount else -j.amount end from clinic.journal j
 where j.branch=d.id and j.accepted and j.kind in ('Collection','Partial refund') and clinic.day(j.decided) between f and t
 ) payments group by method) y) as breakdown,
(select coalesce(sum(clinic.balance(d.id,id)),0) from clinic.sale where branch=d.id and credit>0) as outstanding,o.name as organisation,
(select count(*) from clinic.member where branch=d.id and active and role<>'Patient') staff,
(select count(*) from clinic.sale where branch=d.id and clinic.day(at) between f and t) sales,
(select coalesce(sum(total) filter(where clinic.day(at) between f and t),0)-coalesce(sum(total) filter(where clinic.day(reversed) between f and t),0) from clinic.sale where branch=d.id)-(select coalesce(sum(amount),0) from clinic.journal where branch=d.id and accepted and kind='Partial refund' and clinic.day(decided) between f and t) net,
(select count(*) from clinic.item where branch=d.id and not service and clinic.available(d.id,id)<=reorder) low,
(select count(*) from clinic.batch where branch=d.id and qty>0 and expiry<=clinic.day()+d.warning and state='Available') expiring,
(select count(*) from clinic.event where branch=d.id and result='failed' and clinic.day(at) between f and t) failures,
(select max(at) from clinic.event where branch=d.id and role<>'Super Admin' and action<>'overview') last_activity,
(select coalesce(jsonb_agg(s),'[]') from clinic.site s where s.branch=d.id) sites,
(select count(*) from clinic.visit where branch=d.id and clinic.day(at) between f and t) visits
from clinic.branch d join clinic.org o on o.id=d.org cross join dates where d.id=b or (b is null and r='Super Admin'))
select jsonb_build_object('centres',(select coalesce(jsonb_agg(summary order by name),'[]') from summary),
'trend',(select jsonb_agg(jsonb_build_object('day',dt,'value',
 (select coalesce(sum(total),0) from clinic.sale where (branch=b or b is null) and clinic.day(at)=dt)-
 (select coalesce(sum(total),0) from clinic.sale where (branch=b or b is null) and clinic.day(reversed)=dt)-(select coalesce(sum(amount),0) from clinic.journal where (branch=b or b is null) and accepted and kind='Partial refund' and clinic.day(decided)=dt)) order by dt) from (select t-n as dt from dates,generate_series(0,13) n) d),
'team',case when r='Admin' then (select jsonb_agg(m) from clinic.member m where branch=b and role<>'Patient') end)
$$;
create or replace function clinic.report(b uuid,x jsonb) returns jsonb language sql stable as $$
with dates as (select (x->>'from')::date f,(x->>'to')::date t),
daily as (
 select clinic.day(s.at) as dt,s.actor,s.total as billed,0::numeric as returned,1 as bill from clinic.sale s,dates where s.branch=b and clinic.day(s.at) between f and t
 union all select clinic.day(s.reversed),s.actor,0,s.total,0 from clinic.sale s,dates where s.branch=b and clinic.day(s.reversed) between f and t
 union all select clinic.day(j.decided),j.actor,0,j.amount,0 from clinic.journal j,dates where j.branch=b and j.accepted and kind='Partial refund' and clinic.day(j.decided) between f and t
)
select jsonb_build_object(
'Revenue',(select jsonb_agg(q) from (select granularity as "Period",date_trunc(granularity,dt::timestamp)::date as "Date",sum(bill) as "Receipts",sum(billed) as "Total",sum(returned) as "Refunded",sum(billed-returned) as "Net receipts" from daily cross join (values ('day'),('week'),('month')) periods(granularity) group by 1,2 order by 1,2 desc) q),
'Cashier performance',(select jsonb_agg(q) from (select m.label as "Cashier",sum(bill) as "Receipts",sum(billed) as "Total",sum(returned) as "Refunded",sum(billed-returned) as "Net receipts" from daily join clinic.member m on m.branch=b and m.uid=daily.actor group by daily.actor,m.label) q),
'Outstanding credit',(select jsonb_agg(q) from (select label as "Customer",credit_limit as "Credit limit",clinic.debt(b,id) as "Outstanding" from clinic.buyer where branch=b and clinic.debt(b,id)>0) q),
'Shifts',(select jsonb_agg(q) from (select s.opened,s.closed,s.actor,s.float,s.counted,s.float+clinic.drawer(b,s.id)+coalesce(sum(p.cash) filter(where p.reversed is null),0) expected,s.counted-s.float-clinic.drawer(b,s.id)-coalesce(sum(p.cash) filter(where p.reversed is null),0) variance from clinic.shift s left join clinic.sale p on p.branch=s.branch and p.shift=s.id cross join dates where s.branch=b and clinic.day(s.opened) between f and t group by s.branch,s.id) q),
'Cash journal',(select jsonb_agg(q) from (select at,kind,amount,actor,accepted,decided,approved_by from clinic.journal,dates where branch=b and clinic.day(at) between f and t) q),
'Payments',(select jsonb_agg(q) from (select num,at,actor,method,cash,other,credit,total,reversed from clinic.sale,dates where branch=b and (clinic.day(at) between f and t or clinic.day(reversed) between f and t) order by at desc) q),
'Stock movements',(select jsonb_agg(q) from (select v.at,i.name,a.lot,v.qty,v.reason,v.sale from clinic.move v join clinic.batch a on a.branch=v.branch and a.id=v.batch join clinic.item i on i.branch=a.branch and i.id=a.item cross join dates where v.branch=b and clinic.day(v.at) between f and t order by v.at desc) q),
'Inventory',(select jsonb_agg(q) from (select i.name,a.lot,a.qty,a.cost,a.qty*a.cost as value,a.expiry,a.state,clinic.available(b,i.id)<=i.reorder as low from clinic.batch a join clinic.item i on i.branch=a.branch and i.id=a.item where a.branch=b) q),
'Purchases',(select jsonb_agg(q) from (select p.at,s.name,p.description,p.received from clinic.po p join clinic.supplier s on s.branch=p.branch and s.id=p.supplier cross join dates where p.branch=b and clinic.day(p.at) between f and t) q),
'Appointments',(select jsonb_agg(q) from (select clinic.day(at),status,count(*) from clinic.visit,dates where branch=b and clinic.day(at) between f and t group by 1,2) q),
'Dispensing',(select jsonb_agg(q) from (select clinic.day(a.at),i.name,sum(a.qty) approved,sum(a.qty) filter(where handed is not null) dispensed from clinic.fill a join clinic.item i on a.branch=i.branch and a.item=i.id cross join dates where a.branch=b and clinic.day(a.at) between f and t group by 1,2) q))
$$;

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
 if b is not null and r<>'Super Admin' and op not in ('session','logout') then
   perform clinic.require(exists(select from member where branch=b and uid=u and not ('View'=any(denied)) and not (clinic.access_action(op,x)=any(denied))));
 end if;
 if op='session' then
  if x->>'build' ~ '^[a-z0-9-]{6,48}$' then
   update site s set seen=now(),version=x->>'build' where s.host=x->>'host' and s.enabled and exists(select from member a join branch d on d.id=a.branch where a.uid=u and a.branch=s.branch and a.active and d.active);
  end if;
  outcome:=jsonb_build_object('owner',r is not null and r='Super Admin','uid',u,'branches',(select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'org',d.org,'name',d.name,'slug',d.slug,'role',e.role,'label',e.label,'mode',d.mode,'header',d.header,'tax',d.tax,'discount',d.discount,'warning',d.warning,'inventory_access',d.inventory_access,'billing',true,'denied',e.denied,'take_payment',e.take_payment) order by d.name),'[]') from member e join branch d on e.branch=d.id where e.uid=u and e.active and d.active));
 elsif op='logout' then outcome:='{}';
 elsif op in ('audit','create','status','site','staff','appoint','settings') then
  outcome:=clinic.admin(op,b,x,r,u);
  if op='staff' then
    update member set take_payment=false where branch=b and role<>'Receptionist' and take_payment;
  end if;
  if op='settings' and r='Admin' and x ? 'sellAdmin' then
    update clinic.branch set inventory_access=jsonb_build_object(
      'sellAdmin',x->'sellAdmin'='true'::jsonb,'sellPharmacy',x->'sellPharmacy'='true'::jsonb,
      'pricePharmacy',x->'pricePharmacy'='true'::jsonb,'approvePharmacy',x->'approvePharmacy'='true'::jsonb)
      where id=b;
  end if;
  if op='create' then b:=(outcome->>'id')::uuid; select org into o from branch where id=b; end if;
 elsif op='plan' and r='Super Admin' and b is not null then
  perform clinic.require(length(trim(x->>'plan')) between 2 and 40);
  update branch set plan=trim(x->>'plan'), credit_feature=coalesce(x->'credit'='true'::jsonb,false),
   pay_methods=case when x->'credit'='true'::jsonb then pay_methods else array_remove(pay_methods,'Customer credit') end where id=b;
  outcome:='{}';
 elsif op='catalogue' and r='Super Admin' then
  if x->'hold'='true'::jsonb then insert into catalogue_hold(number) values(upper(trim(x->>'number'))) on conflict do nothing;
  elsif x->'hold'='false'::jsonb then delete from catalogue_hold where number=upper(trim(x->>'number'));perform clinic.require(found); end if;
  outcome:=jsonb_build_object('holds',(select coalesce(jsonb_agg(number),'[]') from catalogue_hold),'entries',(select count(*) from nmra_medicine),'size',pg_database_size(current_database()));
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
 elsif op='print' and b is not null and r in ('Doctor','Patient','Pharmacist','Cashier','Admin','Receptionist') then outcome:='{}';
 elsif b is not null and r is not null and r<>'Super Admin' then
  if op in ('billing_policy','permissions','till_settings','new_buyer','credit_limit','request_item','finish_request','hold_bill','cancel_bill','cash_entry','decide_cash','stock','checkout','shift','close','refund','reverse') then
   outcome:=clinic.billing(op,b,x,r,u,m);
  elsif op='visit_details' and r in ('Doctor','Receptionist') and m<>'Pharmacy' then
   target:=(x->>'id')::uuid;
   perform clinic.require(exists(select from visit where branch=b and id=target and (r='Receptionist' or doctor=u) and status not in ('Cancelled','No-show')));
   perform clinic.require(nullif(x->>'service','') is null or exists(select from item where branch=b and id=(x->>'service')::uuid and service and active));
   insert into visit_extra(branch,visit,diagnosis,lab,service) values(b,target,case when r='Doctor' then x->>'diagnosis' end,case when r='Doctor' then x->>'lab' end,nullif(x->>'service','')::uuid)
   on conflict(branch,visit) do update set diagnosis=coalesce(excluded.diagnosis,visit_extra.diagnosis),lab=coalesce(excluded.lab,visit_extra.lab),
    service=case when visit_extra.sale is null then excluded.service else visit_extra.service end;
   outcome:='{}';
  elsif op in ('care','register','link','schedule','book','visit','sign','release','approve','handover','profile','search') then
   perform clinic.require(m<>'Pharmacy' or op in ('care','approve','handover','profile'));
   if op='approve' then perform clinic.require(not exists(select from rx where branch=b and id=(x->>'id')::uuid and clinic.blocked(b,item)));end if;
   if op='handover' then perform clinic.require(not exists(select from fill where branch=b and id=(x->>'id')::uuid and clinic.blocked(b,item)));end if;
   outcome:=clinic.care(op,b,x,r,u);
   if op='care' and r='Pharmacist' then
     outcome:=outcome||jsonb_build_object('open_requests',(select count(*) from till_request where branch=b and completed is null));
   elsif op='care' and r in ('Doctor','Receptionist') then
    outcome:=outcome||jsonb_build_object('services',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'price',price)),'[]') from item where branch=b and service and active),
      'extras',(select coalesce(jsonb_agg(case when r='Doctor' then to_jsonb(e) else to_jsonb(e)-'diagnosis'-'lab' end),'[]') from visit_extra e join visit v on v.branch=b and v.id=e.visit where e.branch=b and (r='Receptionist' or v.doctor=u)));
   elsif op='care' and r='Patient' then
    outcome:=jsonb_set(outcome,'{receipts}',(outcome->'receipts')||(select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'num',s.num,'total',s.total,'at',s.at,'reversed',s.reversed)),'[]') from visit_extra e join visit v on v.branch=e.branch and v.id=e.visit join person p on p.branch=b and p.id=v.person join sale s on s.branch=b and s.id=e.sale where e.branch=b and p.account=u and not exists(select from fill where branch=b and sale=s.id)));
   end if;
  else outcome:=clinic.trade(op,b,x,r,u,m);end if;
 else raise exception 'Access denied';end if;
 if x->>'id' is not null then target:=(x->>'id')::uuid;elsif jsonb_typeof(outcome)='object' then target:=(outcome->>'id')::uuid;end if;
 exception when raise_exception then err:=sqlerrm;
 when unique_violation then err:='Duplicate or already booked';
 when others then err:='Invalid request';
 end;
 insert into event(actor,role,org,branch,action,entity,request,result,reason,fields)
 values(u,r,o,b,case when op in ('billing_policy','permissions','till_settings','new_buyer','credit_limit','request_item','finish_request','hold_bill','cancel_bill','cash_entry','decide_cash','visit_details','plan','catalogue','session','logout','audit','create','status','site','staff','appoint','settings','overview','print','export','care','register','link','schedule','book','visit','sign','release','approve','handover','profile','search','stock','receive','shift','close','checkout','refund','reverse','adjust','transfer','order','supplier','service','report','recall','platform_stock','product','document','invoice_file','approve_document','reject_document','reverse_grn','approve_order') then op else 'unknown' end,target,req,case when err is null then 'ok' else 'failed' end,coalesce(err,case when op='status' then x->>'reason' end),
 case when op='catalogue' and x->>'number' ~ '^MED-[0-9]+$' then array[x->>'number',x->>'hold'] else array(select key from jsonb_object_keys(case when jsonb_typeof(x)='object' then x else '{}' end) key where key in ('active','hours','role','name','price','qty','notes','patient','doctor','phone','branch','status','tax','discount','items','lines','mode','header','warning','address','summary','dose','credit','cap','denied','pay','methods','amount','kind','accept','service','lab','diagnosis')) end);
 return jsonb_build_object('data',case when err is null then outcome end,'error',err,'request',req);
end$$;
revoke all on function public.clinic_rpc(text,uuid,jsonb) from public,anon;
grant execute on function public.clinic_rpc(text,uuid,jsonb) to authenticated;
revoke all on all functions in schema clinic from public,anon,authenticated;
