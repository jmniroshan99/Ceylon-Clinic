-- Read-only. Run after 18-audit-performance.sql. All six columns should be true.
with routines(name) as (values
 ('clinic.monitor_kind(text)'),
 ('clinic.monitor_reads()'),
 ('clinic.monitor_activity(uuid[],boolean,timestamptz,timestamptz,jsonb)'),
 ('clinic.monitor_staff(uuid[],timestamptz,timestamptz,jsonb)'),
 ('clinic.monitor_summary(uuid[],date,date)'),
 ('clinic.admin_before_monitor(text,uuid,jsonb,text,uuid)'),
 ('clinic.admin(text,uuid,jsonb,text,uuid)')
), installed as (select to_regprocedure(name) id from routines)
select
 (select count(id)=7 from installed) as functions_installed,
 (select count(id)=7 and bool_and(not has_function_privilege('authenticated',id,'execute')
    and not has_function_privilege('anon',id,'execute')) from installed) as helpers_private,
 (select count(*)=2 and bool_and(relrowsecurity
    and not has_table_privilege('authenticated',oid,'select,insert,update,delete')
    and not has_table_privilege('anon',oid,'select,insert,update,delete'))
    from pg_class where relnamespace='clinic'::regnamespace and relname in ('monitor_review','monitor_policy')) as tables_private,
 (select count(*)=4 from pg_index i join pg_class c on c.oid=i.indexrelid
    where c.relnamespace='clinic'::regnamespace and c.relname in ('monitor_review_scope','monitor_event_page','monitor_reads','monitor_request')
    and i.indisvalid and i.indisready) as indexes_ready,
 exists(select from pg_trigger where tgrelid='clinic.event'::regclass and tgname='monitor_reads'
    and tgenabled in ('O','A') and tgfoid=to_regprocedure('clinic.monitor_reads()')) as event_trigger,
 has_function_privilege('authenticated','public.clinic_rpc(text,uuid,jsonb)','execute')
    and not has_function_privilege('anon','public.clinic_rpc(text,uuid,jsonb)','execute') as gateway_restricted;
