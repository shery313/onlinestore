begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

insert into auth.users(id) values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
insert into public.categories(id,slug,name,published) values ('00000000-0000-4000-8000-000000000001','test','Test',true);
insert into public.products(id,category_id,title,slug,short_description,description)
values ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','Item','item','Short','Full');
insert into public.product_variants(id,product_id,sku,options,price_minor,active) values
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','TEST-S','{"Size":"S"}',101,true),
 ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','TEST-M','{"Size":"M"}',103,true);
update public.products set published_at=now(),primary_variant_id='00000000-0000-4000-8000-000000000001' where slug='item';
insert into public.stock_ledger(variant_id,movement,on_hand_delta,reason,reference_id)
select id,'receipt',10,'Synthetic receipt',gen_random_uuid() from public.product_variants;
insert into public.shipping_rates(city,region,method,fee_minor,cod_limit_minor,prices_tax_inclusive,enabled)
values('Test','Test','Synthetic',17,1000,true,true);
insert into public.coupons(code,amount_minor,minimum_minor,starts_at,ends_at,max_uses,enabled) values
 ('OFFER_37',37,305,now()-interval '1 day',now()+interval '1 day',1,true),
 ('SECOND-37',37,0,now()-interval '1 day',now()+interval '1 day',10,true),
 ('EXPIRED',3,0,now()-interval '1 day',now(),10,true),
 ('FUTURE',3,0,now()+interval '1 day',now()+interval '2 days',10,true),
 ('DISABLED',3,0,now()-interval '1 day',now()+interval '1 day',10,false),
 ('TOO-MUCH',305,0,now()-interval '1 day',now()+interval '1 day',10,true);
create function pg_temp.place(t text,q text default null,extra jsonb default '{}') returns jsonb language sql as $$
 select public.cod_checkout(repeat(t,64),'{"recipient_name":"Fixture","phone":"0000000","address_line":"Fixture","city":"Test","region":"Test"}'::jsonb||extra,'00000000-0000-4000-8000-000000000001',q);
$$;
insert into public.products(id,category_id,title,slug,short_description,description)
select '00000000-0000-4000-8000-000000000002',category_id,'Other','other','Test','Test' from public.products;
insert into public.product_variants(id,product_id,sku,options,price_minor,active)
values('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000002','OTHER','{}',104,true);
update public.products set published_at=now(),primary_variant_id='00000000-0000-4000-8000-000000000003' where slug='other';
insert into public.stock_ledger(variant_id,movement,on_hand_delta,reason,reference_id) values('00000000-0000-4000-8000-000000000003','receipt',4,'synthetic',gen_random_uuid());
set local role anon;
set local request.jwt.claims='{}';
select throws_ok('select public.set_delivery_offer(100)','42501',null,'guest cannot set threshold');
select throws_ok('select * from public.delivery_offer','42501',null,'no config access');
reset role;

insert into public.staff_roles(name) values('Reviewer');
insert into public.staff_memberships(user_id,role_id) select '00000000-0000-4000-8000-000000000002',id from public.staff_roles;
insert into public.staff_permissions(role_id,permission) select id,'admin.access' from public.staff_roles;
set local role authenticated;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000002","aal":"aal2"}';

select throws_ok($$select public.publish_promotion('PAIR',null,15,100,now(),now()+interval '1 day',2,'item','other')$$,'42501',null,'permission required');
reset role;
insert into public.staff_permissions(role_id,permission) select id,'discounts.manage' from public.staff_roles;
set local role authenticated;
select is(public.publish_promotion('PAIR',null,15,100,now(),now()+interval '1 day',2,'item','item'),'invalid','distinct products required');
select is(public.publish_promotion('PAIR',null,100,100,now(),now()+interval '1 day',2,'item','other'),'invalid','percent limit');
select is(public.publish_promotion('PAIR',null,15,100,now(),now()+interval '1 day',2,'item','other'),'ok','pair');
select is(public.publish_promotion('TEN',null,10,100,now(),now()+interval '1 day',2,null,null),'ok','percent');
select is(public.set_delivery_offer(200),'ok','threshold');
set local role anon;
set local request.jwt.claims='{}';
select is(jsonb_array_length(public.promotion_board()->'offers'),2,'published only');
do $$begin perform public.shopping_cart('add',repeat('a',64),null,1,'item','TEST-S');end$$;
select is(public.cart_coupon(repeat('a',64),'apply','PAIR')->>'error','coupon','missing second item');
select is(public.cart_coupon(repeat('a',64),'apply','TEN')->>'discount','10','floor');
do $$begin perform public.shopping_cart('add',repeat('a',64),null,1,'other','OTHER');end$$;
select is(public.cart_coupon(repeat('a',64),'apply','PAIR')->>'discount','30','replaces code');
select is(pg_temp.place('a')->>'fee','17','discounted subtotal under threshold');
do $$begin perform set_config('test.quote',pg_temp.place('a')->>'quote',true);end$$;
set local role authenticated;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000002","aal":"aal2"}';
select is(public.set_delivery_offer(100),'ok','lower');
set local role anon;
set local request.jwt.claims='{}';
select is(pg_temp.place('a',current_setting('test.quote'))->>'error','changed','fee rechecked');
select is(pg_temp.place('a')->>'fee','0','free');
select is(pg_temp.place('a')->>'total','175','correct amount');
select ok(pg_temp.place('a',pg_temp.place('a')->>'quote') ? 'reference','order');
reset role;
select is((select sum(discount_minor) from public.order_items),30::numeric,'allocated');
select is((select shipping_minor from public.orders),0::bigint,'stored shipping');
select * from finish();
rollback;
