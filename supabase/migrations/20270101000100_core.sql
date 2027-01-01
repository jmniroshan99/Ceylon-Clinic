create schema clinic;
revoke all on schema clinic from public,anon,authenticated;
alter default privileges in schema clinic revoke execute on functions from public;
create table clinic.owner_account(singleton boolean primary key default true check(singleton),uid uuid unique not null references auth.users);
create table clinic.org(id uuid primary key default gen_random_uuid(),name text not null check(length(trim(name)) between 2 and 100));
create table clinic.branch(
 id uuid primary key default gen_random_uuid(),org uuid not null references clinic.org,
 name text not null check(length(trim(name)) between 2 and 100),slug text unique not null check(slug ~ '^[a-z0-9-]{2,60}$'),
 district text not null,mode text not null check(mode in ('Combined','Clinic','Pharmacy')),
 address text,hours text,lang text default 'en',header text,logo text,active boolean not null default true,
 discount numeric(5,2) not null default 0 check(discount between 0 and 100),tax numeric(5,2) not null default 0 check(tax between 0 and 100),
 warning int default 60 check(warning in (30,60,90)),next_number int default 1);
create table clinic.site(host text primary key check(host ~ '^[a-z0-9.-]+$'),branch uuid references clinic.branch not null,enabled boolean not null default true,version text,seen timestamptz);
create table clinic.member(branch uuid references clinic.branch,uid uuid references auth.users,role text not null check(role in ('Admin','Doctor','Pharmacist','Cashier','Receptionist','Patient')),label text not null,active boolean not null default true,primary key(branch,uid));
create table clinic.event(id bigint generated always as identity primary key,at timestamptz not null default clock_timestamp(),
 actor uuid,role text,org uuid,branch uuid,action text not null,entity uuid,request uuid,result text,reason text,fields text[]);
create index on clinic.event(branch,at desc);
create function clinic.day(t timestamptz default now()) returns date language sql stable as $$select (t at time zone 'Asia/Colombo')::date$$;
create function clinic.require(ok boolean,msg text default 'Access denied') returns void language plpgsql as $$begin if ok is not true then raise exception using message=msg; end if; end$$;
create function clinic.account(mail text) returns uuid language plpgsql as $$
declare u uuid;
begin
 select id into u from auth.users where lower(email)=lower(trim(mail)) and email_confirmed_at is not null;
 perform clinic.require(u is not null and not exists(select from clinic.owner_account where uid=u),'A verified non-owner account is required');
 return u;
end$$;
create function clinic.admin(op text,b uuid,x jsonb,r text,u uuid) returns jsonb language plpgsql as $$
declare o uuid; target uuid; a uuid; v text;
begin
 if op='create' and r='Super Admin' then
  a:=clinic.account(x->>'email'); o:=(x->>'org')::uuid;
  if o is null then insert into clinic.org(name) values(x->>'name') returning id into o; end if;
  perform clinic.require(length(coalesce(x->>'logo',''))<90000 and (coalesce(x->>'logo','')='' or x->>'logo' like 'data:image/png;base64,%'),'Invalid logo');
  insert into clinic.branch(org,name,slug,district,mode,address,hours,lang,header,logo)
   values(o,x->>'name',x->>'slug',x->>'district',x->>'mode',x->>'address',x->>'hours',x->>'lang',x->>'header',x->>'logo') returning id into target;
  insert into clinic.member values(target,a,'Admin',coalesce(x->>'label','Centre admin'));
  return jsonb_build_object('id',target);
 elsif op='status' and r='Super Admin' then
  perform clinic.require(length(trim(x->>'reason'))>=3 and x->>'reason' in ('Maintenance','Owner request','Security review','Restored'),'Choose a reason');
  update clinic.branch set active=(x->>'active')::boolean where id=b;
 elsif op='site' and r='Super Admin' then
  insert into clinic.site(host,branch,enabled) values(lower(x->>'host'),b,(x->>'enabled')::boolean)
   on conflict(host) do update set enabled=excluded.enabled where site.branch=b;
  perform clinic.require(found,'Hostname already assigned');
 elsif op='appoint' and r='Super Admin' then
  a:=clinic.account(x->>'email');
  insert into clinic.member values(b,a,'Admin',x->>'label') on conflict(branch,uid) do update set active=true where member.role='Admin';
  perform clinic.require(found,'Role conflict');
 elsif op='staff' and r='Admin' then
  v:=x->>'role';a:=clinic.account(x->>'email');
  perform clinic.require(v in ('Doctor','Pharmacist','Receptionist','Cashier') and a<>u);
  insert into clinic.member values(b,a,v,x->>'label',(x->>'active')::boolean)
   on conflict(branch,uid) do update set active=excluded.active,role=excluded.role,label=excluded.label where member.role not in ('Admin','Patient');
  perform clinic.require(found);
 elsif op='settings' and r='Admin' then
  update clinic.branch set discount=(x->>'discount')::numeric,tax=(x->>'tax')::numeric,warning=(x->>'warning')::int,header=x->>'header',hours=x->>'hours' where id=b;
 elsif op='audit' and r in ('Admin','Super Admin') then
  return (select coalesce(jsonb_agg(q),'[]') from (select * from clinic.event where
    (branch=b or (r='Super Admin' and b is null))
    and (nullif(x->>'action','') is null or action ilike '%'||(x->>'action')||'%')
    and (nullif(x->>'actor','') is null or actor::text like (x->>'actor')||'%')
    and (nullif(x->>'request','') is null or request::text like (x->>'request')||'%')
    and (nullif(x->>'result','') is null or result=x->>'result')
    and clinic.day(at) between coalesce(nullif(x->>'from','')::date,'-infinity') and coalesce(nullif(x->>'to','')::date,'infinity')
    order by id desc limit 250) q);
 else raise exception 'Access denied'; end if;
 return '{}'::jsonb;
end$$;
create function public.centre_info(slug text,hostname text) returns jsonb language sql stable security definer set search_path=pg_catalog,clinic as $$
 select jsonb_build_object('name',b.name,'slug',b.slug,'hours',b.hours,'address',b.address,'mode',b.mode,'lang',b.lang,'logo',b.logo)
 from branch b where b.active and (case when hostname in (select host from site) then
 exists(select from site s where s.host=hostname and s.enabled and s.branch=b.id and ($1='' or $1=b.slug))
 else b.slug=$1 end) limit 1
$$;
revoke all on function public.centre_info(text,text) from public;
grant execute on function public.centre_info(text,text) to anon,authenticated;
insert into storage.buckets(id,name,public) values('clinic-private','clinic-private',false);
create policy clinic_objects_closed on storage.objects as restrictive for all to anon,authenticated using(bucket_id<>'clinic-private') with check(bucket_id<>'clinic-private');
