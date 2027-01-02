-- Private helpers. All browser calls still pass through clinic_rpc and its audit checks.
create index if not exists sale_refund_range on clinic.sale(branch,reversed) where reversed is not null;
create index if not exists journal_refund_range on clinic.journal(branch,decided) where accepted and kind='Partial refund';
create index if not exists sale_open_credit on clinic.sale(branch,buyer) where credit>0;
create index if not exists failed_events on clinic.event(at desc) where result='failed';

create function clinic.midnight(d date) returns timestamptz language sql immutable strict as $$
 select d::timestamp at time zone 'Asia/Colombo'
$$;
create function clinic.system_health() returns jsonb language sql stable as $$
 with sizes as (
 select relname as name,n_live_tup as records,pg_total_relation_size(relid) as bytes,
 seq_scan as scans,seq_tup_read as scanned
 from pg_stat_user_tables where schemaname='clinic')
 select jsonb_build_object('checked',statement_timestamp(),'database',pg_database_size(current_database()),
 'tables',(select jsonb_agg(s order by bytes desc) from sizes s),
 'failures',(select count(*) from clinic.event where result='failed' and at>=now()-interval '24 hours'))
$$;

-- Reference data is read in small pages. Only immutable register fields are returned.
create function clinic.register_page(x jsonb) returns jsonb language sql stable as $$
 with terms as materialized (
   select regexp_replace(lower(word),'[^a-z0-9.]','','g') token
   from regexp_split_to_table(left(trim(x->>'query'),160),'[[:space:]]+') word
 ), matches as (
   select item_no from clinic.nmra_medicine
   where case x->>'filter' when 'local' then country='SRI LANKA' when 'review' then cardinality(flags)>0 else true end
   and (coalesce(x->>'query','')='' or (exists(select from terms where token<>'') and not exists (
     select from terms where strpos(translate(lower(concat_ws('|',item_no,reg_no,brand,generic,manufacturer,form,country,agent,dossier)),E' -_()[]/+,:%&;''"\\\t\r\n',''),token)=0)))
 ), page as (
   select item_no from matches order by item_no limit 25 offset greatest(0,(x->>'start')::int)
 )
 select jsonb_build_object('total',(select count(*) from clinic.nmra_medicine),'count',(select count(*) from matches),
   'snapshot',(select snapshot from clinic.nmra_medicine order by item_no limit 1),
   'entries',coalesce(jsonb_agg((to_jsonb(m)-'id'-'item_no'-'reg_no'-'snapshot'-'source_rows')||
     jsonb_build_object('number',m.item_no,'reg',m.reg_no,'rows',m.source_rows) order by m.item_no),'[]'))
 from page join clinic.nmra_medicine m using(item_no)
$$;

