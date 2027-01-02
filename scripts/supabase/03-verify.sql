-- Read-only. Run in the project's SQL Editor. All results should be true.
select
  (select count(*)=1 from clinic.owner_account o join auth.users u on o.uid=u.id
    where u.email_confirmed_at is not null) as verified_owner,
  exists(select from storage.buckets where id='clinic-private' and public=false) as private_bucket,
  not exists(select from pg_tables where schemaname='clinic' and not rowsecurity) as all_tables_rls,
  not has_schema_privilege('anon','clinic','usage')
    and not has_schema_privilege('authenticated','clinic','usage') as private_schema,
  has_function_privilege('authenticated','public.clinic_rpc(text,uuid,jsonb)','execute')
    and not has_function_privilege('anon','public.clinic_rpc(text,uuid,jsonb)','execute') as gateway_restricted,
  has_function_privilege('anon','public.centre_info(text,text)','execute')
    and has_function_privilege('anon','public.waiting_room(text)','execute') as public_endpoints,
  not has_function_privilege('authenticated','public.phone_gate(text,uuid,uuid,uuid,text,text,text,integer)','execute')
    and not has_function_privilege('anon','public.phone_gate(text,uuid,uuid,uuid,text,text,text,integer)','execute')
    and has_function_privilege('service_role','public.phone_gate(text,uuid,uuid,uuid,text,text,text,integer)','execute') as phone_server_only;
