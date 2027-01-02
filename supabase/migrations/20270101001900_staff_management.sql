-- Membership remains the access authority. Unclaimed invitations have no membership.
create sequence clinic.employee_number;
create function clinic.employee_code(b uuid,r text) returns text language sql volatile as $$
 select upper(left(slug,3))||'-'||case r when 'Admin' then 'ADM' when 'Doctor' then 'DOC'
 when 'Receptionist' then 'REC' when 'Pharmacist' then 'PHA' else 'CSH' end||'-'||lpad(n,greatest(6,length(n)),'0')
 from clinic.branch cross join (select nextval('clinic.employee_number')::text n) q where id=b
$$;
create table clinic.employee(
 id uuid primary key default gen_random_uuid(),
 branch uuid not null references clinic.branch,
 uid uuid references auth.users,
 code text not null unique,
 invite text, proposed_role text, proposed_name text,
 expires timestamptz,
 mobile text, profile jsonb not null default '{}',
 joined timestamptz default now(), creator uuid,
 removed boolean not null default false,
 unique(branch,uid), check ((uid is null)=(invite is not null))
);
alter table clinic.employee enable row level security;
revoke all on clinic.employee from public,anon,authenticated;
create unique index employee_open on clinic.employee(invite,branch) where uid is null and not removed;
create index employee_page on clinic.employee(branch,joined desc,id);
create index employee_history on clinic.event(branch,entity,at desc);
create index employee_rate on clinic.event(actor,at desc) where action in ('Invitation issued','Recovery requested');
insert into clinic.employee(branch,uid,code,joined)
 select branch,uid,clinic.employee_code(branch,role),null from clinic.member where role<>'Patient';

create function clinic.track_employee() returns trigger language plpgsql as $$
begin
 if new.role<>'Patient' and not exists(select from clinic.employee where branch=new.branch and uid=new.uid) then
   insert into clinic.employee(branch,uid,code,creator)
     values(new.branch,new.uid,clinic.employee_code(new.branch,new.role),auth.uid());
 end if;
 return new;
end$$;
create trigger track_employee after insert on clinic.member for each row execute function clinic.track_employee();

create function clinic.staff_directory(b uuid,x jsonb,owner_view boolean) returns jsonb language sql stable as $$
 with directory as (
 select e.id,e.branch,e.uid,e.joined,e.creator,e.mobile,e.code,d.name centre,e.expires,
   coalesce(m.role,e.proposed_role) role,coalesce(m.label,e.proposed_name) label,
   coalesce(a.email,e.invite) email,(to_jsonb(a)->>'last_sign_in_at') last_login,
   case when e.removed then 'Removed' when e.uid is null then 'Pending activation' when m.active then 'Active' else 'Suspended' end status,
   m.denied,m.take_payment
 from clinic.employee e join clinic.branch d on d.id=e.branch
 left join clinic.member m on m.branch=e.branch and m.uid=e.uid
 left join auth.users a on a.id=e.uid
 where (not e.removed or (x->>'filter'='Removed' and e.uid is not null)) and (e.branch=b or (owner_view and b is null))
   and (e.uid is null or m.role<>'Patient')
   and (not owner_view or coalesce(m.role,e.proposed_role)='Admin')
 ), matches as (
 select * from directory where (coalesce(x->>'filter','')='' or status=x->>'filter' or (x->>'filter'='Recently added' and joined>=now()-interval '7 days'))
   and (coalesce(x->>'role','')='' or role=x->>'role')
   and (coalesce(x->>'q','')='' or strpos(lower(concat_ws(' ',label,email,mobile,code,centre)),lower(left(x->>'q',120)))>0)
 ), page as (
 select * from matches order by joined desc nulls last,id limit least(100,greatest(1,coalesce((x->>'size')::int,25))) offset greatest(0,(x->>'start')::int)
 )
 select jsonb_build_object('rows',coalesce((select jsonb_agg(p order by joined desc nulls last,id) from page p),'[]'),
 'count',(select count(*) from matches),'total',count(*),'active',count(*) filter(where status='Active'),
 'pending',count(*) filter(where status='Pending activation'),'suspended',count(*) filter(where status='Suspended'),
 'centres',case when owner_view then (select jsonb_agg(jsonb_build_object('id',d.id,'name',d.name,'active',d.active,
 'vacant',not exists(select from clinic.member where branch=d.id and role='Admin' and active)) order by d.name)
 from clinic.branch d) end) from directory
