begin;
create extension if not exists pgtap with schema extensions;
select plan(75);
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
insert into public.categories(id,slug,name,published) values ('00000000-0000-4000-8000-000000000001','test','Test',true);
insert into public.products(id,category_id,title,slug,short_description,description)
values ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','Item','item','Short','Full');
insert into public.product_variants(id,product_id,sku,options,price_minor,active)
values ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','TEST','{}',125,true);
update public.products set published_at=now(),primary_variant_id='00000000-0000-4000-8000-000000000001' where slug='item';
insert into public.stock_ledger(variant_id,movement,on_hand_delta,reason,reference_id)
values ('00000000-0000-4000-8000-000000000001','receipt',5,'Fixture','00000000-0000-4000-8000-000000000001');
create function pg_temp.place(t text,q text default null,extra jsonb default '{}') returns jsonb language sql as $$
 select public.cod_checkout(repeat(t,64),'{"recipient_name":"Fixture","phone":"0000000","address_line":"Fixture","city":"Test","region":"Test"}'::jsonb||extra,'00000000-0000-4000-8000-000000000001',q);
$$;
set local role anon;
do $$begin
 perform public.shopping_cart('add',repeat('a',64),null,5,'item','TEST');
 perform public.shopping_cart('add',repeat('b',64),null,1,'item','TEST');
end$$;
select is(pg_temp.place('a')->>'error','zone','default deny');
select is(pg_temp.place('a',null,'{"total":1}')->>'error','invalid','reject override');
select throws_ok('select * from public.outbox_events','42501',null,'private events');
reset role;
insert into public.shipping_rates(city,region,method,fee_minor,cod_limit_minor,prices_tax_inclusive,enabled)
values('Test','Test','Synthetic',25,1000,true,true);
set local role anon;
create temporary table quotes as select pg_temp.place('a') a, pg_temp.place('b') b;
select is((select a->>'total' from quotes),'650','fee plus five units');
select is(pg_temp.place('a',repeat('0',64))->>'error','changed','reject tampering');
reset role;
update public.product_variants set price_minor=124;
set local role anon;
select is(pg_temp.place('a',(select a->>'quote' from quotes))->>'error','changed','price changed');
reset role;
update public.product_variants set price_minor=125;
create function pg_temp.abort_event() returns trigger language plpgsql as $$begin raise exception 'test rollback'; end;$$;
create trigger abort_event before insert on public.outbox_events for each row execute function pg_temp.abort_event();
set local role anon;
select throws_ok($$select pg_temp.place('a',(select a->>'quote' from quotes))$$,'P0001','test rollback','late failure');
reset role;
select is((select count(*) from public.orders),0::bigint,'rollback order');
select is((select reserved_qty from public.stock_balances),0,'rollback stock');
select is_empty('select 1 from public.order_status_history','rollback status history');
select is_empty('select 1 from public.outbox_events','rollback outbox');
select is_empty('select 1 from public.payment_records','rollback COD record');
drop trigger abort_event on public.outbox_events;
set local role anon;
create temporary table receipt as select pg_temp.place('a',a->>'quote') data from quotes;
select is((select data->>'status' from receipt),'pending_confirmation','pending');
select is(pg_temp.place('a',(select a->>'quote' from quotes)),(select data from receipt),'retry same response');
select is(pg_temp.place('a',(select a->>'quote' from quotes),'{"city":"Other"}')->>'error','changed','conflicting retry');
select is(pg_temp.place('b',(select b->>'quote' from quotes))->>'error','cart','second shopper cannot oversell');
select is(public.shopping_cart('read',repeat('a',64))->'items','[]'::jsonb,'cart consumed');
reset role;
select is((select reserved_qty from public.stock_balances),5,'reserved once');
select is((select status from public.payment_records),'pending_collection','unpaid');
select is((select count(*) from public.outbox_events),1::bigint,'one outbox event');
insert into public.staff_roles(name) values('Fulfillment');
insert into public.staff_memberships(user_id,role_id) select '00000000-0000-4000-8000-000000000001',id from public.staff_roles;
insert into public.staff_permissions(role_id,permission) select id,unnest(array['admin.access','orders.read']) from public.staff_roles;
create function pg_temp.step(prev text,nxt text) returns text language sql as $$
 select public.fulfill_order(public.staff_orders()->0->>'order_number',prev,nxt,'Fixture','Test','TRACK','https://example.invalid/track');
