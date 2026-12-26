begin;
create extension if not exists pgtap with schema extensions;
select plan(13);
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000001');
insert into public.staff_roles(id,name) values
 ('00000000-0000-4000-8000-000000000002','Synthetic reader'),
 ('00000000-0000-4000-8000-000000000003','Synthetic writer');
insert into public.staff_permissions(role_id,permission) values
 ('00000000-0000-4000-8000-000000000002','admin.access'),
 ('00000000-0000-4000-8000-000000000003','products.write');
insert into public.staff_memberships(role_id,user_id) values
 ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001');
select is((select count(*) from public.staff_access_audit),5::bigint,'all provisioning changes audited');
set local role anon;
select throws_ok('select permission from public.staff_permissions','42501',null,'public denied');
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal1","user_metadata":{"aal":"aal2"}}';
select is((select count(permission) from public.staff_permissions),0::bigint,'password and forged metadata insufficient');
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000004","aal":"aal2","user_metadata":{"role":"admin"}}';
select is((select count(role_id) from public.staff_memberships),0::bigint,'another user cannot see staff');
select is((select count(permission) from public.staff_permissions),0::bigint,'MFA alone insufficient');
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2"}';
select is((select permission from public.staff_permissions),'admin.access','only assigned permission');
select throws_ok('update public.staff_memberships set archived_at=null','42501',null,'no membership writes');
select throws_ok('insert into public.staff_permissions default values','42501',null,'no self grants');
select throws_ok('select * from public.staff_access_audit','42501',null,'no audit reads');
reset role;
update public.staff_permissions set archived_at=now() where permission='admin.access';
set local role authenticated;
select is((select count(permission) from public.staff_permissions),0::bigint,'archived permission denied');
reset role;
update public.staff_permissions set archived_at=null;
update public.staff_roles set archived_at=now();
set local role authenticated;
select is((select count(permission) from public.staff_permissions),0::bigint,'archived role denied');
reset role;
update public.staff_roles set archived_at=null;
update public.staff_memberships set archived_at=now();
set local role authenticated;
select is((select count(permission) from public.staff_permissions),0::bigint,'archived membership denied');
reset role;
select is((select count(*) from public.staff_access_audit where operation='UPDATE' and previous_data is not null),8::bigint,'changes include before and after');
select * from finish();
rollback;