$$;

create function clinic.employee_event(b uuid,u uuid,r text,k uuid,act text,changes text[] default '{}') returns void language sql as $$
 insert into clinic.event(branch,org,actor,role,entity,action,result,fields)
 select id,org,u,r,k,act,'ok',changes from clinic.branch where id=b
$$;

create function clinic.claim_staff(u uuid) returns jsonb language plpgsql as $$
declare e clinic.employee; mail text; reason text;
begin
 select lower(email) into mail from auth.users where id=u and email_confirmed_at is not null;
 if mail is null or exists(select from clinic.owner_account where uid=u) then return '{}'::jsonb; end if;
 for e in select p.* from clinic.employee p join clinic.branch d on d.id=p.branch
  where p.invite=mail and not p.removed and p.uid is null and p.expires>now() and d.active
  order by p.branch for update of p loop
   if exists(select from clinic.member where branch=e.branch and uid=u) then continue; end if;
   update clinic.employee set uid=u,invite=null,proposed_role=null,proposed_name=null,expires=null where id=e.id;
   insert into clinic.member(branch,uid,role,label) values(e.branch,u,e.proposed_role,e.proposed_name);
   perform clinic.employee_event(e.branch,u,e.proposed_role,u,'Invitation accepted',array[e.code]);
 end loop;
 if exists(select from clinic.member m join clinic.branch d on d.id=m.branch where uid=u and not d.active) then reason:='Centre disabled';
 elsif exists(select from clinic.member where uid=u and not active) then reason:='Access suspended';
 elsif exists(select from clinic.employee where invite=mail and not removed) then reason:='Invitation expired or centre disabled'; end if;
 return jsonb_build_object('reason',reason);
end$$;

alter function clinic.admin(text,uuid,jsonb,text,uuid) rename to admin_before_staff;
create function clinic.admin(op text,b uuid,x jsonb,r text,u uuid) returns jsonb language plpgsql as $$
declare
 action_name text:=x->>'action'; is_owner boolean:=r='Super Admin'; emp clinic.employee; existing clinic.member;
 target uuid; verified boolean; mail text:=lower(trim(x->>'email')); person text:=trim(x->>'label');
 job text:=x->>'role'; tel text:=nullif(regexp_replace(x->>'mobile','[ ()-]','','g'),'');
 extras jsonb; organisation uuid; delivery text; event_name text; assignment jsonb; branch_id uuid:=b; k uuid;
