do $$declare t text;begin
 for t in select tablename from pg_tables where schemaname='clinic' loop execute format('alter table clinic.%I enable row level security',t);end loop;
end$$;
revoke all on all tables in schema clinic from public,authenticated,anon;
revoke all on all functions in schema clinic from public,authenticated,anon;
create function public.clinic_rpc(op text,b uuid default null,x jsonb default '{}') returns jsonb language plpgsql security definer set search_path=pg_catalog,clinic as $$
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
  outcome:=jsonb_build_object('owner',r is not null and r='Super Admin','uid',u,'branches',(select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'org',d.org,'name',d.name,'slug',d.slug,'role',e.role,'label',e.label,'mode',d.mode,'header',d.header,'tax',d.tax,'discount',d.discount,'warning',d.warning) order by d.name),'[]') from member e join branch d on e.branch=d.id where e.uid=u and e.active and d.active));
 elsif op='logout' then outcome:='{}';
 elsif op in ('audit','create','status','site','staff','appoint','settings') then
  outcome:=clinic.admin(op,b,x,r,u);
  if op='create' then b:=(outcome->>'id')::uuid; select org into o from branch where id=b; end if;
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
 values(u,r,o,b,case when op in ('session','logout','audit','create','status','site','staff','appoint','settings','overview','print','export','care','register','link','schedule','book','visit','sign','release','approve','handover','profile','search','stock','receive','shift','close','checkout','refund','reverse','adjust','transfer','order','supplier','service','report','recall') then op else 'unknown' end,target,req,case when err is null then 'ok' else 'failed' end,coalesce(err,case when op='status' then x->>'reason' end),
 array(select key from jsonb_object_keys(case when jsonb_typeof(x)='object' then x else '{}' end) key where key in ('active','hours','role','name','price','qty','notes','patient','doctor','phone','branch','status','tax','discount','items','lines','mode','header','warning','address','summary','dose')));
 return jsonb_build_object('data',case when err is null then outcome end,'error',err,'request',req);
end$$;
revoke all on function public.clinic_rpc(text,uuid,jsonb) from public,anon;
grant execute on function public.clinic_rpc(text,uuid,jsonb) to authenticated;
