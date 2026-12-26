begin;
create extension if not exists pgtap with schema extensions;
select plan(97);

insert into public.categories(id,slug,name,published) values
 ('00000000-0000-4000-8000-000000000001','root','Root',true);
insert into public.categories(id,parent_id,slug,name,published) values
 ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','child','Child',true);
select throws_ok($$update public.categories set parent_id='00000000-0000-4000-8000-000000000002' where slug='root'$$,'23514',null,'cycle denied');
select throws_ok($$update public.categories set published=false where slug='root'$$,'23503',null,'cannot hide parent of visible child');
insert into public.products(id,category_id,title,slug,short_description,description)
select ('00000000-0000-4000-8000-00000000000'||n)::uuid,id,'Fixture','fixture-'||n,'Short','Long'
from public.categories cross join generate_series(3,4) n where slug='child';
select throws_ok($$update public.products set published_at=now()$$,'23514',null,'primary variant required');
insert into public.product_variants(id,product_id,sku,options,price_minor,active) values
 ('00000000-0000-4000-8000-000000000005','00000000-0000-4000-8000-000000000003','SKU-A','{"size":"A"}',5000,true),
 ('00000000-0000-4000-8000-000000000006','00000000-0000-4000-8000-000000000003','SKU-B','{"size":"B"}',5000,false),
 ('00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000004','SKU-C','{}',0,true);
select throws_ok($$update public.product_variants set sku='sku-a' where sku='SKU-B'$$,'23505',null,'case independent SKU');
select throws_ok($$update public.product_variants set options='{"size":"A"}' where sku='SKU-B'$$,'23505',null,'no duplicate combination');
select throws_ok($$update public.product_variants set price_minor=-1$$,'23514',null,'nonnegative paisa');
select throws_ok($$update public.product_variants set currency_code='USD'$$,'23514',null,'PKR only');
select throws_ok($$update public.products set published_at=now(), primary_variant_id='00000000-0000-4000-8000-000000000006' where slug='fixture-3'$$,'23503',null,'inactive variant blocked');
select throws_ok($$update public.products set published_at=now(), primary_variant_id='00000000-0000-4000-8000-000000000007' where slug='fixture-3'$$,'23503',null,'wrong product blocked');
update public.products set published_at=now(),primary_variant_id='00000000-0000-4000-8000-000000000005' where slug='fixture-3';
select throws_ok($$update public.product_variants set active=false where sku='SKU-A'$$,'23503',null,'live primary cannot be deactivated');
select is((select count(*) from public.stock_balances where available_qty=0),3::bigint,'stock starts empty');

insert into public.product_media(product_id,variant_id,storage_key,alt_text,sort_order)
select product_id,id,replace(id::text,'-',''),sku,0 from public.product_variants;
insert into public.product_media(product_id,storage_key,alt_text,sort_order)
select id,repeat('a',32),'Shared',0 from public.products where slug='fixture-3';
select throws_ok($$update public.product_media set storage_key='../file.svg'$$,'23514',null,'reject paths');
select throws_ok($$update public.product_media set alt_text=' ' $$,'23514',null,'require alt text');
select throws_ok($$update public.product_media set product_id='00000000-0000-4000-8000-000000000004' where alt_text='SKU-A'$$,'23503',null,'cannot cross products');
set local role anon;
select is((select count(*) from public.suggest_catalog('Fix')),1::bigint,'prefix matches published only');
select is((select sku from public.suggest_catalog('fix shor')),'SKU-A','multiword prefix returns primary');
select is((select count(*) from public.suggest_catalog('f')),0::bigint,'short query ignored');
select is((select count(*) from public.suggest_catalog('Fix | unknown')),0::bigint,'operators are not evaluated');
select is((select count(*) from public.suggest_catalog(repeat('x',61))),0::bigint,'query bounded');
select is((select count(*) from public.product_media),2::bigint,'draft and inactive media hidden');
select is((select media->0->>'alt' from public.storefront_variants),'SKU-A','variant before shared');
select throws_ok('update public.product_media set alt_text=''fake''','42501',null,'public writes denied');
select is((select count(*) from public.storefront_variants),1::bigint,'only published active variants');
select is((select in_stock from public.storefront_variants),false,'starts unavailable');
select throws_ok('update public.variant_availability set in_stock=true','42501',null,'cannot forge availability');
select is((select slug from public.products),'fixture-3','draft hidden');
select is((select sku from public.product_variants),'SKU-A','draft and inactive variants hidden');
select throws_ok('select archived_at from public.products','42501',null,'internal fields hidden');
select throws_ok('update public.product_variants set price_minor=0','42501',null,'price write denied');
select throws_ok('select available_qty from public.stock_balances','42501',null,'public cannot read counts');
reset role;

create function pg_temp.move_stock(kind text, hand integer, reserved integer, ref integer)
returns void language sql as $$
  insert into public.stock_ledger(variant_id,movement,on_hand_delta,reserved_delta,reason,reference_id)
  values ('00000000-0000-4000-8000-000000000005',kind,hand,reserved,'Synthetic test',
    ('00000000-0000-4000-8000-'||lpad(ref::text,12,'0'))::uuid);
