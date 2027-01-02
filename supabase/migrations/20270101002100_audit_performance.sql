-- Incremental upgrade after 17-staff-usernames.sql. No historical events are edited.
do $monitor$
begin
 perform pg_advisory_xact_lock(20270101002100);
 if to_regprocedure('clinic.admin_before_usernames(text,uuid,jsonb,text,uuid)') is null then raise exception 'Run 17-staff-usernames.sql first'; end if;
 if to_regprocedure('clinic.admin_before_monitor(text,uuid,jsonb,text,uuid)') is null then

create table clinic.monitor_policy (
 branch uuid primary key references clinic.branch,
 failures int not null check(failures between 1 and 10000),
 decline int not null check(decline between 1 and 100),
 refunds int not null check(refunds between 1 and 100),
 discount int not null check(discount between 1 and 100),
 hours int not null check(hours between 1 and 168),
 variance numeric not null check(variance between 0 and 100000000),
 adjustment int not null check(adjustment between 1 and 10000000)
);
create table clinic.monitor_review (
 id uuid primary key default gen_random_uuid(), branch uuid not null references clinic.branch,
 kind text not null, start_on date not null, end_on date not null,
 actor uuid not null, at timestamptz not null default clock_timestamp(),
 decision text not null check(decision in ('Acknowledged','Resolved','Reopened')),
 note text not null check(length(note) between 1 and 300)
);
alter table clinic.monitor_review enable row level security;
alter table clinic.monitor_policy enable row level security;
revoke all on clinic.monitor_review,clinic.monitor_policy from public,anon,authenticated;
create index monitor_review_scope on clinic.monitor_review(branch,start_on,end_on,at desc);
alter table clinic.event add column stock_delta jsonb;
create index monitor_event_page on clinic.event(at desc,id desc);
create index monitor_reads on clinic.event(actor,action,branch,at desc) where result='ok' and action in ('session','overview','audit');
create index monitor_request on clinic.event(request) where request is not null;

create function clinic.monitor_kind(a text) returns text language sql immutable as $$
 select case
 when a in ('session','overview','audit','staff','search','stock','care','platform_stock','billing_policy','sales','report','visit_details','invoice_file') then 'System'
 when a in ('checkout','hold_bill','cancel_bill','print') then 'Sales'
 when a in ('refund','reverse') then 'Refunds'
 when a in ('shift','close','cash_entry','decide_cash','credit_limit','new_buyer') then 'Payments'
 when a in ('receive','product','approve_order','approve_document','reverse_grn','order','document','transfer','recall','supplier','adjust','catalogue','service','request_item','finish_request') then 'Inventory'
 when a in ('logout','permissions','status','site','Recovery requested','unknown','Alert reviewed','Thresholds changed') then 'Security'
 when a in ('register','schedule','visit','sign','visit_details','link','profile','release','approve','handover','book') then 'Clinic'
 when a in ('create','settings','till_settings','export','plan') then 'Administration'
 else 'Staff' end
$$;
-- Coalesce repeated successful reads only. Failures and writes always survive.
create function clinic.monitor_reads() returns trigger language plpgsql as $$
begin
 if new.action in ('receive','adjust') then
   select jsonb_build_object('item_no',i.item_no,'qty',v.qty,'before_qty',v.before_qty,'after_qty',v.after_qty) into new.stock_delta
   from clinic.move v join clinic.batch a on a.branch=v.branch and a.id=v.batch join clinic.item i on i.id=a.item and i.branch=a.branch
   where v.branch=new.branch and v.batch=new.entity and v.actor=new.actor and v.at=now() and v.sale is null limit 1;
   return new;
 end if;
 if new.action='checkout' then
   if new.entity is not null and exists(select from clinic.event where branch=new.branch and entity=new.entity and actor=new.actor and action='checkout' and result='ok') then return null; end if;
   return new;
 end if;
 if exists(select from clinic.event where actor=new.actor and action=new.action and result='ok'
    and branch is not distinct from new.branch and role is not distinct from new.role
    and at>new.at-interval '15 minutes') then return null; end if;
 return new;
end$$;
create trigger monitor_reads before insert on clinic.event for each row
 when(new.result='ok' and new.action in ('session','overview','audit','receive','adjust','checkout')) execute function clinic.monitor_reads();

