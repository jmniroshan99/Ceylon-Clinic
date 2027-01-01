create table clinic.person(branch uuid references clinic.branch,id uuid default gen_random_uuid(),name text not null check(length(trim(name))>=2),phone text check(phone ~ '^\+947[0-9]{8}$'),verified boolean default false,account uuid,primary key(branch,id),unique(branch,account),foreign key(branch,account) references clinic.member);
create table clinic.schedule(branch uuid,doctor uuid,starts timestamptz not null,ends timestamptz not null check(ends>starts),primary key(branch,doctor,starts),foreign key(branch,doctor) references clinic.member);
create table clinic.visit(branch uuid,id uuid default gen_random_uuid(),person uuid not null,doctor uuid not null,at timestamptz not null,token int not null,status text default 'Waiting' check(status in ('Booked','Waiting','In consultation','Completed','Cancelled','No-show')),primary key(branch,id),foreign key(branch,doctor) references clinic.member,foreign key(branch,person) references clinic.person);
create unique index appointment on clinic.visit(branch,doctor,at) where status not in ('Cancelled','No-show');
create table clinic.note(branch uuid,visit uuid,allergies text,vitals text,notes text,followup date,summary text, released boolean default false,primary key(branch,visit),foreign key(branch,visit) references clinic.visit);
create table clinic.rx(branch uuid,id uuid default gen_random_uuid(),visit uuid not null,item uuid not null,qty int not null check(qty>0),dose text not null,route text not null,frequency text not null,duration text not null,instructions text not null,signed timestamptz default now(),doctor uuid not null,corrects uuid,primary key(branch,id),unique(branch,corrects),foreign key(branch,visit) references clinic.visit,foreign key(branch,item) references clinic.item,foreign key(branch,corrects) references clinic.rx);
create table clinic.fill(branch uuid,id uuid default gen_random_uuid(),rx uuid not null,item uuid not null,qty int not null check(qty>0),pharmacist uuid not null,at timestamptz default now(),sale uuid,handed timestamptz,primary key(branch,id),foreign key(branch,rx) references clinic.rx,foreign key(branch,item) references clinic.item,foreign key(branch,sale) references clinic.sale deferrable initially deferred);
create function clinic.ready(b uuid,r text) returns jsonb language sql stable as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',f.id,'qty',f.qty,'item',f.item,'token',v.token)),'[]') from clinic.fill f join clinic.rx p on p.branch=f.branch and p.id=f.rx join clinic.visit v on v.branch=p.branch and v.id=p.visit where f.branch=b and f.sale is null and r='Cashier'
$$;
create function clinic.pay_fill(b uuid,a uuid,i uuid,n int,k uuid) returns void language plpgsql as $$
begin
 update clinic.fill set sale=k where branch=b and id=a and item=i and qty=n and sale is null;
 perform clinic.require(found,'Pharmacist approval required');