$$;
set local role anon;
select throws_ok('select public.staff_orders()','42501',null,'guest denied');
select throws_ok('select public.operations_dashboard()','42501',null,'guest dashboard denied');
reset role;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal1"}';
set local role authenticated;
select throws_ok('select public.staff_orders()','42501',null,'MFA required');
select throws_ok('select public.operations_dashboard()','42501',null,'dashboard requires MFA');
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2"}';
select is(public.staff_orders(public.staff_orders()->0->>'order_number')#>>'{address,city}','Test','staff detail');
select is(public.operations_dashboard()-'as_of','{"stages":{"pending_confirmation":1}}'::jsonb,'orders only and no COD, inventory or customer details');
select throws_ok($$select pg_temp.step('pending_confirmation','confirmed')$$,'42501',null,'reader cannot confirm');
reset role;
insert into public.staff_permissions(role_id,permission) select id,'orders.fulfill' from public.staff_roles;
set local role authenticated;
select is(pg_temp.step('pending_confirmation','shipped'),'invalid','no skipping packing');
select is(pg_temp.step('pending_confirmation','confirmed'),'ok','confirmed');
savepoint cancel_branch;
do $$begin
 if pg_temp.step('confirmed','cancelled')<>'ok' then raise exception 'cancel failed'; end if;
 if pg_temp.step('confirmed','cancelled')<>'ok' then raise exception 'cancel retry failed'; end if;
end$$;
reset role;
do $$begin
 if (select available_qty from public.stock_balances)<>5 or (select count(*) from public.stock_ledger where movement='release')<>1 then raise exception 'release mismatch'; end if;
end$$;
rollback to cancel_branch;
select pass('cancellation retry releases once');
select is(pg_temp.step('confirmed','processing'),'ok','processing');
select is(pg_temp.step('processing','packed'),'ok','packed');
select is(public.fulfill_order(public.staff_orders()->0->>'order_number','packed','shipped','Fixture','Test','TRACK','javascript:bad'),'invalid','unsafe link rejected');
select is(pg_temp.step('packed','shipped'),'ok','dispatch');
select is(pg_temp.step('packed','shipped'),'ok','dispatch retry');
select is(pg_temp.step('packed','cancelled'),'stale','stale cancellation');
reset role;
create function pg_temp.inspect(q jsonb, confirmed boolean default true) returns text language sql as $$
 select public.inspect_return(public.staff_orders()->0->>'order_number',confirmed,q,'Fixture inspection');
$$;
set local role anon;
select throws_ok('select public.return_result(null)','42501',null,'guest cannot read inspections');
select throws_ok($$select public.inspect_return(null,true,'{}','test')$$,'42501',null,'guest cannot inspect');
set local role authenticated;
select throws_ok($$select pg_temp.inspect('{}')$$,'42501',null,'fulfillment alone cannot restore');
reset role;
insert into public.staff_permissions(role_id,permission) select id,'inventory.restore' from public.staff_roles;
set local role authenticated;
select throws_ok('select * from public.return_inspections','42501',null,'raw inspections private');
select is(pg_temp.inspect('{"TEST":5}'),'stale','shipment still in transit');
savepoint return_branch;
do $$begin
 if pg_temp.step('shipped','delivery_failed')<>'ok' then raise exception 'delivery failure'; end if;
 if pg_temp.step('delivery_failed','return_to_origin')<>'ok' then raise exception 'RTO'; end if;
 if pg_temp.step('return_to_origin','returned')<>'invalid' then raise exception 'inspection bypass'; end if;
 if pg_temp.inspect('{"TEST":5}',false)<>'invalid' then raise exception 'receipt required'; end if;
 if pg_temp.inspect('{"TEST":6}')<>'invalid' or pg_temp.inspect('{"TEST":-1}')<>'invalid'
 or pg_temp.inspect('{"TEST":1.5}')<>'invalid' or pg_temp.inspect('{"other":1}')<>'invalid'
 or pg_temp.inspect('{}')<>'invalid' then raise exception 'invalid quantity'; end if;
end$$;
savepoint late_failure;
reset role;
insert into public.outbox_events(order_id,event_type) select id,'return.inspected.v1' from public.orders;
set local role authenticated;
do $$begin
 if pg_temp.inspect('{"TEST":2}') is distinct from 'invalid' then raise exception 'late conflict'; end if;
end$$;
reset role;
do $$begin
 if exists(select from public.return_inspections) or (select available_qty from public.stock_balances)<>0
 or (select status from public.orders)<>'return_to_origin' or exists(select from public.order_status_history where status='returned')
 then raise exception 'incomplete rollback'; end if;
end$$;
rollback to late_failure;
savepoint damaged;
do $$begin
 if pg_temp.inspect('{"TEST":0}')<>'ok' then raise exception 'reject all'; end if;
end$$;
reset role;
do $$begin
 if (select available_qty from public.stock_balances)<>0 then raise exception 'damaged stock'; end if;
end$$;
rollback to damaged;
do $$begin
 if pg_temp.inspect('{"TEST":3}')<>'ok' then raise exception 'partial restore'; end if;
 if pg_temp.inspect('{"TEST":3}')<>'ok' then raise exception 'retry'; end if;
 if pg_temp.inspect('{"TEST":4}')<>'stale' then raise exception 'conflict'; end if;
 if (public.return_result(public.staff_orders()->0->>'order_number')#>>'{accepted,TEST}') is distinct from '3' then raise exception 'readback'; end if;
end$$;
reset role;
do $$begin
 if (select available_qty from public.stock_balances)<>3 or (select status from public.orders)<>'returned'
 or (select count(*) from public.outbox_events where event_type='return.inspected.v1')<>1
 or (select status from public.payment_records)<>'pending_collection' then raise exception 'settlement'; end if;
end$$;
rollback to return_branch;
select pass('inspection restores accepted units once and excludes damaged stock');
select is(pg_temp.step('shipped','delivered'),'ok','delivery');
reset role;
select is((select on_hand_qty+reserved_qty from public.stock_balances),0,'settled');
select is((select count(*) from public.shipments),1::bigint,'single shipment');
select is((select count(*) from public.outbox_events where event_type='order.shipped.v1'),1::bigint,'single dispatch event');
select is((select status from public.payment_records),'pending_collection','delivery still unpaid');
set local role anon;
select throws_ok('select public.cod_report()','42501',null,'guest report denied');
set local role authenticated;
select throws_ok('select public.cod_report()','42501',null,'fulfillment alone denied');
select is(public.operations_dashboard()#>>'{stages,delivered}','1','dashboard follows delivery');
reset role;
insert into public.staff_permissions(role_id,permission) select id,'cod.read' from public.staff_roles;
create function pg_temp.cash(stage text, amount bigint default null) returns text language sql as $$
 select public.record_cod(r->>'order_number',stage,coalesce(amount,(r->>'total_minor')::bigint),'TEST')
 from (select public.cod_report()->'rows'->0 as r) s;
$$;
set local role authenticated;
select throws_ok($$select pg_temp.cash('collected_by_courier')$$,'42501',null,'reader denied');
select is(public.operations_dashboard()#>>'{cod,pending}',public.cod_report()->>'pending','pending matches delivered report');
reset role;
insert into public.staff_permissions(role_id,permission) select id,'cod.reconcile' from public.staff_roles;
set local role authenticated;
select throws_ok('select * from public.cod_reconciliations','42501',null,'raw evidence private');
select is(pg_temp.cash('remitted_to_store'),'stale','no early remittance');
select is(pg_temp.cash('collected_by_courier',0),'mismatch','short collection');
select is(public.cod_report(null,'mismatch')#>>'{rows,0,status}','pending_collection','exception stays pending');
select is(public.operations_dashboard()#>>'{cod,mismatches}','1','open mismatch');
select is(pg_temp.cash('collected_by_courier'),'ok','collection');
select is(pg_temp.cash('collected_by_courier'),'ok','collection retry');
select is(public.cod_report()->>'outstanding',public.cod_report()->>'collected','held by courier');
select is(public.operations_dashboard()#>>'{cod,outstanding}',public.cod_report()->>'outstanding','collection moves to courier balance');
select is(public.operations_dashboard()#>>'{cod,mismatches}','0','prior exception clears');
select is(pg_temp.cash('remitted_to_store',0),'mismatch','short remittance');
select is(public.operations_dashboard()#>>'{cod,mismatches}','1','remittance mismatch');
select is(public.cod_report()->>'remitted','0','short amount excluded');
select is(pg_temp.cash('remitted_to_store'),'ok','remittance');
select is(pg_temp.cash('remitted_to_store'),'ok','remittance retry');
select is(public.cod_report()->>'remitted',public.cod_report()->>'collected','reconciled');
select is(public.cod_report()->>'outstanding','0','nothing outstanding');
select is(public.operations_dashboard()->'cod','{"pending":"0","outstanding":"0","mismatches":0}'::jsonb,'remitted order clears all open amounts');
select is(public.cod_report(null,'mismatch')->>'rows','[]','resolved');
reset role;
select is((select count(*) from public.outbox_events where event_type like 'cod.%'),2::bigint,'once per stage');
select is((select status from public.orders),'delivered','fulfillment unchanged');
update public.staff_memberships set archived_at=now();
set local role authenticated;
select throws_ok('select public.staff_orders()','42501',null,'revocation');
select throws_ok('select public.operations_dashboard()','42501',null,'dashboard revocation');
reset role;
select * from finish();
rollback;
