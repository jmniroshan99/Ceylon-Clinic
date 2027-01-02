-- Receipt reads stay inside the existing audited gateway (membership, MFA, View and branch lock).
alter table clinic.journal add column quantities jsonb;
alter table clinic.sale add column refund_reason text, add column requested_at timestamptz;
create index if not exists receipt_actor_time on clinic.sale(branch,actor,at desc);
create index if not exists receipt_branch_time on clinic.sale(branch,at desc);
create index if not exists receipt_shift on clinic.sale(branch,shift);
create index if not exists journal_shift on clinic.journal(branch,shift);
create index if not exists receipt_fill on clinic.fill(branch,sale);

-- A shift uses the original sale's cash and only accepted drawer movements.
create function clinic.shift_totals(b uuid,u uuid,admin boolean,ids uuid[] default null)
returns jsonb language sql stable as $$
 select coalesce(jsonb_agg(q order by opened desc),'[]') from (
 select h.id,h.actor,h.opened,h.closed,h.float,h.counted,
 coalesce(s.till,0) as sales,coalesce(s.refunds,0)+coalesce(j.refunds,0) as refunds,
 coalesce(j.received,0) as received,coalesce(j.withdrawals,0) as withdrawals,
 coalesce(j.expenses,0) as expenses,j.pending,
 h.float+coalesce(s.till,0)-coalesce(s.refunds,0)+clinic.drawer(b,h.id) as expected
 from clinic.shift h
 cross join lateral (select sum(cash) till,sum(cash) filter(where reversed is not null) refunds
   from clinic.sale where branch=b and shift=h.id) s
 cross join lateral (select sum(amount) filter(where accepted and kind='Collection') received,
 sum(amount) filter(where accepted and kind='Expense') expenses,
 sum(amount) filter(where accepted and kind='Withdrawal') withdrawals,
 sum(amount) filter(where accepted and kind='Partial refund') refunds,
 count(*) filter(where accepted is null) pending from clinic.journal where branch=b and shift=h.id) j
 where h.branch=b and (admin or h.actor=u)
 and (case when ids is null then h.closed is null or h.closed>now()-interval '30 days' else h.id=any(ids) end)
 ) q
$$;

create function clinic.receipts(b uuid,x jsonb,r text,u uuid) returns jsonb language plpgsql stable as $$
declare
 admin boolean:=r='Admin'; today date:=clinic.day(); search text:=lower(left(trim(x->>'q'),120));
 size int:=least(100,greatest(1,coalesce((x->>'size')::int,10)));
 start_at int:=greatest(0,(x->>'page')::int)*size;
 sorting text:=x->>'sort'; asc_order boolean:=coalesce((x->>'asc')::boolean,false);
 method_filter text:=x->>'payment'; state_filter text:=x->>'state';
 report boolean:=coalesce((x->>'report')::boolean,false);
