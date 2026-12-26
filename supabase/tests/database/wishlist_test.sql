begin;
create extension if not exists pgtap with schema extensions;
select plan(10);
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
insert into public.categories(id,slug,name,published) values ('00000000-0000-4000-8000-000000000001','test','Test',true);
insert into public.products(id,category_id,title,slug,short_description,description)
values ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','Item','item','Short','Full');
insert into public.product_variants(id,product_id,sku,options,price_minor,active)
values ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','TEST','{}',125,true);
update public.products set published_at=now(),primary_variant_id='00000000-0000-4000-8000-000000000001' where slug='item';

set local role anon;
select throws_ok('select * from public.wishlists','42501',null,'anonymous denied');
set local role authenticated;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001","is_anonymous":true}';
select throws_ok($$insert into public.wishlists(variant_id,slot) values ('00000000-0000-4000-8000-000000000001',1)$$,'42501',null,'anonymous session denied');
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001"}';
insert into public.wishlists(variant_id,slot) values ('00000000-0000-4000-8000-000000000001',1);
select is((select count(*) from public.wishlists),1::bigint,'owner can read');
select throws_ok($$insert into public.wishlists(variant_id,slot) values ('00000000-0000-4000-8000-000000000001',2)$$,'23505',null,'unique');
select throws_ok($$insert into public.wishlists(variant_id,slot) values ('00000000-0000-4000-8000-000000000001',31)$$,'23514',null,'cap');
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000002"}';
select is((select count(*) from public.wishlists),0::bigint,'other user excluded');
delete from public.wishlists;
select throws_ok($$insert into public.wishlists(customer_id,variant_id,slot) values ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',1)$$,'42501',null,'cannot forge owner');
reset role;
update public.products set published_at=null,primary_variant_id=null;
set local role authenticated;
select throws_ok($$insert into public.wishlists(variant_id,slot) values ('00000000-0000-4000-8000-000000000001',1)$$,'42501',null,'hidden variant');
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001"}';
select is((select count(*) from public.wishlists),1::bigint,'other delete had no effect');
delete from public.wishlists;
select is((select count(*) from public.wishlists),0::bigint,'remove even when hidden');
select * from finish();
rollback;