$$;
do $$ begin perform pg_temp.move_stock('receipt',5,0,1); perform pg_temp.move_stock('reserve',0,3,2); end $$;
select is((select available_qty from public.stock_balances where version=2),2,'reserved stock excluded');
set local role anon;
select is((select in_stock from public.storefront_variants),true,'receipt reflected');
select is((select sku from public.search_catalog('FIXTURE long','child',5000,5000,true,'a')),'SKU-A','combined filters and inclusive bounds');
select is((select count(*) from public.search_catalog('fixture')),1::bigint,'draft hidden');
select is((select count(*) from public.search_catalog(attribute_value=>'B')),0::bigint,'inactive option hidden');
select is((select count(*) from public.search_catalog(maximum=>4999)),0::bigint,'price excluded');
select is((select count(*) from public.search_catalog(term=>'fixture | absent')),0::bigint,'plain words only');
select throws_ok('select * from public.search_catalog(page_number=>0)','22023',null,'page bounded');
reset role;
update public.product_variants set active=true where sku='SKU-B';
set local role anon;
select is((select sku from public.search_catalog(attribute_value=>'B')),'SKU-B','match secondary variant');
select is((select count(*) from public.search_catalog(attribute_value=>'B',available_only=>true)),0::bigint,'no stock on matching SKU');
reset role;
update public.product_variants set active=false where sku='SKU-B';
set local role anon;
reset role;
select throws_ok($$select pg_temp.move_stock('reserve',0,3,2)$$,'23505',null,'duplicate reservation');
select throws_ok($$select pg_temp.move_stock('reserve',0,3,3)$$,'23514',null,'oversell blocked');
select throws_ok($$select pg_temp.move_stock('correction',-3,0,4)$$,'23514',null,'cannot remove reserved units');
select throws_ok($$select pg_temp.move_stock('release',0,-2,2)$$,'23514',null,'wrong quantity blocked');
select throws_ok($$select pg_temp.move_stock('dispatch',-3,-3,5)$$,'23514',null,'wrong reference blocked');
select is((select count(*) from public.stock_ledger),2::bigint,'failed entries rolled back');
do $$ begin perform pg_temp.move_stock('release',0,-3,2); end $$;
select throws_ok($$select pg_temp.move_stock('dispatch',-3,-3,2)$$,'23505',null,'no dispatch after release');
do $$ begin perform pg_temp.move_stock('reserve',0,2,6); perform pg_temp.move_stock('dispatch',-2,-2,6); end $$;
select is((select available_qty from public.stock_balances where version=5),3,'dispatch consumes only reserved quantity');
select throws_ok('delete from public.stock_ledger','P0001',null,'no deletion');
select throws_ok($$update public.stock_ledger set reason='x'$$,'P0001',null,'no rewrite');
set local role authenticated;
select is((select count(variant_id) from public.stock_balances),0::bigint,'customers cannot see exact balances');
select throws_ok('update public.stock_balances set on_hand_qty=100','42501',null,'no balance writes');
select throws_ok('insert into public.stock_ledger default values','42501',null,'no ledger writes');
reset role;
update public.products set published_at=null,archived_at=now() where slug='fixture-3';
set local role anon;
select is((select count(id) from public.product_variants),0::bigint,'archive hides variants');
select is((select count(*) from public.variant_availability),0::bigint,'archive hides availability');
select is((select count(*) from public.product_media),0::bigint,'archive hides images');
select is((select count(*) from public.search_catalog('fixture')),0::bigint,'archive hides search results');
reset role;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000008');
insert into public.staff_roles(name) values ('Test inventory');
insert into public.staff_memberships(user_id,role_id)
  select '00000000-0000-4000-8000-000000000008',id from public.staff_roles where name='Test inventory';
insert into public.staff_permissions(role_id,permission)
  select id,'admin.access' from public.staff_roles where name='Test inventory';
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000008","aal":"aal2"}';
set local role authenticated;
select is((select count(variant_id) from public.stock_balances),0::bigint,'portal grant alone denied');
select is(public.operations_dashboard()-'as_of','{}'::jsonb,'portal-only grant has no metrics');
reset role;
insert into public.staff_permissions(role_id,permission)
  select id,'inventory.read' from public.staff_roles where name='Test inventory';
set local role authenticated;
select is((select count(b.variant_id) from public.stock_balances b join public.product_variants v on v.id=b.variant_id),3::bigint,'inventory reader sees SKUs');
select is(public.operations_dashboard()-'as_of','{"stock":{"count":0,"items":[]}}'::jsonb,'no default threshold or orders');
select throws_ok('update public.stock_balances set on_hand_qty=0','42501',null,'read grant cannot change stock');
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000008","aal":"aal1"}';
select is((select count(variant_id) from public.stock_balances),0::bigint,'inventory reader requires MFA');
reset role;
create function pg_temp.adjust(k integer, v integer, op text, qty integer, why text default 'Stock count')
returns text language sql as $$
 select public.adjust_inventory('00000000-0000-4000-8000-000000000007',v,('00000000-0000-4000-8000-'||lpad(k::text,12,'0'))::uuid,op,qty,why);
