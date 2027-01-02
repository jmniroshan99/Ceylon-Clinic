-- Keep the audited gateway, the branch lock and the original refund accounting.
alter table clinic.sale add column refund_rejections jsonb not null default '[]'::jsonb;
alter function clinic.billing(text,uuid,jsonb,text,uuid,text) rename to billing_before_cashier_history;

create function clinic.billing(op text,b uuid,x jsonb,r text,u uuid,m text)
returns jsonb language plpgsql as $$
declare
 result jsonb;
 page_size int;
 ordering jsonb;
 target uuid:=(x->>'id')::uuid;
begin
 if op='stock' and r='Cashier' then
   if x ? 'receipts' then
     perform clinic.require(x->>'receipts'='page' and not coalesce((x->>'report')::boolean,false),'Access denied');
     page_size:=least(100,greatest(1,coalesce((x->>'size')::int,10)));
     result:=clinic.receipts(b,x-'analytics',r,u);
     return (result-'today'-'charts'-'staff'-'count') || jsonb_build_object('hasMore',
        (result->>'count')::bigint > (greatest(0,(x->>'page')::int)::bigint+1)*page_size);
   end if;

   -- The POS needs product ordering, not a second copy of the cashier's sales ledger.
   result:=clinic.billing_before_cashier_history(op,b,x,r,u,m);
   select jsonb_build_object('recent_items',coalesce(jsonb_agg(item order by last_seen desc,item),'[]'),
     'frequent_items',coalesce(jsonb_agg(item order by uses desc,item),'[]')) into ordering from (
       select l->>'item' item,max(s.at) last_seen,count(*) uses from clinic.sale s
       cross join lateral jsonb_array_elements(s.lines) l
       where s.branch=b and s.actor=u and s.reversed is null group by 1
     ) z;
   return (result-'inventory_sales') || ordering || '{"sales":[],"journal":[],"closed":[]}'::jsonb;
 end if;

 -- Require both branch permissions, including when called without the UI.
 if op='reverse' or (op='decide_cash' and (x->>'kind'='Full refund' or exists(
    select from clinic.journal where branch=b and id=target and kind='Partial refund'
 ))) then
   perform clinic.require(r='Admin' and exists(select from clinic.member where branch=b and uid=u and active
     and role='Admin' and not (denied && array['Approve','Refund'])),'Access denied');
   if op='decide_cash' and x->>'kind'='Full refund' then
     -- Declining a request never posts a reversal or a movement. Retain its history.
     perform clinic.require(x->'accept'='false'::jsonb);
     update clinic.sale set requested=false,refund_reason=null,requested_at=null,
       refund_rejections=refund_rejections||jsonb_build_object('at',now(),'by',u,'reason',refund_reason,'requested_at',requested_at)
       where branch=b and id=target and actor<>u and requested and reversed is null
       and requested_at is not distinct from (x->>'requested_at')::timestamptz;
     perform clinic.require(found,'Check previous adjustments');
     return jsonb_build_object('id',target);
   end if;
   if op='reverse' and x?'requested_at' then
     perform clinic.require(exists(select from clinic.sale where branch=b and id=target and requested
       and requested_at is not distinct from (x->>'requested_at')::timestamptz),'Check previous adjustments');
   end if;
 end if;
 return clinic.billing_before_cashier_history(op,b,x,r,u,m);
end$$;
revoke all on function clinic.billing(text,uuid,jsonb,text,uuid,text),
 clinic.billing_before_cashier_history(text,uuid,jsonb,text,uuid,text) from public,anon,authenticated;