create or replace function clinic.overview(b uuid,x jsonb,r text) returns jsonb language plpgsql stable as $$
begin
 if x->>'view'='register' then
   perform clinic.require(r='Super Admin' and b is null);
   return clinic.register_page(x);
 end if;
 if x->>'view'='health' then
   perform clinic.require(r='Super Admin' and b is null);
   return clinic.system_health();
 end if;
 return (
with dates as (select coalesce(nullif(x->>'from','')::date,clinic.day()) f,coalesce(nullif(x->>'to','')::date,clinic.day()) t),
summary as (select d.*,
(select coalesce(jsonb_object_agg(method,amount),'{}') from (
 select method,sum(v) amount from (
 select split.method,split.v from clinic.sale s cross join lateral (values ('Cash',s.cash),(s.method,s.other)) split(method,v)
 where s.branch=d.id and s.reversed is null and (s.at>=clinic.midnight(f) and s.at<clinic.midnight(t+1)) and split.v>0
 union all select 'Cash',case when j.kind='Collection' then j.amount else -j.amount end from clinic.journal j
 where j.branch=d.id and j.accepted and j.kind in ('Collection','Partial refund') and (j.decided>=clinic.midnight(f) and j.decided<clinic.midnight(t+1))
 ) payments group by method) y) as breakdown,
(select coalesce(sum(clinic.balance(d.id,id)),0) from clinic.sale where branch=d.id and credit>0) as outstanding,o.name as organisation,
(select count(*) from clinic.member where branch=d.id and active and role<>'Patient') staff,
(select count(*) from clinic.sale where branch=d.id and at>=clinic.midnight(f) and at<clinic.midnight(t+1)) sales,
(select coalesce(sum(total),0) from clinic.sale where branch=d.id and (at>=clinic.midnight(f) and at<clinic.midnight(t+1)))
 -(select coalesce(sum(total),0) from clinic.sale where branch=d.id and (reversed>=clinic.midnight(f) and reversed<clinic.midnight(t+1)))
 -(select coalesce(sum(amount),0) from clinic.journal where branch=d.id and accepted and kind='Partial refund' and (decided>=clinic.midnight(f) and decided<clinic.midnight(t+1))) net,
(select count(*) from clinic.item i left join (
 select item,sum(qty) qty from clinic.batch where branch=d.id and state='Available' and qty>0 and expiry>=clinic.day() group by item
 ) a on a.item=i.id where i.branch=d.id and not service and (not i.active or coalesce(qty,0)<=reorder)) low,

(select count(*) from clinic.batch where branch=d.id and qty>0 and expiry<=clinic.day()+d.warning and state='Available') expiring,
(select count(*) from clinic.event where branch=d.id and result='failed' and (at>=clinic.midnight(f) and at<clinic.midnight(t+1))) failures,
(select max(at) from clinic.event where branch=d.id and role<>'Super Admin' and action<>'overview') last_activity,
(select coalesce(jsonb_agg(s),'[]') from clinic.site s where s.branch=d.id) sites,
(select count(*) from clinic.visit where branch=d.id and (at>=clinic.midnight(f) and at<clinic.midnight(t+1))) visits
from clinic.branch d join clinic.org o on o.id=d.org cross join dates where d.id=b or (b is null and r='Super Admin'))
select jsonb_build_object('centres',(select coalesce(jsonb_agg(summary order by name),'[]') from summary),
'trend',(select jsonb_agg(jsonb_build_object('day',dt,'value',coalesce(v,0)) order by dt)
 from (select t-n dt from dates,generate_series(0,13) n) days left join (
 select dt,sum(amount) v from (
 select clinic.day(at) dt,total amount from clinic.sale,dates where (branch=b or b is null) and at>=clinic.midnight(t-13) and at<clinic.midnight(t+1)
 union all select clinic.day(reversed),-total from clinic.sale,dates where (branch=b or b is null) and reversed>=clinic.midnight(t-13) and reversed<clinic.midnight(t+1)
 union all select clinic.day(decided),-amount from clinic.journal,dates where (branch=b or b is null) and accepted and kind='Partial refund' and decided>=clinic.midnight(t-13) and decided<clinic.midnight(t+1)
 ) flow group by dt) amounts using(dt)),
'team',case when r='Admin' then (select jsonb_agg(m) from clinic.member m where branch=b and role<>'Patient') end)
 );
end$$;

-- Retain the old response shape only for clients that omit the report name.
alter function clinic.report(uuid,jsonb) rename to report_legacy;
create function clinic.report(b uuid,x jsonb) returns jsonb language plpgsql stable as $$
declare
 kind text:=x->>'kind';
 g text:=case x->>'group' when 'Weekly' then 'week' when 'Monthly' then 'month' else 'day' end;
 by_staff boolean:=kind='Cashier performance' or (kind='Centre sales' and coalesce(x->>'group','')='Cashier');