begin
 perform clinic.require(admin or clinic.seller(b,u),'Access denied');
 if report then
   perform clinic.require(admin and exists(select from clinic.member where branch=b and uid=u and not ('Export'=any(denied))),'Access denied');
 end if;
 if x->>'receipts'='journal' then
   return jsonb_build_object('reconciliation',clinic.shift_totals(b,u,admin),
    'journal',(select coalesce(jsonb_agg(to_jsonb(j)||jsonb_build_object('num',s.num) order by j.at desc),'[]')
      from clinic.journal j left join clinic.sale s on s.branch=b and s.id=j.sale
      where j.branch=b and (admin or j.actor=u)),
    'shifts',(select coalesce(jsonb_agg(h),'[]') from clinic.shift h where h.branch=b and actor=u and closed is null),
    'staff',(select coalesce(jsonb_object_agg(uid,label),'{}') from clinic.member where branch=b and (admin or uid=u)),
    'methods',(select pay_methods from clinic.branch where id=b),
    'buyers',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'label',c.label,'cap',c.credit_limit,'debt',clinic.debt(b,c.id)) order by c.label),'[]')
      from clinic.buyer c where branch=b and admin));
 end if;
 return (
 with visible as not materialized (
  select s.*,m.label as staff_name from clinic.sale s left join clinic.member m on m.branch=b and m.uid=s.actor
   where s.branch=b and (admin or s.actor=u)
 ), recent as (
  select * from visible where at >= (today-1)::timestamp at time zone 'Asia/Colombo'
 ), movements as (
  select j.* from clinic.journal j where j.branch=b and (admin or j.actor=u)
  and j.kind in ('Collection','Partial refund') and j.accepted and j.decided >= (today-1)::timestamp at time zone 'Asia/Colombo'
 ), daily as (
  select d,
   (select count(*) from recent where clinic.day(at)=d) receipts,
   (select coalesce(sum(total),0) from recent where clinic.day(at)=d) gross,
   (select coalesce(sum(total),0) from visible where reversed is not null and clinic.day(reversed)=d)
    +(select coalesce(sum(amount),0) from movements where kind='Partial refund' and clinic.day(decided)=d) refunds
  from (values(today),(today-1)) days(d)
 ), tenders as (
  select method,sum(amount) amount from (
   select v.* from recent s cross join lateral (values('Cash',s.cash),(s.method,s.other)) v(method,amount)
    where clinic.day(s.at)=today and v.amount>0
   union all select v.method,-v.amount from visible s cross join lateral (values('Cash',s.cash),(s.method,s.other)) v(method,amount)
    where s.reversed is not null and clinic.day(s.reversed)=today and v.amount>0
   union all select 'Cash',case when kind='Collection' then amount else -amount end from movements where clinic.day(decided)=today
  ) z group by method
 ), candidates as (
  select s.*,coalesce(j.returned,0) as returned,s.credit-coalesce(j.paid,0) as balance,
   coalesce(j.waiting,false) as waiting,
   case when s.cash>0 and (s.other>0 or s.credit>0) then 'Split payment' else s.method end as payment
  from visible s
  cross join lateral (select sum(amount) filter(where kind='Partial refund' and accepted) returned,
   sum(amount) filter(where kind='Collection' and accepted) paid,
   bool_or(kind='Partial refund' and accepted is null) waiting
   from clinic.journal where branch=b and sale=s.id) j
  where (nullif(x->>'from','') is null or s.at>= (x->>'from')::date::timestamp at time zone 'Asia/Colombo')
   and (nullif(x->>'to','') is null or s.at< ((x->>'to')::date+1)::timestamp at time zone 'Asia/Colombo')
   and (nullif(x->>'seller','') is null or s.actor=nullif(x->>'seller','')::uuid)
   and (coalesce(search,'')='' or strpos(lower(concat_ws(' ',s.num,s.receipt_info->>'invoice',s.receipt_info->>'customer',s.receipt_info->>'cashier',s.staff_name)),search)>0
    or exists(select from jsonb_array_elements(s.lines) l left join clinic.item i on i.branch=b and i.id=(l->>'item')::uuid
     where strpos(lower(concat_ws(' ',l->>'name',l->>'number',i.item_no,i.barcode,i.generic)),search)>0))
   and (coalesce(method_filter,'')='' or method_filter=s.method or (method_filter='Cash' and s.cash>0)
    or (method_filter='Card' and s.method in ('Credit card','Debit card'))
    or (method_filter='Split payment' and s.cash>0 and (s.other>0 or s.credit>0)))
 ), classified as (
  select c.*,case when reversed is not null then case when requested then 'Refunded' else 'Reversed' end
    when requested or waiting then 'Refund requested' when returned>0 then 'Partially refunded'
    when balance>0 and balance=total then 'Pending' when balance>0 then 'Partially paid' else 'Paid' end as status,
   case when reversed is not null then total else returned end as refunded
  from candidates c
 ), matched as materialized (
  select * from classified where coalesce(state_filter,'')='' or status=state_filter or (state_filter='Reversed' and reversed is not null)
 ), page_rows as (
  select * from matched order by
   case when sorting='total' then total end * (case when asc_order then 1 else -1 end),
   case when sorting='num' then num end * (case when asc_order then 1 else -1 end),
   case when asc_order then at end asc,at desc,num desc limit size offset start_at
 ), points as (
  select clinic.day(at) d,extract(hour from at at time zone 'Asia/Colombo') h,
   total-refunded net,refunded,coalesce(receipt_info->>'cashier',staff_name) cashier,lines,other,method,cash+credit-balance-returned collected
   from matched where reversed is null
 )
 select case when report then jsonb_build_object(
   'rows',(select coalesce(jsonb_agg(jsonb_build_object('invoice',receipt_info->>'invoice','num',num,'at',at,'method',method,'status',status,
    'cash',case when reversed is null then cash+credit-balance-returned else 0 end,'other',case when reversed is null then other else 0 end,
    'balance',case when reversed is null then balance else 0 end,'total',total,'refund',refunded) order by at desc),'[]') from matched),
   'shifts',case when x->>'kind'='Shift report' then clinic.shift_totals(b,u,admin,array(select distinct shift from matched)) end)
 else jsonb_build_object('receipts_version',1,'count',(select count(*) from matched),
   'sales',(select coalesce(jsonb_agg(to_jsonb(p)||jsonb_build_object(
     'receipt_info',coalesce(p.receipt_info,jsonb_build_object('cashier',p.staff_name)),
     'history',(select coalesce(jsonb_agg(j order by j.at),'[]') from clinic.journal j where j.branch=b and j.sale=p.id and (admin or j.actor=u)),
     'handover',(select case when count(*)>0 and bool_and(handed is not null) and count(*)>=
       (select count(*) from jsonb_array_elements(p.lines) l where l->>'reserved'='true' or l->>'approval' is not null)
       then 'Handed over' when count(*)>0 or exists(select from jsonb_array_elements(p.lines) l where l->>'reserved'='true') then 'Awaiting handover' end
       from clinic.fill f where f.branch=b and f.sale=p.id and p.reversed is null)
    )),'[]') from page_rows p),
   'staff',(select coalesce(jsonb_object_agg(uid,label),'{}') from clinic.member where branch=b and admin),
   'canSell',clinic.seller(b,u),'openShift',exists(select from clinic.shift where branch=b and actor=u and closed is null),
   'logo',(select logo from clinic.branch where id=b),
   'today',(select to_jsonb(daily)||jsonb_build_object('previous',(select gross-refunds from daily where d=today-1),
     'pending',(select count(*) from visible where requested and reversed is null)
        +(select count(*) from clinic.journal where branch=b and (admin or actor=u) and accepted is null and kind='Partial refund'),
     'tenders',(select coalesce(jsonb_object_agg(method,amount),'{}') from tenders)) from daily where d=today),
   'charts',case when x->>'analytics'='true' then jsonb_build_object(
    'daily',(select jsonb_object_agg(d,v) from (select d,sum(net) v from points group by d) z),
    'hourly',(select jsonb_object_agg(h,v) from (select h,sum(net) v from points group by h) z),
    'methods',(select jsonb_object_agg(k,v) from (select k,sum(a) v from points cross join lateral (values('Cash',collected),(method,other)) m(k,a) where a>0 group by k) z),
    'products',(select jsonb_object_agg(k,v) from (select l->>'name' k,sum((l->>'qty')::numeric) v from points cross join lateral jsonb_array_elements(lines) l group by 1 order by 2 desc limit 8) z),
    'staff',case when admin then (select jsonb_object_agg(k,v) from (select coalesce(cashier,'—') k,sum(net) v from points group by 1) z) end,
    'average',(select coalesce(round(avg(total),2),0) from matched),
    'refunds',(select coalesce(sum(refunded),0) from matched),
    'refundCount',(select count(*) from matched where refunded>0)) end)
 end);
