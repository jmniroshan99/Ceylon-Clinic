create function clinic.overview(b uuid,x jsonb,r text) returns jsonb language sql stable as $$
with dates as (select coalesce(nullif(x->>'from','')::date,clinic.day()) f,coalesce(nullif(x->>'to','')::date,clinic.day()) t),
summary as (select d.*,o.name as organisation,
(select count(*) from clinic.member where branch=d.id and active and role<>'Patient') staff,
(select count(*) from clinic.sale where branch=d.id and clinic.day(at) between f and t) sales,
(select coalesce(sum(total) filter(where clinic.day(at) between f and t),0)-coalesce(sum(total) filter(where clinic.day(reversed) between f and t),0) from clinic.sale where branch=d.id) net,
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
 (select coalesce(sum(total),0) from clinic.sale where (branch=b or b is null) and clinic.day(reversed)=dt)) order by dt) from (select t-n as dt from dates,generate_series(0,13) n) d),
'team',case when r='Admin' then (select jsonb_agg(m) from clinic.member m where branch=b and role<>'Patient') end)
$$;
create function clinic.report(b uuid,x jsonb) returns jsonb language sql stable as $$
with dates as (select (x->>'from')::date f,(x->>'to')::date t)
select jsonb_build_object(
'Shifts',(select jsonb_agg(q) from (select s.opened,s.closed,s.actor,s.float,s.counted,s.float+coalesce(sum(p.cash) filter(where p.reversed is null),0) expected,s.counted-s.float-coalesce(sum(p.cash) filter(where p.reversed is null),0) variance from clinic.shift s left join clinic.sale p on p.branch=s.branch and p.shift=s.id cross join dates where s.branch=b and clinic.day(s.opened) between f and t group by s.branch,s.id) q),
'Payments',(select jsonb_agg(q) from (select num,at,method,cash,other,total,reversed from clinic.sale,dates where branch=b and (clinic.day(at) between f and t or clinic.day(reversed) between f and t) order by at desc) q),
'Stock movements',(select jsonb_agg(q) from (select v.at,i.name,a.lot,v.qty,v.reason,v.sale from clinic.move v join clinic.batch a on a.branch=v.branch and a.id=v.batch join clinic.item i on i.branch=a.branch and i.id=a.item cross join dates where v.branch=b and clinic.day(v.at) between f and t order by v.at desc) q),
'Inventory',(select jsonb_agg(q) from (select i.name,a.lot,a.qty,a.cost,a.qty*a.cost as value,a.expiry,a.state,clinic.available(b,i.id)<=i.reorder as low from clinic.batch a join clinic.item i on i.branch=a.branch and i.id=a.item where a.branch=b) q),
'Purchases',(select jsonb_agg(q) from (select p.at,s.name,p.description,p.received from clinic.po p join clinic.supplier s on s.branch=p.branch and s.id=p.supplier cross join dates where p.branch=b and clinic.day(p.at) between f and t) q),
'Appointments',(select jsonb_agg(q) from (select clinic.day(at),status,count(*) from clinic.visit,dates where branch=b and clinic.day(at) between f and t group by 1,2) q),
'Dispensing',(select jsonb_agg(q) from (select clinic.day(a.at),i.name,sum(a.qty) approved,sum(a.qty) filter(where handed is not null) dispensed from clinic.fill a join clinic.item i on a.branch=i.branch and a.item=i.id cross join dates where a.branch=b and clinic.day(a.at) between f and t group by 1,2) q))
$$;
