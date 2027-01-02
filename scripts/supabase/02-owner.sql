-- Run only as project owner in the SQL Editor. Replace the placeholder below
-- with the User UID copied from Authentication > Users for the verified owner.
-- Never supply a password, API key, project ref or branch administrator UID.
do $bootstrap$
declare
  owner_input text := 'REPLACE_WITH_OWNER_USER_UUID';
  owner_id uuid;
begin
  if trim(owner_input) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'No owner assigned. In Authentication > Users, copy the verified owner account User UID. Paste it between the quotes on line 6, then run the entire script.';
  end if;
  owner_id := trim(owner_input)::uuid;
  lock table clinic.owner_account, clinic.member in share row exclusive mode;
  if exists (select from clinic.owner_account) then
    raise exception 'A platform owner already exists. No changes made.';
  end if;
  if not exists (select from auth.users where id=owner_id and email_confirmed_at is not null) then
    raise exception 'Create and verify this Auth user first.';
  end if;
  if exists (select from clinic.member where uid=owner_id) then
    raise exception 'Use a separate account without a branch role.';
  end if;
  insert into clinic.owner_account(uid) values(owner_id);
  insert into clinic.event(role,action,entity,request,result)
  values('Database operator','owner_bootstrap',owner_id,gen_random_uuid(),'ok');
end $bootstrap$;
select 'Super Admin assigned. Enroll an authenticator on first sign-in.' as result;
