insert into auth.users(id,email) select md5(n)::uuid,n||'@example.invalid' from unnest(array['owner','admin','doctor','pharmacy','cashier','reception','patient','other','second','newadmin','till2','spare']) n;
insert into clinic.owner_account(uid) values(md5('owner')::uuid);
insert into clinic.org values(md5('lotus')::uuid,'Lotus Care'),(md5('fern')::uuid,'Fern Pharmacy');
insert into clinic.branch(id,org,name,slug,district,mode,hours,address,header)
select md5(sl)::uuid,md5(o)::uuid,n,sl,d,m,'08:00 – 18:00','Demo Road, '||d,'Thank you for visiting' from (values
('lotus','lotus','Lotus Medical Centre','Colombo','Combined'),('lake','lotus','Lakeside Clinic','Kandy','Combined'),('fern','fern','Fern Pharmacy','Galle','Pharmacy')) t(sl,o,n,d,m);
insert into clinic.member(branch,uid,role,label) select md5(sl)::uuid,md5(n)::uuid,r,l from (values
('lotus','admin','Admin','Savi Silva'),('lotus','cashier','Cashier','Amal Perera'),('lotus','doctor','Doctor','Dr. T. Sen'),('lotus','pharmacy','Pharmacist','Dilan Raj'),('lotus','reception','Receptionist','Nila Roy'),('lotus','patient','Patient','Sam Lake'),('lotus','second','Patient','Jo Lake'),('lotus','till2','Cashier','Ravi Moon'),('lake','admin','Admin','Savi Silva'),('lake','pharmacy','Pharmacist','Dilan Raj'),('fern','other','Admin','Neela Fern')) t(sl,n,r,l);
insert into clinic.person(branch,name,account) values(md5('lotus')::uuid,'Sam Lake',md5('patient')::uuid),(md5('lotus')::uuid,'Jo Lake',md5('second')::uuid);
do $$declare b uuid:=md5('lotus')::uuid;k uuid; d int; s uuid; z record;
begin
for z in select * from (values ('1001','Cotton roll','Dressing','50 g','Roll',125.50,false,10),('1002','Demo Rx A','Synthetic','10 mg','Tablet',45,true,24),('1003','Gauze pads','Dressing','5 cm','Pack',220,false,4),('1004','Paper tape','Dressing','25 mm','Roll',175,false,32),('1005','Patient mask','Protective','M','Box',350,false,18),('1006','Demo Rx B','Synthetic','5 mg','Tablet',75,true,40),('1007','Hand wash','Refill','100 ml','Bottle',415,false,55)) t(code,n,g,str,f,price,rx,qty) loop
perform clinic.receive(b,jsonb_build_object('barcode',z.code,'name',z.n,'generic',z.g,'strength',z.str,'form',z.f,'price',z.price,'rx',z.rx,'lot','LOT-'||z.code,'expiry',clinic.day()+case when z.code='1004' then 25 else 240 end,'packs',1,'units',z.qty,'cost',round(z.price*0.6,2)),md5('pharmacy')::uuid);
end loop;
insert into clinic.item(branch,barcode,name,service,price) values(b,'C01','Consultation',true,1500) returning id into k;
insert into clinic.shift(branch,actor,float,opened,closed) values(b,md5('cashier')::uuid,0,now()-interval '14 days',now()) returning id into s;
for d in 0..13 loop
for j in 1..(array[6,8,4,5,3,7,8,6,4,5,2,3,4,2])[d+1] loop
insert into clinic.sale(branch,id,actor,shift,num,at,lines,total,cash,other,method,tendered,reduction,tax)
values(b,gen_random_uuid(),md5('cashier')::uuid,s,d*10+j,now()-d*interval '1 day',jsonb_build_array(jsonb_build_object('name','Consultation','qty',1,'price',1500,'item',k)),1500,1500,0,'Cash',1500,0,0);
end loop;end loop;
update clinic.branch set next_number=141 where id=b;
insert into clinic.schedule values(b,md5('doctor')::uuid,now(),now()+interval '30 days');
insert into clinic.visit(branch,person,doctor,at,token) select b,id,md5('doctor')::uuid,((clinic.day()+time '09:00') at time zone 'Asia/Colombo')+row_number() over()*interval '15 minutes',row_number() over() from clinic.person;
end$$;