end$$;
create function clinic.care(op text,b uuid,x jsonb,r text,u uuid) returns jsonb language plpgsql as $$
declare k uuid:=(x->>'id')::uuid; a uuid; d uuid; t timestamptz; z text; p uuid; n int; v clinic.visit; med clinic.rx; prior uuid; output jsonb;
begin
 select id into p from clinic.person where branch=b and account=u;
 if op='care' and r in ('Receptionist','Doctor','Patient','Pharmacist') then
  with visits as (select * from clinic.visit where branch=b and (r='Receptionist' or (r='Doctor' and doctor=u) or (r='Patient' and person=p) or (r='Pharmacist' and exists(select from clinic.rx where branch=b and visit=clinic.visit.id)))),
  people as (select * from clinic.person where branch=b and (id in (select person from visits) or (r='Patient' and id=p) or r='Receptionist')),
  scripts as (select a.*,i.name,i.strength,i.form, (select coalesce(sum(qty),0) from clinic.fill where branch=b and rx=a.id) allocated,exists(select from clinic.rx where branch=b and corrects=a.id) superseded from clinic.rx a join clinic.item i on i.branch=a.branch and i.id=a.item where a.branch=b and a.visit in (select id from visits) and (r in ('Doctor','Pharmacist') or (r='Patient' and exists(select from clinic.note where branch=b and visit=a.visit and released))))
  select jsonb_build_object(
  'people',(select coalesce(jsonb_agg(case when r='Pharmacist' then jsonb_build_object('name',q.name,'id',q.id) else to_jsonb(q)-'account'||jsonb_build_object('linked',q.account is not null) end order by name),'[]') from people q),
  'visits',(select coalesce(jsonb_agg(q order by at desc),'[]') from visits q),
  'doctors',(select coalesce(jsonb_agg(jsonb_build_object('id',uid,'name',label)),'[]') from clinic.member where branch=b and active and role='Doctor'),
  'slots',(select coalesce(jsonb_agg(q order by starts),'[]') from clinic.schedule q where branch=b and ends>now()),
  'notes',(select coalesce(jsonb_agg(case when r='Doctor' then to_jsonb(q) else jsonb_build_object('visit',visit,'summary',summary,'followup',followup) end),'[]') from clinic.note q where branch=b and visit in (select id from visits) and (r='Doctor' or (r='Patient' and released))),
  'rx',(select coalesce(jsonb_agg(q order by signed desc),'[]') from scripts q),
  'items',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'strength',strength,'form',form)),'[]') from clinic.item where branch=b and rx and r='Doctor'),
  'fills',(select coalesce(jsonb_agg(to_jsonb(q)||jsonb_build_object('reversed',exists(select from clinic.sale where branch=b and id=q.sale and reversed is not null))),'[]') from clinic.fill q where branch=b and rx in (select id from scripts) and r='Pharmacist'),
  'receipts',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'num',num,'total',total,'at',at,'reversed',reversed)),'[]') from clinic.sale s where s.branch=b and r='Patient' and exists(select from clinic.fill f where f.branch=b and f.sale=s.id and f.rx in (select id from scripts)) and not exists(select from clinic.fill f where f.branch=b and f.sale=s.id and f.rx not in (select id from scripts)))) into output;
  return output;
 elsif op='search' and r='Receptionist' then return '{}'::jsonb;
 elsif op='register' and r='Receptionist' then
  insert into clinic.person(branch,name,phone) values(b,x->>'name',nullif(x->>'phone','')) returning id into k;
 elsif op='profile' and r='Patient' then
  update clinic.challenge set used=true where branch=b and uid=u and recipient is distinct from nullif(x->>'phone','');
  update clinic.person set name=x->>'name',phone=nullif(x->>'phone',''),verified=verified and phone is not distinct from nullif(x->>'phone','') where branch=b and id=p;perform clinic.require(found);
 elsif op='link' and r='Receptionist' then
  perform clinic.require((x->>'checked')::boolean);a:=clinic.account(x->>'email');
  insert into clinic.member(branch,uid,role,label) select b,a,'Patient',name from clinic.person where branch=b and id=k and account is null;
  perform clinic.require(found);
  update clinic.person set account=a where branch=b and id=k;
 elsif op='schedule' and r='Doctor' then
  insert into clinic.schedule values(b,u,(x->>'starts')::timestamptz,(x->>'ends')::timestamptz);
 elsif op='book' and r in ('Receptionist','Patient') then
  if r='Receptionist' then p:=(x->>'person')::uuid;end if;
  d:=(x->>'doctor')::uuid;t:=(x->>'at')::timestamptz;
  perform clinic.require(exists(select from clinic.member where branch=b and uid=d and active and role='Doctor'));
  if t is null then perform clinic.require(r='Receptionist');t:=clock_timestamp();z:='Waiting';
  else perform clinic.require(t>now() and date_trunc('minute',t)=t and extract(minute from t)::int%15=0 and exists(select from clinic.schedule where branch=b and doctor=d and t>=starts and t+interval '15 minutes'<=ends),'Outside schedule');z:='Booked';end if;
  insert into clinic.visit(branch,person,doctor,at,token,status) select b,p,d,t,count(*)+1,z from clinic.visit where branch=b and clinic.day(at)=clinic.day(t) returning id into k;
 elsif op='visit' then
  select * into strict v from clinic.visit where branch=b and id=k;
  z:=x->>'status';
  perform clinic.require((r='Receptionist' and v.status in ('Waiting','Booked') and z in ('Cancelled','Waiting','No-show')) or (r='Patient' and v.person=p and v.status='Booked' and z='Cancelled') or (r='Doctor' and v.doctor=u and v.status='Waiting' and z='In consultation'));
  update clinic.visit set status=z where branch=b and id=k;
 elsif op in ('sign','release') and r='Doctor' then
  select * into strict v from clinic.visit where branch=b and id=k and doctor=u;
  if op='release' then
   perform clinic.require(v.status='In consultation');
   insert into clinic.note values(b,k,x->>'allergies',x->>'vitals',x->>'notes',nullif(x->>'followup','')::date,x->>'summary',true);
   update clinic.visit set status='Completed' where branch=b and id=k;
  else
   prior:=nullif(x->>'corrects','')::uuid;
   perform clinic.require(v.status='In consultation' or (v.status='Completed' and prior is not null));
   if prior is not null then
    perform clinic.require(exists(select from clinic.rx where branch=b and id=prior and visit=k) and not exists(select from clinic.fill where branch=b and rx=prior),'Already allocated');
   end if;
   perform clinic.require(exists(select from clinic.item where branch=b and id=(x->>'item')::uuid and rx));
   perform clinic.require(length(trim(x->>'dose'))>0 and length(trim(x->>'route'))>0 and length(trim(x->>'frequency'))>0 and length(trim(x->>'duration'))>0 and length(trim(x->>'instructions'))>0,'Complete prescription fields');
   insert into clinic.rx(branch,visit,item,qty,dose,route,frequency,duration,instructions,doctor,corrects)
   values(b,k,(x->>'item')::uuid,(x->>'qty')::int,x->>'dose',x->>'route',x->>'frequency',x->>'duration',x->>'instructions',u,prior) returning id into k;
  end if;
 elsif op='approve' and r='Pharmacist' then
  select * into strict med from clinic.rx where branch=b and id=k;
  n:=(x->>'qty')::int;
  perform clinic.require(not exists(select from clinic.rx where branch=b and corrects=k) and n>0 and n+(select coalesce(sum(qty),0) from clinic.fill where branch=b and rx=k)<=med.qty,'Exceeds remaining quantity');
  perform clinic.require(clinic.available(b,med.item)>=n,'Insufficient eligible stock');
  insert into clinic.fill(branch,rx,item,qty,pharmacist) values(b,k,med.item,n,u) returning id into k;
 elsif op='handover' and r='Pharmacist' then
  update clinic.fill f set handed=now() where f.branch=b and f.id=k and f.handed is null and exists(select from clinic.sale where branch=b and id=f.sale and reversed is null)
  and not exists(select from clinic.move mv join clinic.batch a on a.branch=mv.branch and a.id=mv.batch where mv.branch=b and mv.sale=f.sale and (a.expiry<clinic.day() or a.state<>'Available'));
  perform clinic.require(found,'Not eligible for handover');
 else raise exception 'Access denied';end if;
 return jsonb_build_object('id',k);
end$$;
