create table clinic.challenge(id uuid primary key,uid uuid,branch uuid,recipient text,network text,digest text,at timestamptz default clock_timestamp(),tries int default 0,used boolean default false);
create index on clinic.challenge(at);
create function public.phone_gate(action text,u uuid,b uuid,k uuid,recipient text,network text,digest text,cap int) returns boolean
language plpgsql security definer set search_path=pg_catalog,clinic as $$
declare ok boolean:=false;d uuid;o uuid;c clinic.challenge;
begin
 perform pg_advisory_xact_lock(8604921);
 select org into o from branch where id=b and active for share;
 select p.id into d from person p join member m on p.branch=m.branch and p.account=m.uid where p.branch=b and m.uid=u and m.active and m.role='Patient' and p.phone=$5 and not p.verified for update of p;
 if d is not null and o is not null and action='request' and cap>0 and
 (select count(*) from challenge)<cap and
 not exists(select from challenge q where q.at>now()-interval '60 seconds' and (q.uid=u or q.recipient=$5)) and
 (select count(*) filter(where q.uid=u)<5 and count(*) filter(where q.recipient=$5)<5 and count(*) filter(where q.network=$6)<15 and count(*) filter(where q.branch=b)<30 and count(*)<60 from challenge q where q.at>now()-interval '1 hour') then
 update challenge set used=true where uid=u and branch=b;
 insert into challenge(id,uid,branch,recipient,network,digest) values(k,u,b,$5,$6,$7);
 ok:=true;
 elsif d is not null and o is not null and action in ('check','cancel') then
 select * into c from challenge q where q.id=k and q.uid=u and q.branch=b and q.recipient=$5 and not q.used and q.tries<5 and q.at>clock_timestamp()-interval '5 minutes' for update;
 if found then
 ok:=action='check' and c.digest=$7;
 update challenge set tries=tries+1,used=ok or action='cancel' or tries>=4 where id=k;
 if ok then update person set verified=true where branch=b and id=d;end if;
 end if;
 end if;
 insert into event(actor,role,org,branch,action,entity,request,result) values(u,'Patient',o,b,case when action='request' then 'otp_request' else 'otp_check' end,d,gen_random_uuid(),case when ok then 'ok' else 'failed' end);
 return ok;
end$$;
revoke all on function public.phone_gate(text,uuid,uuid,uuid,text,text,text,int) from public,anon,authenticated;
grant execute on function public.phone_gate(text,uuid,uuid,uuid,text,text,text,int) to service_role;
