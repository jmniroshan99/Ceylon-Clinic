insert into auth.users(id,email) select md5(n)::uuid,n||'@example.invalid' from unnest(array['owner','admin','doctor','pharmacy','cashier','reception','patient','other','second','newadmin','till2','spare']) n;
insert into clinic.owner_account(uid) values(md5('owner')::uuid);
insert into clinic.org values(md5('lotus')::uuid,'Lotus Care'),(md5('fern')::uuid,'Fern Pharmacy');
insert into clinic.branch(id,org,name,slug,district,mode,hours,address,header)
select md5(sl)::uuid,md5(o)::uuid,n,sl,d,m,'08:00 – 18:00','Demo Road, '||d,'Thank you for visiting' from (values
('lotus','lotus','Lotus Medical Centre','Colombo','Combined'),('lake','lotus','Lakeside Clinic','Kandy','Combined'),('fern','fern','Fern Pharmacy','Galle','Pharmacy')) t(sl,o,n,d,m);
insert into clinic.member(branch,uid,role,label) select md5(sl)::uuid,md5(n)::uuid,r,l from (values
('lotus','admin','Admin','Savi Silva'),('lotus','cashier','Cashier','Amal Perera'),('lotus','doctor','Doctor','Dr. T. Sen'),('lotus','pharmacy','Pharmacist','Dilan Raj'),('lotus','reception','Receptionist','Nila Roy'),('lotus','patient','Patient','Sam Lake'),('lotus','second','Patient','Jo Lake'),('lotus','till2','Cashier','Ravi Moon'),('lake','admin','Admin','Savi Silva'),('lake','pharmacy','Pharmacist','Dilan Raj'),('fern','other','Admin','Neela Fern')) t(sl,n,r,l);
