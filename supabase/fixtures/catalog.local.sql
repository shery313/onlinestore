-- Opt-in, disposable local databases only. Never creates staff or Auth users.
begin;
insert into public.categories(id,name,slug,published)
values ('11111111-1111-4111-8111-111111111111','Test category','fixture-category',true)
on conflict (id) do nothing;
insert into public.products(id,category_id,title,slug,short_description,description)
values ('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111',
  'Test product','fixture-product','Synthetic sample','Synthetic product for local catalog checks.')
on conflict (id) do nothing;
insert into public.product_variants(id,product_id,sku,options,price_minor,active) values
 ('33333333-3333-4333-8333-333333333333','22222222-2222-4222-8222-222222222222','TEST-SMALL','{"size":"Small"}',150000,true),
 ('44444444-4444-4444-8444-444444444444','22222222-2222-4222-8222-222222222222','TEST-LARGE','{"size":"Large"}',175000,true)
on conflict (id) do nothing;
update public.products set primary_variant_id='33333333-3333-4333-8333-333333333333',published_at=now()
where id='22222222-2222-4222-8222-222222222222' and published_at is null and archived_at is null;
insert into public.stock_ledger(variant_id,movement,on_hand_delta,reason,reference_id)
values ('33333333-3333-4333-8333-333333333333','receipt',6,'Synthetic receipt','55555555-5555-4555-8555-555555555555')
on conflict (variant_id,movement,reference_id) do nothing;
commit;