begin
 if kind is null then return clinic.report_legacy(b,x); end if;
 perform clinic.require((x->>'from')::date<=(x->>'to')::date,'Check date range');
 if kind in ('Centre sales','Cashier performance','Revenue') then
   return (
   with dates as (select (x->>'from')::date f,(x->>'to')::date t),
daily as (
 select clinic.day(s.at) as dt,s.actor,s.total as billed,0::numeric as returned,1 as bill from clinic.sale s,dates where s.branch=b and (s.at>=clinic.midnight(f) and s.at<clinic.midnight(t+1))
 union all select clinic.day(s.reversed),s.actor,0,s.total,0 from clinic.sale s,dates where s.branch=b and (s.reversed>=clinic.midnight(f) and s.reversed<clinic.midnight(t+1))
 union all select clinic.day(j.decided),j.actor,0,j.amount,0 from clinic.journal j,dates where j.branch=b and j.accepted and j.kind='Partial refund' and (j.decided>=clinic.midnight(f) and j.decided<clinic.midnight(t+1))
), grouped as (
     select case when by_staff then actor end staff,
       case when not by_staff then granularity end period,
       case when not by_staff then date_trunc(granularity,dt::timestamp)::date end dt,
       sum(bill) bills,sum(billed) gross,sum(returned) refunds
     from daily cross join unnest(case when kind='Revenue' then array['day','week','month'] else array[g] end) granularity
     group by 1,2,3)
   select jsonb_build_object(case when by_staff then 'Cashier performance' else 'Revenue' end,
     jsonb_agg((case when by_staff then jsonb_build_object('Cashier',m.label)
       else jsonb_build_object('Period',period,'Date',dt) end)||
       jsonb_build_object('Receipts',bills,'Total',gross,'Refunded',refunds,'Net receipts',gross-refunds)
       order by period,dt desc,m.label),
     'Summary',jsonb_build_array(jsonb_build_object(
       'Receipts',sum(bills) filter(where period is null or period=g),
       'Total',sum(gross) filter(where period is null or period=g),
       'Refunded',sum(refunds) filter(where period is null or period=g))))
   from grouped left join clinic.member m on m.branch=b and m.uid=staff);
 end if;
 return (with dates as (select (x->>'from')::date f,(x->>'to')::date t)
 select jsonb_build_object(kind,case kind
 when 'Outstanding credit' then (select jsonb_agg(q) from (select label as "Customer",credit_limit as "Credit limit",clinic.debt(b,id) as "Outstanding" from clinic.buyer where branch=b and clinic.debt(b,id)>0) q)
 when 'Shifts' then (select jsonb_agg(q) from (select s.opened,s.closed,s.actor,s.float,s.counted,s.float+clinic.drawer(b,s.id)+coalesce(sum(p.cash) filter(where p.reversed is null),0) expected,s.counted-s.float-clinic.drawer(b,s.id)-coalesce(sum(p.cash) filter(where p.reversed is null),0) variance from clinic.shift s left join clinic.sale p on p.branch=s.branch and p.shift=s.id cross join dates where s.branch=b and (s.opened>=clinic.midnight(f) and s.opened<clinic.midnight(t+1)) group by s.branch,s.id) q)
 when 'Cash journal' then (select jsonb_agg(q) from (select at,journal.kind,amount,actor,accepted,decided,approved_by from clinic.journal,dates where branch=b and (at>=clinic.midnight(f) and at<clinic.midnight(t+1))) q)
 when 'Payments' then (select jsonb_agg(q) from (select num,at,actor,method,cash,other,credit,total,reversed from clinic.sale,dates where branch=b and ((at>=clinic.midnight(f) and at<clinic.midnight(t+1)) or (reversed>=clinic.midnight(f) and reversed<clinic.midnight(t+1))) and (not (x ? 'cursor') or (at,num)<((x#>>'{cursor,at}')::timestamptz,(x#>>'{cursor,num}')::int)) order by at desc,num desc limit (case when x->>'page'='true' then case when x->>'chunk'='export' then 2001 else 101 end end)) q)
 when 'Stock movements' then (select jsonb_agg(q) from (select v.at,i.name,a.lot,v.qty,v.reason,v.sale from clinic.move v join clinic.batch a on a.branch=v.branch and a.id=v.batch join clinic.item i on i.branch=a.branch and i.id=a.item cross join dates where v.branch=b and (v.at>=clinic.midnight(f) and v.at<clinic.midnight(t+1)) order by v.at desc) q)
 when 'Inventory' then (select jsonb_agg(q) from (select i.name,a.lot,a.qty,a.cost,a.qty*a.cost as value,a.expiry,a.state,clinic.available(b,i.id)<=i.reorder as low from clinic.batch a join clinic.item i on i.branch=a.branch and i.id=a.item where a.branch=b) q)
 when 'Purchases' then (select jsonb_agg(q) from (select p.at,s.name,p.description,p.received from clinic.po p join clinic.supplier s on s.branch=p.branch and s.id=p.supplier cross join dates where p.branch=b and (p.at>=clinic.midnight(f) and p.at<clinic.midnight(t+1))) q)
 when 'Appointments' then (select jsonb_agg(q) from (select clinic.day(at),status,count(*) from clinic.visit,dates where branch=b and (at>=clinic.midnight(f) and at<clinic.midnight(t+1)) group by 1,2) q)
 when 'Dispensing' then (select jsonb_agg(q) from (select clinic.day(a.at),i.name,sum(a.qty) approved,sum(a.qty) filter(where handed is not null) dispensed from clinic.fill a join clinic.item i on a.branch=i.branch and a.item=i.id cross join dates where a.branch=b and (a.at>=clinic.midnight(f) and a.at<clinic.midnight(t+1)) group by 1,2) q)
 end));
end$$;

-- Branch results contain no supplier or cost fields for cashiers.
create function clinic.till_products(b uuid,x jsonb,u uuid) returns jsonb language sql stable as $$
 with terms as materialized (
   select replace(part,'-','') word from regexp_split_to_table(left(lower(x->>'query'),160),'[[:space:]]+') part
 ), wanted as (
   select id from clinic.item where branch=b and active and
   (barcode=x->>'query' or item_no=upper(x->>'query'))
 ), hits as (
 select i.id,i.name from clinic.item i where i.branch=b and i.active and (
 case when exists(select from wanted) then i.id in (select id from wanted)
 else
  (case when x?'ids' then x->'ids' ? i.id::text
        when coalesce(x->>'category','')<>'' then i.category=x->>'category' else true end)
 and (coalesce(x->>'query','')='' or not exists (
 select from terms where
 strpos(translate(lower(concat_ws('|',i.barcode,i.name,i.generic,i.item_no,i.strength,i.form,i.rack,i.shelf,i.category,i.details->>'brand',i.details->>'registration',i.details->>'manufacturer')),E' -\t\r\n',''),word)=0))
 end) order by i.name,i.id limit 65 offset greatest(0,(x->>'start')::int)
 ), selected as (
 select id from hits order by name,id limit 64
 ), pinned as (
 select id from clinic.item where branch=b and service and x->>'view'='pos'
 union select (l->>'item')::uuid from clinic.held_bill h cross join lateral jsonb_array_elements(h.contents->'lines') l
 where h.branch=b and h.actor=u and x->>'view'='pos'
 union select item from clinic.fill where branch=b and sale is null and x->>'view'='pos'
 union select i.id from clinic.till_request q join clinic.item i on i.branch=q.branch and i.item_no=q.number
 where q.branch=b and q.actor=u and x->>'view'='pos' and (q.completed is null or q.completed>now()-interval '1 day')
 )
 select jsonb_build_object('moreItems',(select count(*)>64 from hits),'items',coalesce(jsonb_agg(
 (to_jsonb(i)-'supplier'-'details'-'branch')||jsonb_build_object('stock',clinic.available(b,i.id)) order by i.name,i.id),'[]'))
 from clinic.item i where i.branch=b and i.id in (select id from selected union select id from pinned)
$$;

-- Keep full receipt history and payment snapshots out of stock and order screens.
alter function clinic.billing(text,uuid,jsonb,text,uuid,text) rename to billing_before_performance;
create function clinic.billing(op text,b uuid,x jsonb,r text,u uuid,m text) returns jsonb language plpgsql as $$
declare d clinic.branch; res jsonb; can_sell boolean;
begin
 if op<>'stock' or x?'receipts' or not (x?'view') then
   return clinic.billing_before_performance(op,b,x,r,u,m);
 end if;
 if x->>'view'='register' and r in ('Cashier','Admin','Pharmacist') then return clinic.register_page(x); end if;
 if x->>'view'='lookup' and r='Cashier' then return clinic.till_products(b,x,u); end if;
 if x->>'view'='orders' and r in ('Admin','Pharmacist') then
   return jsonb_build_object('inventory_version',1,'billing',true,'drafts','[]'::jsonb,'buyers','[]'::jsonb,'requests','[]'::jsonb,'tickets','[]'::jsonb,'shifts','[]'::jsonb,'sales','[]'::jsonb,
    'orders',(select coalesce(jsonb_agg(p order by p.at desc),'[]') from clinic.po p where p.branch=b),
    'suppliers',(select coalesce(jsonb_agg(s order by s.name),'[]') from clinic.supplier s where s.branch=b),
    'items',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'name',i.name)),'[]') from clinic.item i where i.branch=b and i.id in
      (select (l->>'item')::uuid from clinic.po p cross join lateral jsonb_array_elements(p.lines) l where p.branch=b)));
 end if;
 if x->>'view'='ledger' and r in ('Admin','Pharmacist') then
   return jsonb_build_object('movements',(select coalesce(jsonb_agg(v order by at desc),'[]') from clinic.move v
     where branch=b and at>=clinic.midnight((x->>'from')::date) and at<clinic.midnight((x->>'to')::date+1)),
     'changes',(select coalesce(jsonb_agg(p order by at desc),'[]') from clinic.price_change p
      where branch=b and at>=clinic.midnight((x->>'from')::date) and at<clinic.midnight((x->>'to')::date+1)));
 end if;
 if x->>'view'='metrics' and r in ('Admin','Pharmacist') then
   return (with sales as (
     select id,lines,reduction from clinic.sale where branch=b and reversed is null and
       at>=clinic.midnight((x->>'from')::date) and at<clinic.midnight((x->>'to')::date+1)
    ), priced as (
     select id,reduction,(l->>'item')::uuid item,(l->>'qty')::int*(l->>'price')::numeric amount from sales cross join lateral jsonb_array_elements(lines) l
    ), revenue as (
     select item,sum(round(100*amount*(1-coalesce(reduction,0)/coalesce(nullif(subtotal,0),0.01)))) cents
     from (select *,sum(amount) over(partition by id) subtotal from priced) p group by item
    ), movement as (
     select a.item,-sum(v.qty) units,-sum(100*v.qty*a.cost) cost from clinic.move v join sales s on s.id=v.sale
      join clinic.batch a on a.branch=b and a.id=v.batch where v.branch=b and v.qty<0
       and v.at>=clinic.midnight((x->>'from')::date) and v.at<clinic.midnight((x->>'to')::date+1) group by a.item)
    select coalesce(jsonb_agg(q),'[]') from (select * from movement left join revenue using(item)) q);
 end if;
 if not ((r='Cashier' and x->>'view'='pos') or (r in ('Admin','Pharmacist') and x->>'view'='inventory')) then
    return clinic.billing_before_performance(op,b,x,r,u,m);
 end if;
 select * into strict d from clinic.branch where id=b;
 can_sell:=clinic.seller(b,u);
 if r='Cashier' then
   res:=clinic.till_products(b,x,u)||jsonb_build_object('cashier_payment',true,
    'categories',(select jsonb_agg(distinct category) from clinic.item where branch=b and active),
    'shifts',(select coalesce(jsonb_agg(t),'[]') from clinic.shift t where branch=b and actor=u and closed is null),
    'approvals',clinic.ready(b,r))||(
    select jsonb_build_object('recent_items',coalesce(jsonb_agg(item order by last_seen desc,item),'[]'),
    'frequent_items',coalesce(jsonb_agg(item order by uses desc,item),'[]')) from (
       select l->>'item' item,max(s.at) last_seen,count(*) uses from clinic.sale s
       cross join lateral jsonb_array_elements(s.lines) l
       where s.branch=b and s.actor=u and s.reversed is null group by 1) z);
 else
   res:=jsonb_build_object('shifts','[]'::jsonb,'admin_stock',r='Admin' and m<>'Clinic','inventory_version',1,'aggregated',true,
     'items',(select coalesce(jsonb_agg(to_jsonb(i)||jsonb_build_object('stock',case when active then coalesce(qty,0) else 0 end) order by i.name),'[]')
       from clinic.item i left join (select item,sum(qty) qty from clinic.batch where branch=b and qty>0 and state='Available' and expiry>=clinic.day() group by item) a on i.id=a.item where i.branch=b),
     'batches',(select coalesce(jsonb_agg(t order by expiry),'[]') from clinic.batch t where branch=b),
     'suppliers',(select coalesce(jsonb_agg(t),'[]') from clinic.supplier t where branch=b),
     'orders',(select coalesce(jsonb_agg(t),'[]') from clinic.po t where branch=b),
     'approvals',case when can_sell then clinic.ready(b,'Cashier') else '[]'::jsonb end,
     -- The add-stock form needs only the latest received lot per item.
     'movements',(select coalesce(jsonb_agg(recent order by recent.at desc),'[]') from (
       select distinct on (a.item) v.at,v.batch,v.reason,v.reference from clinic.move v join clinic.batch a
       on a.branch=v.branch and a.id=v.batch where v.branch=b and v.reason='Received'
       and v.reference like 'GRN-%' and a.state='Available' order by a.item,v.at desc,v.batch) recent),
     'documents',(select coalesce(jsonb_agg(to_jsonb(doc) #- '{payload,attachment}' order by at desc),'[]') from clinic.inventory_document doc where branch=b),
     'changes','[]'::jsonb,
     'staff',(select coalesce(jsonb_object_agg(uid::text,label),'{}') from clinic.member where branch=b and role<>'Patient'));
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
    'journal','[]'::jsonb,'closed','[]'::jsonb,'sales','[]'::jsonb,
    'blocked',(select coalesce(jsonb_agg(number),'[]') from clinic.catalogue_hold),
    'reasons',(select coalesce(jsonb_object_agg(id,reasons),'{}') from (
     select i.id,array_agg(distinct case when a.state='Available' then 'Expired' else a.state end) reasons
     from clinic.item i join clinic.batch a on a.branch=b and a.item=i.id where i.branch=b and a.qty>0 and (a.state<>'Available' or a.expiry<clinic.day()) group by i.id) q));
end$$;
revoke all on function clinic.billing(text,uuid,jsonb,text,uuid,text),clinic.billing_before_performance(text,uuid,jsonb,text,uuid,text),
 clinic.midnight(date),clinic.system_health(),clinic.register_page(jsonb),clinic.till_products(uuid,jsonb,uuid),
 clinic.report(uuid,jsonb),clinic.report_legacy(uuid,jsonb),clinic.overview(uuid,jsonb,text) from public,anon,authenticated;
