begin;
create extension if not exists pgtap with schema extensions;
select plan(60);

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

set local role anon;
select throws_ok('select * from public.coupons','42501',null,'guest cannot list codes');
select throws_ok('select * from public.coupon_redemptions','42501',null,'guest cannot read redemptions');
select throws_ok($$select public.coupon_value('OFFER_37',305)$$,'42501',null,'no direct lookup by invented subtotal');
select throws_ok($$select public.cart_coupon(null,'apply','OFFER_37')$$,'42501',null,'missing guest identity');
select is(public.cart_coupon(repeat('d',64),'apply','OFFER_37')->>'error','cart','coupon requires an existing cart');
do $$declare i text; begin
 foreach i in array array['a','b'] loop
   perform public.shopping_cart('add',repeat(i,64),null,2,'item','TEST-S');
   perform public.shopping_cart('add',repeat(i,64),null,1,'item','TEST-M');
 end loop;
end$$;
select is(public.cart_coupon(repeat('a',64),'read'),'{"code":null,"discount":0}'::jsonb,'no discount by default');
select is(public.cart_coupon(repeat('a',64),'read','OFFER_37')->>'error','invalid','reads cannot probe codes');
select is(public.cart_coupon(repeat('a',64),'apply','wrong code')->>'error','coupon','format checked');
select is(public.cart_coupon(repeat('a',64),'apply','EXPIRED')->>'error','coupon','expired');
select is(public.cart_coupon(repeat('a',64),'apply','FUTURE')->>'error','coupon','future');
select is(public.cart_coupon(repeat('a',64),'apply','DISABLED')->>'error','coupon','disabled');
select is(public.cart_coupon(repeat('a',64),'apply','TOO-MUCH')->>'error','coupon','positive merchandise balance required');
select is(public.cart_coupon(repeat('a',64),'apply',' offer_37 '),'{"code":"OFFER_37","discount":37}'::jsonb,'normalized at exact minimum');
select is(public.cart_coupon(repeat('a',64),'apply','MISSING')->>'error','coupon','invalid replacement');
select is(public.cart_coupon(repeat('a',64),'read')->>'code','OFFER_37','rejected replacement preserves code');
select is(public.cart_coupon(repeat('b',64),'read')->>'code',null,'independent guest');
select is(pg_temp.place('a',null,'{"discount":304,"coupon":"OTHER"}')->>'error','invalid','browser cannot supply a discount');
select is(public.shopping_cart('update',repeat('a',64),'00000000-0000-4000-8000-000000000001',1)#>>'{items,0,quantity}','1','quantity lowered');
select is(public.cart_coupon(repeat('a',64),'read')->>'error','coupon','minimum rechecked in cart');
select is(pg_temp.place('a')->>'error','coupon','minimum rechecked at review');
select is(public.shopping_cart('update',repeat('a',64),'00000000-0000-4000-8000-000000000001',2)#>>'{items,0,quantity}','2','restored minimum');
select is(public.cart_coupon(repeat('b',64),'apply','OFFER_37')->>'discount','37','applying does not consume usage');
create temporary table quotes as select pg_temp.place('a') a,pg_temp.place('b') b;
select is((select a-array['items','quote'] from quotes),
  '{"subtotal":305,"coupon":"OFFER_37","discount":37,"fee":17,"total":285,"method":"Synthetic"}'::jsonb,'review reprices including shipping');
select is(public.cart_coupon(repeat('a',64),'apply','SECOND-37')->>'discount','37','one code replaces another without stacking');
select is(pg_temp.place('a',(select a->>'quote' from quotes))->>'error','changed','code bound even for equal discounts');
select is(public.cart_coupon(repeat('a',64),'apply','OFFER_37')->>'code','OFFER_37','restore code');
reset role;
update public.coupons set amount_minor=36 where code='OFFER_37';
set local role anon;
select is(pg_temp.place('a',(select a->>'quote' from quotes))->>'error','changed','discount bound to quote');
reset role;
update public.coupons set amount_minor=37,ends_at=now() where code='OFFER_37';
set local role anon;
select is(pg_temp.place('a',(select a->>'quote' from quotes))->>'error','coupon','expired after review');
reset role;
update public.coupons set ends_at=now()+interval '1 day' where code='OFFER_37';
create function pg_temp.fail_event() returns trigger language plpgsql as $$begin raise exception 'test rollback'; end;$$;
create trigger fail_event before insert on public.outbox_events for each row execute function pg_temp.fail_event();
set local role anon;
select throws_ok($$select pg_temp.place('a',(select a->>'quote' from quotes))$$,'P0001','test rollback','late outbox failure');
reset role;
select is((select uses from public.coupons where code='OFFER_37'),0,'rollback usage');
select is_empty('select 1 from public.coupon_redemptions','rollback redemption');
select is_empty('select 1 from public.orders','rollback order');
select is_empty($$select 1 from public.stock_ledger where movement='reserve'$$,'rollback stock reservation');
drop trigger fail_event on public.outbox_events;
set local role anon;
create temporary table receipt as select pg_temp.place('a',a->>'quote') data from quotes;
select is((select data->>'status' from receipt),'pending_confirmation','discounted order placed');
select is(pg_temp.place('a',(select a->>'quote' from quotes)),(select data from receipt),'retry survives cart clearing and exhausted usage');
select is(public.cart_coupon(repeat('a',64),'read'),'{"code":null,"discount":0}'::jsonb,'checkout clears applied code');
select is(public.cart_coupon(repeat('a',64),'apply','SECOND-37')->>'error','cart','empty cart ineligible');
select is(public.cart_coupon(repeat('b',64),'read')->>'error','coupon','usage limit visible to other shopper');
select is(pg_temp.place('b',(select b->>'quote' from quotes))->>'error','coupon','usage limit rechecked at placement');
select is(public.cart_coupon(repeat('b',64),'remove'),'{"code":null,"discount":0}'::jsonb,'stale code removable');
select is(pg_temp.place('b')->>'total','322','unmodified total restored');
reset role;
select is((select uses from public.coupons where code='OFFER_37'),1,'one committed use');
select is((select count(*) from public.coupon_redemptions),1::bigint,'one redemption');
select is((select amount_minor from public.coupon_redemptions where code='OFFER_37'),37::bigint,'immutable redemption amount');
select throws_ok('delete from public.coupon_redemptions','P0001',null,'redemptions are append-only');
select is((select total_minor from public.orders where subtotal_minor=305 and discount_minor=37),285::bigint,'order snapshot');
select is((select amount_minor from public.payment_records where status='pending_collection'),285::bigint,'unpaid COD amount matches');
select is((select array_agg(discount_minor order by variant_id) from public.order_items),array[24,13]::bigint[],'deterministic allocation with rounding remainder');
select is((select sum(line_total_minor) from public.order_items),268::numeric,'line totals equal merchandise less discount');
select is((select sum(reserved_qty) from public.stock_balances),3::bigint,'stock reserved once');
select is((select count(*) from public.outbox_events),1::bigint,'one outbox event');

set local role authenticated;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok('update public.coupons set uses=0','42501',null,'customer cannot change offer');
select throws_ok('select * from public.coupon_redemptions','42501',null,'customer cannot list redemptions');
select throws_ok($$select public.cart_coupon(repeat('a',64),'read')$$,'42501',null,'mixed identities denied');
do $$begin perform public.shopping_cart('add',null,null,1,'item','TEST-S'); end$$;
select is(public.cart_coupon(null,'apply','SECOND-37')->>'discount','37','account cart supports coupons');
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(public.cart_coupon(null,'read')->>'error','cart','other account cannot inspect coupon');
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$begin
 perform public.shopping_cart('remove',null,'00000000-0000-4000-8000-000000000001');
 perform public.shopping_cart('add',null,null,1,'item','TEST-S');
end$$;
select is(public.cart_coupon(null,'read')->>'code',null,'last line removal clears coupon');
reset role;
update public.carts set writes=29 where customer_id=auth.uid();
set local role authenticated;
select is(public.cart_coupon(null,'apply','INVALID')->>'error','coupon','invalid attempt counted');
select is(public.cart_coupon(null,'apply','SECOND-37')->>'error','limited','coupon writes rate limited');
reset role;
update public.carts set writes=0,expires_at=now()-interval '1 second' where customer_id=auth.uid();
set local role authenticated;
select is(public.cart_coupon(null,'apply','SECOND-37')->>'error','cart','expired basket denied');
select * from finish();
rollback;
