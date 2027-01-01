create function clinic.same_patient(b uuid,k uuid) returns void language plpgsql as $$
begin
 perform clinic.require((select count(distinct v.person) from clinic.fill f join clinic.rx a on a.branch=f.branch and a.id=f.rx join clinic.visit v on v.branch=a.branch and v.id=a.visit where f.branch=b and f.sale=k)=1,'Separate patient transactions');
end$$;
create function public.waiting_room(slug text) returns jsonb language sql stable security definer set search_path=pg_catalog,clinic as $$
 select coalesce(jsonb_agg(v.token order by v.token),'[]') from branch d join visit v on v.branch=d.id
 where d.slug=$1 and d.active and clinic.day(v.at)=clinic.day() and v.status='In consultation'
$$;
revoke all on function public.waiting_room(text) from public;
grant execute on function public.waiting_room(text) to anon,authenticated;