create function clinic.monitor_activity(ids uuid[],include_platform boolean,lo timestamptz,hi timestamptz,x jsonb)
 returns jsonb language sql stable as $$
 with page as materialized (
 select e.* from clinic.event e
 where (e.branch=any(ids) or (include_platform and e.branch is null))
 and e.at>=lo and e.at<hi
 and (e.at,e.id)<(coalesce((x#>>'{cursor,at}')::timestamptz,'infinity'),coalesce((x#>>'{cursor,id}')::bigint,9223372036854775807))
 and (nullif(x->>'request','') is null or e.request=(x->>'request')::uuid)
 and (nullif(x->>'actor','') is null or e.actor=(x->>'actor')::uuid)
 and (nullif(x->>'result','') is null or e.result=x->>'result')
 and (nullif(x->>'action','') is null or strpos(lower(e.action),lower(left(x->>'action',80)))>0)
 and case coalesce(x->>'kind','Business')
   when 'All' then true when 'Business' then e.result='failed' or clinic.monitor_kind(e.action)<>'System'
   when 'Failed' then e.result='failed'
   when 'Refunds' then e.action in ('refund','reverse') or exists(select from clinic.journal j where j.branch=e.branch and j.id=e.entity and j.kind='Partial refund')
   else clinic.monitor_kind(e.action)=x->>'kind' end
 order by at desc,id desc limit least(101,greatest(2,coalesce((x->>'limit')::int,25)+1))
 ), detail as (
 select p.id::text id,p.at,p.branch,p.action,p.result,p.role,
 case when p.role<>'Patient' then p.actor end actor,p.request,m.label employee,emp.code,
 case when p.result='failed' then case when p.reason in ('Access denied','MFA required','Invalid request','Duplicate or already booked') then p.reason else 'Operation rejected' end
 when p.action='status' then p.reason end reason,
 array(select k from unnest(p.fields) k where k in ('qty','price','role','pay','active','tax','hours','amount','status','discount','denied','methods','kind')) changes,
 case when j.kind='Partial refund' then 'Refunds' else clinic.monitor_kind(p.action) end category,
 s.num invoice,coalesce(j.amount,s.total) amount,j.kind operation,
 case when j.id is not null then case when j.decided is null then 'Pending' when j.accepted then 'Approved' else 'Rejected' end
 when p.action='refund' and s.id is not null then case when s.reversed is not null then 'Approved' when s.requested then 'Pending' else 'Closed' end end approval,
 case when s.id is not null and j.id is null then concat_ws(' + ',case when s.cash>0 then 'Cash' end,case when s.other>0 then s.method end,case when s.credit>0 then 'Credit' end) end payment,
 p.stock_delta
 from page p
 left join clinic.member m on m.branch=p.branch and m.uid=p.actor and m.role<>'Patient' and p.role<>'Patient'
 left join clinic.employee emp on emp.branch=m.branch and emp.uid=m.uid
 left join clinic.journal j on p.action in ('cash_entry','decide_cash') and p.result='ok' and j.branch=p.branch and j.id=p.entity
 left join clinic.sale s on s.branch=p.branch and s.id=coalesce(j.sale,p.entity) and p.result='ok' and (p.action in ('checkout','refund','reverse') or j.sale is not null)

 )
 select coalesce(jsonb_agg(detail order by at desc,id::bigint desc),'[]') from detail
$$;
create function clinic.monitor_summary(ids uuid[],f date,t date) returns jsonb language sql stable as $$
 with bounds as (
 select clinic.midnight(f) lo,clinic.midnight(t+1) hi,clinic.midnight(f-(t-f+1)) prev
 ), flow as materialized (
 select s.branch,s.at,s.total billed,0::numeric refunded,s.reduction discount,1 bills from clinic.sale s,bounds
 where s.branch=any(ids) and s.at>=prev and s.at<hi
 union all select s.branch,s.reversed,0,s.total,0,0 from clinic.sale s,bounds
 where s.branch=any(ids) and s.reversed>=prev and s.reversed<hi
 union all select j.branch,j.decided,0,j.amount,0,0 from clinic.journal j,bounds
 where j.branch=any(ids) and j.kind='Partial refund' and j.accepted and j.decided>=prev and j.decided<hi
 ), sales as (
 select branch,sum(bills) filter(where at>=lo) bills,sum(billed) filter(where at>=lo) gross,
 sum(refunded) filter(where at>=lo) refunds,count(*) filter(where at>=lo and bills=0) returned,
 sum(billed-refunded) filter(where at<lo) previous,sum(discount) filter(where at>=lo) discount
 from flow,bounds group by branch
 ), tenders as (
 select kind,sum(amount) amount from (
 select v.kind,v.amount from clinic.sale s cross join bounds cross join lateral
 (values ('Cash',s.cash),(coalesce(s.method,'Other'),s.other),('Credit',s.credit)) v(kind,amount)
 where branch=any(ids) and s.at>=lo and s.at<hi and v.amount>0
 ) a group by kind
 ), stock as (
 select branch,count(*) items,sum(qty) units,count(*) filter(where qty<=reorder) low,count(*) filter(where qty=0) empty_stock,
 sum(cost) purchase,sum(retail) retail,sum(expired) expired,sum(d30) d30,sum(d60) d60,sum(d90) d90
 from (select i.branch,i.id,i.reorder,coalesce(sum(a.qty) filter(where a.expiry>=clinic.day()),0) qty,
 sum(a.qty*a.cost) filter(where a.expiry>=clinic.day()) cost,sum(a.qty*i.price) filter(where a.expiry>=clinic.day()) retail,
 count(*) filter(where a.expiry<clinic.day()) expired,
 count(*) filter(where a.expiry between clinic.day() and clinic.day()+30) d30,
 count(*) filter(where a.expiry between clinic.day() and clinic.day()+60) d60,
 count(*) filter(where a.expiry between clinic.day() and clinic.day()+90) d90
 from clinic.item i left join clinic.batch a on a.branch=i.branch and a.item=i.id and a.qty>0 and a.state='Available'
 where i.branch=any(ids) and i.active and not i.service group by i.branch,i.id) a group by branch
 ), moves as (
 select v.branch,sum(v.qty) filter(where v.reason='Received') received,
 sum(abs(v.qty)) filter(where v.reason ilike 'transfer %') transferred,
 sum(abs(v.qty)) filter(where v.reason ilike 'Return %') supplier_returns,
 sum(abs(v.qty)) filter(where v.reason ilike '%damag%') damaged,
 count(*) filter(where v.reason ~* '^(adjust|count)') adjustments,
 max(abs(v.qty)) filter(where v.reason ~* '^(adjust|count)') adjustment
 from clinic.move v,bounds where v.branch=any(ids) and v.at>=lo and v.at<hi group by v.branch
 ), people as (
 select branch,count(*) staff,count(*) filter(where active) enabled,
 string_agg(label,', ' order by label) filter(where active and role='Admin') admins
 from clinic.member where branch=any(ids) and role<>'Patient' group by branch
 ), activity as materialized (
 select branch,actor,at,result,action,role,reason from clinic.event,bounds
 where branch=any(ids) and at>=lo and at<hi
 ), workers as (
 select branch,count(distinct actor) working,max(at) last_activity from (
   select branch,actor,at from activity
   where result='ok' and role not in ('Patient','Super Admin') and clinic.monitor_kind(action)<>'System'
   union all select branch,actor,at from clinic.sale,bounds where branch=any(ids) and at>=lo and at<hi
 ) actions group by branch
 ), logs as (
 select branch,count(*) filter(where result='failed') failures,
 count(*) filter(where result='failed' and reason='Access denied') denied,
 count(*) filter(where result='failed' and action='checkout' and reason ilike '%expir%') expiry_attempts,
 count(*) filter(where result='ok' and action='register') registrations
 from activity group by branch
 ), selected_shifts as materialized (
 select sh.branch,sh.id,sh.opened,sh.closed,sh.counted,sh.float from clinic.shift sh,bounds
 where sh.branch=any(ids) and (closed is null or closed>=lo and closed<hi)
 ), till as (
 select sh.branch,sh.id,sh.opened,sh.closed,sh.counted-sh.float-coalesce(j.amount,0)-coalesce(s.cash,0) difference
 from selected_shifts sh
 left join (select j.branch,j.shift,sum(case when j.kind='Collection' then j.amount else -j.amount end) amount
   from clinic.journal j join selected_shifts z on z.branch=j.branch and z.id=j.shift where j.accepted group by 1,2) j
   on j.branch=sh.branch and j.shift=sh.id
 left join (select s.branch,s.shift,sum(s.cash) cash from clinic.sale s join selected_shifts z on z.branch=s.branch and z.id=s.shift
   where s.reversed is null group by 1,2) s on s.branch=sh.branch and s.shift=sh.id
 ), shifts as (
 select branch,max(extract(epoch from (now()-opened))/3600) filter(where closed is null) open_hours,
 sum(difference) filter(where closed is not null) variance,max(abs(difference)) filter(where closed is not null) discrepancy
 from till group by branch
 ), credits as (
 select s.branch,sum(s.credit-coalesce(j.paid,0)) outstanding from clinic.sale s
 left join (select branch,sale,sum(amount) paid from clinic.journal
   where branch=any(ids) and kind='Collection' and accepted group by 1,2) j on j.branch=s.branch and j.sale=s.id
 where s.branch=any(ids) and s.credit>0 and s.reversed is null group by s.branch
 ), decisions as (
 select branch,sum(amount) filter(where kind='Expense' and accepted and decided>=lo and decided<hi) expenses,
 sum(amount) filter(where kind='Collection' and accepted and decided>=lo and decided<hi) collected,
 count(*) filter(where kind='Partial refund' and decided is null) pending
 from clinic.journal,bounds where branch=any(ids) group by branch
 ), visits as (
 select v.branch,count(*) visits,count(*) filter(where v.status='Completed') completed,count(*) filter(where v.status='Cancelled') cancelled,
 count(distinct person) filter(where v.status='Completed' and exists(select from clinic.visit old where old.branch=v.branch and old.person=v.person and old.status='Completed' and old.at<lo)) returning_patients
 from clinic.visit v,bounds where v.branch=any(ids) and v.at>=lo and v.at<hi group by v.branch
 ), lines as materialized (
 select s.branch,s.id,s.reversed,s.tax,(l->>'item')::uuid item,(l->>'qty')::int qty,(l->>'price')::numeric price,
 i.name,i.service from clinic.sale s cross join bounds cross join lateral jsonb_array_elements(s.lines) l
 left join clinic.item i on i.branch=s.branch and i.id=(l->>'item')::uuid
 where s.branch=any(ids) and s.at>=lo and s.at<hi
 ), costs as (
 select l.branch,sum(l.qty*l.price) filter(where l.service) services,
 case when bool_and(l.service is false and l.qty=units and cost is not null) then sum(cost) end cogs
 from lines l left join (select v.branch,v.sale,a.item,-sum(v.qty) units,-sum(a.cost*v.qty) cost
 from clinic.move v join clinic.batch a on a.branch=v.branch and a.id=v.batch cross join bounds
 where v.branch=any(ids) and v.sale is not null and v.qty<0 and v.at>=lo and v.at<hi group by 1,2,3) mv
 on l.id=mv.sale and l.branch=mv.branch and l.item=mv.item group by l.branch
 ), branches as (
 select d.id,d.name,d.district,d.mode,d.active,o.name organisation,
 case when cardinality(ids)=1 then d.logo end logo,p.admins,p.staff,p.enabled,w.working,w.last_activity,l.failures,l.denied,l.expiry_attempts,l.registrations,
 s.bills,s.gross,s.refunds,s.returned,s.discount,s.previous,coalesce(s.gross,0)-coalesce(s.refunds,0) net,
 (select count(*) from clinic.sale where branch=d.id and requested and reversed is null)+coalesce(j.pending,0) pending,
 j.expenses,j.collected,c.outstanding,h.open_hours,h.variance,h.discrepancy,
 st.items,st.units,st.low,st.empty_stock,st.purchase,st.retail,st.expired,st.d30,st.d60,st.d90,
 m.received,m.transferred,m.supplier_returns,m.damaged,m.adjustments,m.adjustment,
 v.visits,v.completed,v.cancelled,v.returning_patients,k.services,
 case when coalesce(s.refunds,0)=0 then k.cogs end cogs,
 case when coalesce(s.refunds,0)=0 then s.gross-k.cogs-(select coalesce(sum(tax),0) from clinic.sale,bounds where branch=d.id and at>=lo and at<hi) end profit,
 coalesce(to_jsonb(pol)-'branch','{"failures":5,"decline":25,"refunds":10,"discount":15,"hours":12,"variance":100,"adjustment":100}') policy
 from clinic.branch d join clinic.org o on d.org=o.id left join people p on d.id=p.branch left join sales s on d.id=s.branch
 left join workers w on w.branch=d.id left join logs l on l.branch=d.id left join shifts h on h.branch=d.id left join credits c on c.branch=d.id
 left join decisions j on j.branch=d.id left join stock st on st.branch=d.id left join visits v on v.branch=d.id
 left join moves m on m.branch=d.id left join costs k on k.branch=d.id left join clinic.monitor_policy pol on pol.branch=d.id where d.id=any(ids)
 )
 select jsonb_build_object('centres',coalesce((select jsonb_agg(branches order by name) from branches),'[]'),
 'payments',coalesce((select jsonb_object_agg(kind,amount) from tenders),'{}'),
 'daily',coalesce((select jsonb_agg(g order by dt) from (select clinic.day(at) dt,sum(billed-refunded) net,sum(refunded) refunds from flow group by 1) g),'[]'),
 'hours',coalesce((select jsonb_object_agg(hr,n) from (select extract(hour from at at time zone 'Asia/Colombo') hr,count(*) n from flow,bounds where at>=lo and bills>0 group by 1) q),'{}'),
 'products',coalesce((select jsonb_agg(q) from (select name,sum(qty) units from lines where service=false group by name order by units desc,name limit 10) q),'[]'),
 'slow',coalesce((select jsonb_agg(q) from (select i.name,coalesce(sum(l.qty),0) units from clinic.item i left join lines l on i.branch=l.branch and i.id=l.item where i.branch=any(ids) and i.active and not i.service group by i.name order by units,i.name limit 10) q),'[]'))
$$;
create function clinic.monitor_staff(ids uuid[],lo timestamptz,hi timestamptz,x jsonb) returns jsonb language sql stable as $$
 with employees as (
 select m.branch,m.uid,d.name centre,m.role,m.label employee,e.code,m.active,
 (to_jsonb(a)->>'last_sign_in_at')::timestamptz last_login
 from clinic.member m join clinic.branch d on d.id=m.branch left join clinic.employee e on e.branch=m.branch and e.uid=m.uid
 left join auth.users a on a.id=m.uid
 where m.branch=any(ids) and m.role<>'Patient' and (coalesce(x->>'q','')='' or strpos(lower(concat_ws(' ',m.label,e.code,m.role)),lower(x->>'q'))>0)
 ), pg as (
 select * from employees order by centre,employee,uid,branch limit 50 offset greatest(0,(x->>'start')::int)
 ), bills as (
 select branch,actor uid,max(at) last_sale,count(*) bills,sum(total) gross,sum(reduction) discount,round(avg(total),2) average
 from clinic.sale where branch=any(ids) and at>=lo and at<hi group by 1,2
 ), activity as (
 select branch,actor uid,max(at) filter(where result='ok' and clinic.monitor_kind(action)<>'System') last_event,
 count(*) filter(where result='failed') failures,count(*) filter(where result='ok' and action='cancel_bill') cancelled,
 count(*) filter(where result='ok' and action='receive') received,
 count(*) filter(where result='ok' and action in ('approve','approve_order','approve_document','reverse')) approvals,
 count(*) filter(where result='ok' and (action='refund' or (action='cash_entry' and exists(select from clinic.journal j where j.branch=e.branch and j.id=e.entity and j.kind='Partial refund')))) requests
 from clinic.event e where branch=any(ids) and at>=lo and at<hi group by 1,2
 ), shifts as (
 select branch,actor uid,min(opened) opened,max(closed) closed,count(*) shifts,
 round(sum(extract(epoch from (least(closed,hi)-greatest(opened,lo)))/3600) filter(where closed is not null),2) duration
 from clinic.shift where branch=any(ids) and opened<hi and (closed>lo or closed is null) group by 1,2
 ), doctors as (
 select branch,doctor uid,count(*) consultations from clinic.visit where branch=any(ids) and at>=lo and at<hi and status='Completed' group by 1,2
 ), details as (select *,greatest(last_sale,last_event) last_activity from pg left join bills using(branch,uid) left join activity using(branch,uid) left join shifts using(branch,uid) left join doctors using(branch,uid))
 select jsonb_build_object('count',(select count(*) from employees),'rows',coalesce(jsonb_agg(to_jsonb(details)-'uid'-'last_sale'-'last_event' order by centre,employee,uid,branch),'[]')) from details
$$;
alter function clinic.admin(text,uuid,jsonb,text,uuid) rename to admin_before_monitor;
create function clinic.admin(op text,b uuid,x jsonb,r text,u uuid) returns jsonb language plpgsql as $$
declare v text:=x->>'view'; ids uuid[]; f date; t date; rec uuid; k text:=x->>'kind'; p jsonb:=x->'policy'; org_id uuid;
begin
 if op<>'audit' or v is null then return clinic.admin_before_monitor(op,b,x,r,u); end if;
 perform clinic.require(r='Super Admin' or (r='Admin' and b is not null));
 if v='scope' then
   return (select jsonb_build_object('version',1,'sites',coalesce(jsonb_agg(jsonb_build_object(
     'id',d.id,'name',d.name,'district',d.district,'organisation',o.name,'mode',d.mode,'active',d.active) order by d.name,d.id),'[]'))
    from clinic.branch d join clinic.org o on d.org=o.id where b is null or d.id=b);
 end if;
 f:=(x->>'from')::date;t:=(x->>'to')::date;
 perform clinic.require(f<=t and t-f<=365,'Check date range');
 select array_agg(id) into ids from clinic.branch where (b is null or id=b)
   and (not x?'sites' or x->'sites' ? id::text);
 perform clinic.require(ids is not null and (not x?'sites' or jsonb_array_length(x->'sites')=cardinality(ids)));
 if v='summary' then return clinic.monitor_summary(ids,f,t);
 elsif v='activity' then return clinic.monitor_activity(ids,b is null and not x?'sites',clinic.midnight(f),clinic.midnight(t+1),x);
 elsif v='workers' then return clinic.monitor_staff(ids,clinic.midnight(f),clinic.midnight(t+1),x);
 elsif v='reviews' then
   return (select coalesce(jsonb_agg(s),'[]') from (
    select h.branch,h.at,h.kind,h.decision,h.note,coalesce(m.label,'Platform') reviewer
    from clinic.monitor_review h left join clinic.member m on m.branch=h.branch and m.uid=h.actor
    where h.branch=any(ids) and h.start_on=f and h.end_on=t order by h.at desc limit 500) s);
 end if;
 perform clinic.require(b is not null and cardinality(ids)=1);
 select org into org_id from clinic.branch where id=b;
 if v='resolve' then
   perform clinic.require(k in ('failures','denied','expiry_attempts','decline','refunds','discount','hours','variance','adjustment','inactive','pending','low','expired','due','admin'));
   insert into clinic.monitor_review(branch,actor,start_on,end_on,kind,decision,note)
    values(b,u,f,t,k,x->>'decision',trim(x->>'note')) returning id into rec;
 elsif v='policy' then
   insert into clinic.monitor_policy values(b,(p->>'failures')::int,(p->>'decline')::int,(p->>'refunds')::int,
    (p->>'discount')::int,(p->>'hours')::int,(p->>'variance')::numeric,(p->>'adjustment')::int)
   on conflict(branch) do update set failures=excluded.failures,decline=excluded.decline,refunds=excluded.refunds,
    discount=excluded.discount,hours=excluded.hours,variance=excluded.variance,adjustment=excluded.adjustment;
   rec:=b;
 else raise exception 'Access denied'; end if;
 insert into clinic.event(actor,role,branch,org,entity,action,result)
 values(u,r,b,org_id,rec,case when v='policy' then 'Thresholds changed' else 'Alert reviewed' end,'ok');
 return jsonb_build_object('id',rec);
end$$;
revoke all on function clinic.monitor_kind(text),clinic.monitor_reads(),clinic.monitor_activity(uuid[],boolean,timestamptz,timestamptz,jsonb),
 clinic.monitor_staff(uuid[],timestamptz,timestamptz,jsonb),clinic.monitor_summary(uuid[],date,date),
 clinic.admin(text,uuid,jsonb,text,uuid),clinic.admin_before_monitor(text,uuid,jsonb,text,uuid) from public,anon,authenticated;
 end if;
end $monitor$;
select to_regprocedure('clinic.monitor_summary(uuid[],date,date)') is not null as audit_performance_installed;