$$;
set local role anon;
select throws_ok('select public.inventory_history(null)','42501',null,'guest history denied');
select throws_ok($$select pg_temp.adjust(1,0,'receipt',4)$$,'42501',null,'guest adjustment denied');
set local role authenticated;
select throws_ok('select public.inventory_history(null)','42501',null,'history requires MFA');
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000008","aal":"aal2"}';
select is(public.inventory_history('00000000-0000-4000-8000-000000000007')->>'entries','[]','reader sees empty history');
select throws_ok($$select pg_temp.adjust(1,0,'receipt',4)$$,'42501',null,'reader cannot adjust');
reset role;
insert into public.staff_permissions(role_id,permission) select id,'inventory.adjust' from public.staff_roles where name='Test inventory';
set local role authenticated;
select throws_ok('select * from public.inventory_adjustments','42501',null,'raw audit private');
select is(pg_temp.adjust(1,0,'receipt',4,'  '),'invalid','reason required');
select is(pg_temp.adjust(1,0,'receipt',-1),'invalid','positive receipts only');
select is(pg_temp.adjust(1,0,'receipt',4),'ok','receipt');
select is(pg_temp.adjust(1,0,'receipt',4),'ok','retry');
select is(pg_temp.adjust(1,0,'receipt',5),'stale','conflicting payload');
select is(pg_temp.adjust(2,0,'correction',1),'stale','version checked');
reset role;
insert into public.stock_ledger(variant_id,movement,reserved_delta,reason,reference_id)
values('00000000-0000-4000-8000-000000000007','reserve',3,'Private order note',gen_random_uuid());
set local role authenticated;
select is(pg_temp.adjust(2,2,'correction',-2),'range','reserved units protected');
select is(pg_temp.adjust(2,2,'correction',-1),'ok','correct available');
select is(pg_temp.adjust(3,3,'threshold',0),'ok','set threshold');
select is(pg_temp.adjust(4,4,'threshold',0),'unchanged','identical threshold');
select is(public.inventory_history('00000000-0000-4000-8000-000000000007')->>'on_hand','3','no duplicate stock');
select is(public.inventory_history('00000000-0000-4000-8000-000000000007')->>'threshold','0','zero is configured');
select is(public.operations_dashboard()#>>'{stock,count}','1','at threshold counts as low');
select is(public.operations_dashboard()#>>'{stock,items,0,sku}','SKU-C','lowest available SKU');
select is(public.inventory_history('00000000-0000-4000-8000-000000000007')#>>'{entries,0,reason}','Stock count','audit reason');
select is(public.inventory_history('00000000-0000-4000-8000-000000000007',2)->>'entries','[]','bounded history');
select ok(public.inventory_history('00000000-0000-4000-8000-000000000007')::text not like '%Private order note%','order notes private');
reset role;
select is((select count(*) from public.inventory_adjustments where actor_id=auth.uid()),3::bigint,'one audit per committed operation');
select throws_ok('delete from public.inventory_adjustments','P0001',null,'audit immutable');
update public.staff_permissions set archived_at=now() where permission='inventory.adjust';
set local role authenticated;
select throws_ok($$select pg_temp.adjust(4,4,'receipt',4)$$,'42501',null,'revoked grant');
reset role;
-- Same publication timestamp forces the slug tie-breaker across page boundaries.
insert into public.products(category_id,slug,title,short_description,description)
select id,'search-'||n,case when n=23 then 'Canvas' else 'Sample' end,'Synthetic','Canvas'
from public.categories cross join generate_series(10,23) n where slug='child';
insert into public.product_variants(product_id,sku,price_minor,active)
select id,slug,100,true from public.products where slug like 'search-%';
update public.products p set primary_variant_id=v.id,published_at=now()
from public.product_variants v where p.id=v.product_id and p.slug like 'search-%';
set local role anon;
select is((select slug from public.search_catalog('canvas') limit 1),'search-23','title ranks above body');
select is((select count(*) from public.search_catalog('canvas')),13::bigint,'12 cards plus lookahead');
select is((select array_agg(slug) from public.search_catalog('canvas',ordering=>'new',page_number=>2)),
 array['search-22','search-23'],'stable second page on timestamp ties');
select is((select count(*) from public.search_catalog('canvas',page_number=>3)),0::bigint,'empty final page');
reset role;
update public.stock_balances b set low_stock_threshold=0 from public.product_variants v
where v.id=b.variant_id and v.sku like 'search-%';
insert into public.staff_permissions(role_id,permission) select id,'cod.read' from public.staff_roles where name='Test inventory';
set local role authenticated;
select is(public.operations_dashboard()#>>'{stock,count}','15','low stock counts beyond preview');
select is(jsonb_array_length(public.operations_dashboard()#>'{stock,items}'),5,'preview bounded to five');
select ok(not (public.operations_dashboard() ? 'cod'),'COD permission alone cannot expose finances');
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000008","aal":"aal2","is_anonymous":true}';
select throws_ok('select public.operations_dashboard()','42501',null,'anonymous identity denied');
reset role;
select * from finish();
rollback;