end$$;

-- Cumulative proportional allocation in minor units includes line discounts and bill tax.
-- Never mix historic amount-only adjustments with item allocations.
alter function clinic.billing(text,uuid,jsonb,text,uuid,text) rename to billing_before_receipts;
create function clinic.billing(op text,b uuid,x jsonb,r text,u uuid,m text) returns jsonb language plpgsql as $$
declare
 rec clinic.sale; result jsonb; line jsonb; q jsonb:=x->'quantities'; idx int:=0; n int; prev int;
 weight numeric; base numeric; lo numeric:=0; cents numeric:=0; k uuid:=(x->>'id')::uuid;
begin
 if op='stock' and x?'receipts' then return clinic.receipts(b,x,r,u); end if;
 if op='cash_entry' and x->>'kind'='Partial refund' then
  if exists(select from clinic.journal where branch=b and actor=u and id=k) then return jsonb_build_object('id',k); end if;
  select * into strict rec from clinic.sale where branch=b and id=(x->>'sale')::uuid and actor=u for update;
  perform clinic.require(not exists(select from clinic.journal where branch=b and sale=rec.id and accepted is not false
    and (accepted is null or (quantities is null)<>(q is null))),'Check previous adjustments');
  if q is not null then
   perform clinic.require(jsonb_typeof(q)='array' and jsonb_array_length(q)=jsonb_array_length(rec.lines));
   base:=rec.total-coalesce(rec.tax,0);
   perform clinic.require(base>0);
   for line in select value from jsonb_array_elements(rec.lines) loop
    perform clinic.require(q->>idx ~ '^[0-9]+$','Invalid quantity');
    n:=(q->>idx)::int;
    select coalesce(sum((quantities->>idx)::int),0) into prev from clinic.journal where branch=b and sale=rec.id and accepted;
    perform clinic.require(n+prev<=(line->>'qty')::int,'Invalid quantity');
    weight:=(line->>'price')::numeric*(line->>'qty')::int-coalesce((line->>'discountAmount')::numeric,0);
    cents:=cents+round(100*rec.total*(lo*(line->>'qty')::int+weight*(prev+n))/(base*(line->>'qty')::int))
                -round(100*rec.total*(lo*(line->>'qty')::int+weight*prev)/(base*(line->>'qty')::int));
    lo:=lo+weight;idx:=idx+1;
   end loop;
   perform clinic.require(lo=base and cents=100*(x->>'amount')::numeric,'Check refund amount');
  end if;
 end if;
 result:=clinic.billing_before_receipts(op,b,x,r,u,m);
 if op='refund' then
   update clinic.sale set refund_reason=left(trim(x->>'reason'),120),requested_at=now() where branch=b and id=k;
 elsif op='cash_entry' and x->>'kind'='Partial refund' and q is not null then
   update clinic.journal set quantities=q where branch=b and id=k and actor=u;
 end if;
 return result;
end$$;
revoke all on function clinic.billing(text,uuid,jsonb,text,uuid,text),clinic.receipts(uuid,jsonb,text,uuid),
 clinic.shift_totals(uuid,uuid,boolean,uuid[]) from public,anon,authenticated;
