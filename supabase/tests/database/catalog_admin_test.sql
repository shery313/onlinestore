begin;
create extension if not exists pgtap with schema extensions;
select plan(24);
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000011');
insert into public.staff_roles(name) values('Editor');
insert into public.staff_memberships(user_id,role_id) select '00000000-0000-4000-8000-000000000011',id from public.staff_roles;
insert into public.staff_permissions(role_id,permission) select id,'admin.access' from public.staff_roles;
set local role anon;
select throws_ok('select public.staff_catalog()','42501',null,'guest denied');
select throws_ok($$select public.edit_product(null,null,'details','{}')$$,'42501',null,'guest cannot edit');
set local role authenticated;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000011","aal":"aal2"}';
select throws_ok('select public.staff_catalog()','42501',null,'portal alone insufficient');
reset role;
insert into public.staff_permissions(role_id,permission) select id,'catalog.manage' from public.staff_roles;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000011","aal":"aal1"}';
set local role authenticated;
select throws_ok($$select public.save_category(null,null,'Test','test',null,'live')$$,'42501',null,'MFA required');
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000011","aal":"aal2"}';
select is(public.save_category(null,null,'Test','test',null,'live'),'ok','category');
select is(public.save_category(null,null,'Test','test',null,'live'),'duplicate','slug collision');
select is(public.edit_product(null,null,'details',jsonb_build_object('category',public.staff_catalog()#>>'{categories,0,id}','title','Sample','slug','sample','summary','Short','description','Long'))->>'result','ok','draft created');
select is((select count(*) from public.storefront_variants),0::bigint,'draft hidden');
reset role;
create function pg_temp.change(op text, fields jsonb) returns text language sql as $$
 select public.edit_product((r->>'id')::uuid,(r->>'updated_at')::timestamptz,op,fields)->>'result'
 from (select public.staff_catalog()#>'{rows,0}' r) s;
$$;
create function pg_temp.primary_sku() returns jsonb language sql as $$
 select jsonb_build_object('variant',public.staff_catalog((public.staff_catalog()#>>'{rows,0,id}')::uuid)#>>'{product,variants,0,id}');
$$;
set local role authenticated;
select is(pg_temp.change('publish','{}'),'incomplete','requires primary SKU');
select is(pg_temp.change('variant','{"sku":"TEST","price":-1,"active":true,"options":{}}'),'invalid','negative price');
select is(pg_temp.change('variant','{"sku":"TEST","price":1005,"active":true,"options":{}}'),'ok','variant');
select is(pg_temp.change('publish',pg_temp.primary_sku()),'media','missing media');
select is(pg_temp.change('image','{"key":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","alt":"Sample","position":0}'),'media','unverified key');
reset role;
-- PGlite preloads synthetic metadata. On a disposable Supabase instance only,
-- substitute the fixture in this rolled-back transaction without writing Storage tables.
do $test$
begin
 if not public.catalog_media_ready(repeat('b',32)) then
   execute $ddl$create or replace function public.catalog_media_ready(object_key text)
   returns boolean language sql stable security invoker set search_path='' as $body$
     select object_key=repeat('b',32)
   $body$$ddl$;
 end if;
end
$test$;
set local role authenticated;
select is(pg_temp.change('image','{"key":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","alt":"Sample","position":0}'),'ok','attach processed image');
select is(pg_temp.change('publish',pg_temp.primary_sku()),'ok','published');
select is(pg_temp.change('variant','{}'),'draft','live edits blocked');
select throws_ok('select * from public.catalog_audit','42501',null,'raw records private');
select throws_ok('update public.products set title=null','42501',null,'no direct writes');
set local role anon;
select is((select price_minor from public.storefront_variants),1005::bigint,'live price');
select is((select media->0->>'alt' from public.storefront_variants),'Sample','gallery published');
set local role authenticated;
select is(pg_temp.change('draft','{}'),'ok','unpublish');
select is(pg_temp.change('archive','{}'),'ok','soft archive');
reset role;
select is((select count(*) from public.products where archived_at is not null),1::bigint,'record retained');
select ok((select count(*) from public.catalog_audit where actor_id=auth.uid())>=7,'attributed audit');
select * from finish();
rollback;