-- Apply once after staff management. Safe to rerun from the SQL editor.
do $usernames$
begin
 perform pg_advisory_xact_lock(20270101002000);
 if to_regprocedure('clinic.claim_staff(uuid)') is null then
   raise exception 'Run 16-staff-management.sql first';
 end if;
 if to_regprocedure('clinic.admin_before_usernames(text,uuid,jsonb,text,uuid)') is null then
   alter function clinic.admin(text,uuid,jsonb,text,uuid) rename to admin_before_usernames;
   create function clinic.admin(op text,b uuid,x jsonb,r text,u uuid) returns jsonb language plpgsql as $$
   declare
     handle text:=lower(trim(x->>'username'));
     home uuid:=b;
     site text;
     addr text;
     result jsonb;
     target uuid;
   begin
     if op='staff' and x->>'action'='add' and x->>'method'='temporary' then
       perform clinic.require(r in ('Super Admin','Admin') and not (x ? 'email'));
       perform clinic.require(handle ~ '^[a-z0-9]([a-z0-9._-]{0,30}[a-z0-9])?$'
         and strpos(handle,'..')=0 and handle !~ '^cc-[0-9a-f]{16}$','Check the username.');
       if x ? 'centres' then
         perform clinic.require(b is null and r='Super Admin' and x->>'role'='Admin'
           and jsonb_typeof(x->'centres')='array');
         home:=(x->'centres'->>0)::uuid;
       end if;
       select slug into site from clinic.branch where id=home;
       perform clinic.require(found and site ~ '^[a-z0-9][a-z0-9-]*[a-z0-9]$','Check the centre URL slug.');
       addr:=handle||'@'||site||'.staff.invalid';
       -- Never recycle an invite, including a removed one with an unexpired code.
       perform pg_advisory_xact_lock(hashtextextended(addr,20));
       perform clinic.require(not exists(select from auth.users where lower(email)=addr)
         and not exists(select from clinic.employee where invite=addr),
         'Username already used at this centre. Choose another.');
       for target in select distinct value::uuid from jsonb_array_elements_text(
         coalesce(x->'centres',jsonb_build_array(b))) order by 1 loop
         perform 1 from clinic.branch where id=target for update;
         perform clinic.require(found);
         result:=clinic.admin_before_usernames(op,target,(x-'centres')||jsonb_build_object('email',addr),r,u);
         perform clinic.require(result->>'delivery'='invite' and result->>'recipient'=addr);
       end loop;
       return result;
     end if;
     if op in ('staff','create','appoint') and lower(trim(x->>'email')) ~ '[@.]staff[.]invalid$' then
       raise exception 'Use the temporary password option for a staff login.';
     end if;
     result:=clinic.admin_before_usernames(op,b,x,r,u);
     if op='staff' and x->>'action'='directory' then
       result:=result||jsonb_build_object('usernames',true);
       if r='Super Admin' then
         result:=jsonb_set(result,'{centres}',coalesce((
           select jsonb_agg(c||jsonb_build_object('slug',d.slug) order by d.name)
           from jsonb_array_elements(nullif(result->'centres','null')) c
           join clinic.branch d on d.id=(c->>'id')::uuid),'[]'));
       end if;
     end if;
     return result;
   end$$;
   revoke all on function clinic.admin(text,uuid,jsonb,text,uuid),
     clinic.admin_before_usernames(text,uuid,jsonb,text,uuid) from public,anon,authenticated;
 end if;
end $usernames$;
select to_regprocedure('clinic.admin_before_usernames(text,uuid,jsonb,text,uuid)') is not null as staff_usernames_installed;