begin
 if op not in ('staff','appoint','create') then return clinic.admin_before_staff(op,b,x,r,u); end if;
 if op='staff' and action_name='claim' and b is null then return clinic.claim_staff(u); end if;
 perform clinic.require(is_owner or (r='Admin' and b is not null and op='staff'));
 if op='staff' and action_name='add' and x ? 'centres' then
   perform clinic.require(is_owner and b is null and job='Admin' and jsonb_typeof(x->'centres')='array');
   -- Process in a consistent order, sending one invitation after all assignments commit.
   for branch_id in select distinct value::uuid from jsonb_array_elements_text(x->'centres') order by 1 loop
     perform 1 from clinic.branch where id=branch_id for update;
     perform clinic.require(found);
     assignment:=clinic.admin('staff',branch_id,x-'centres',r,u);
   end loop;
   perform clinic.require(assignment is not null);
   return assignment;
 end if;
 if op='staff' and action_name is null and r='Admin' then
   target:=clinic.account(mail);
   perform clinic.require(not exists(select from clinic.employee p where p.branch=b and
     ((p.uid=target and p.removed) or (p.invite=mail and not p.removed))));
   return clinic.admin_before_staff(op,b,x,r,u);
 end if;
 if op='create' then
   perform clinic.require(is_owner and b is null);
   organisation:=(x->>'org')::uuid;
   if organisation is null then insert into clinic.org(name) values(x->>'name') returning id into organisation;end if;
   perform clinic.require(length(coalesce(x->>'logo',''))<90000 and (coalesce(x->>'logo','')='' or x->>'logo' like 'data:image/png;base64,%'),'Invalid logo');
   insert into clinic.branch(org,name,slug,district,mode,address,hours,lang,header,logo)
    values(organisation,x->>'name',x->>'slug',x->>'district',x->>'mode',x->>'address',x->>'hours',x->>'lang',x->>'header',x->>'logo') returning id into branch_id;
   action_name:='add';job:='Admin';person:=coalesce(person,'Centre admin');
 elsif op='appoint' then
   perform clinic.require(is_owner); action_name:='add';job:='Admin';
 end if;
 if action_name='directory' then return clinic.staff_directory(branch_id,x,is_owner); end if;
 perform clinic.require(branch_id is not null);
 if action_name in ('add','edit') then
   perform clinic.require((is_owner and job='Admin') or (not is_owner and job in ('Doctor','Pharmacist','Cashier','Receptionist')));
   perform clinic.require(length(person) between 1 and 100,'Enter a name');
   if tel like '07%' then tel:='+94'||substr(tel,2); end if;
   perform clinic.require(tel is null or tel ~ '^[+]947[0-9]{8}$','Enter a Sri Lankan mobile number');
   extras:=jsonb_strip_nulls(jsonb_build_object('department',left(x->>'department',100),'designation',left(x->>'designation',100),
     'address',left(x->>'address',300),'registration',left(x->>'registration',100),'notes',left(x->>'notes',500),'photo',nullif(x->>'photo','')));
   perform clinic.require(not (extras ? 'photo') or (length(extras->>'photo')<32000 and extras->>'photo' ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$'),'Check photo');
 end if;
 if action_name='add' then
   perform clinic.require(length(mail)<=254 and mail ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$','Enter a valid email');
   select id,email_confirmed_at is not null into target,verified from auth.users where lower(email)=mail;
   perform clinic.require(target is null or (target<>u and not exists(select from clinic.owner_account where uid=target)),'Choose a different staff email');
   perform clinic.require(not exists(select from clinic.member m where m.branch=branch_id and m.uid=target)
      and not exists(select from clinic.employee p where p.branch=branch_id and p.invite=mail and not p.removed),'Already assigned or invited. Check the directory.');
   insert into clinic.employee(branch,uid,code,invite,proposed_name,proposed_role,expires,mobile,profile,creator)
     values(branch_id,case when verified then target end,clinic.employee_code(branch_id,job),
       case when verified then null else mail end,case when verified then null else person end,case when verified then null else job end,
       case when verified then null else now()+interval '7 days' end,tel,extras,u) returning * into emp;
   if verified then
     insert into clinic.member(branch,uid,label,role) values(branch_id,target,person,job);
   else delivery:='invite'; end if;
   event_name:=case when is_owner then 'Administrator added' else 'Staff added' end;
 else
   select * into emp from clinic.employee p where p.branch=branch_id and p.id=(x->>'id')::uuid and (not removed or (action_name in ('restore','profile') and p.uid is not null)) for update;
   perform clinic.require(found);
   select * into existing from clinic.member m where m.branch=branch_id and m.uid=emp.uid;
   perform clinic.require((is_owner and coalesce(existing.role,emp.proposed_role)='Admin') or
     (not is_owner and coalesce(existing.role,emp.proposed_role) in ('Doctor','Pharmacist','Cashier','Receptionist')));
   if action_name='profile' then
     return jsonb_build_object('profile',emp.profile,'creator',(select label from clinic.member where uid=emp.creator and branch=branch_id),
       'history',coalesce((select jsonb_agg(logs) from (select at,action,result from clinic.event where branch=branch_id and
       (entity=emp.id or (emp.uid is not null and (actor=emp.uid or entity=emp.uid))) order by at desc limit 30) logs),'[]'));
   end if;
   if action_name='edit' then
     update clinic.employee set profile=extras,mobile=tel,proposed_name=case when uid is null then person end,
       proposed_role=case when uid is null then job end where id=emp.id;
     update clinic.member set label=person,role=job,denied=case when role=job then denied else '{}' end,
       take_payment=(role=job and take_payment) where branch=branch_id and uid=emp.uid;
     event_name:=case when job<>coalesce(existing.role,emp.proposed_role) then 'Role changed' else 'Profile updated' end;
   elsif action_name='resend' and emp.uid is null then
     mail:=emp.invite;
     update clinic.employee set expires=now()+interval '7 days' where id=emp.id;
     if exists(select from auth.users where lower(email)=mail and email_confirmed_at is not null) then
       delivery:='signin';
     else delivery:='invite'; end if;
     event_name:='Invitation renewed';
   elsif action_name='recover' and existing.active then
     select email into mail from auth.users where id=emp.uid and email_confirmed_at is not null;
     perform clinic.require(mail is not null);
     delivery:='recover';event_name:='Recovery requested';
   elsif action_name in ('remove','suspend','restore') then
     perform clinic.require(emp.uid is not null or action_name='remove');
     if existing.role='Admin' and existing.active and action_name<>'restore' then
       perform clinic.require(exists(select from clinic.member where branch=branch_id and role='Admin' and active and uid<>emp.uid),
         'Add another active administrator first.');
     end if;
     update clinic.member set active=(action_name='restore') where branch=branch_id and uid=emp.uid;
     if action_name='restore' then update clinic.employee set removed=false where id=emp.id;end if;
     if action_name='remove' then
       update clinic.employee set removed=true where id=emp.id;
     end if;
     event_name:=case action_name when 'restore' then 'Access restored' when 'remove' then 'Access removed' else 'Access suspended' end;
   else raise exception 'Access denied'; end if;
 end if;
 k:=coalesce(emp.uid,emp.id);
 if delivery in ('invite','recover') then
   perform pg_advisory_xact_lock(hashtextextended(u::text,19));
   perform clinic.require((select count(*) from clinic.event where actor=u and at>now()-interval '1 minute' and at<statement_timestamp()
    and action in ('Invitation issued','Recovery requested'))<12,'Please wait a minute before sending more invitations.');
   perform clinic.require(not exists(select from clinic.event where branch=branch_id and entity=k and action in ('Invitation issued','Recovery requested')
     and at>now()-interval '30 seconds'),'Please wait before resending.');
   if delivery='invite' then perform clinic.employee_event(branch_id,u,r,k,'Invitation issued',array[emp.code]);end if;
 end if;
 perform clinic.employee_event(branch_id,u,r,k,event_name,array_remove(array[emp.code,existing.role,job],null));
 return jsonb_build_object('id',case when op='create' then branch_id else k end,'code',emp.code,'delivery',delivery,
 'recipient',case when delivery in ('recover','invite') then mail end);
end$$;
revoke all on function clinic.employee_code(uuid,text),clinic.track_employee(),clinic.staff_directory(uuid,jsonb,boolean),
 clinic.employee_event(uuid,uuid,text,uuid,text,text[]),clinic.claim_staff(uuid),
 clinic.admin(text,uuid,jsonb,text,uuid),clinic.admin_before_staff(text,uuid,jsonb,text,uuid) from public,anon,authenticated;
