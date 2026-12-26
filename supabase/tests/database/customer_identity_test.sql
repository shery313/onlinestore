-- Run only in an isolated Supabase database. All fixtures roll back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002');

set local role anon;
select throws_ok('select display_name from public.profiles', '42501', null, 'anon cannot read names');
select throws_ok('select address_line from public.customer_addresses', '42501', null, 'anon cannot read addresses');
select ok(not has_any_column_privilege(current_user, 'public.profiles', 'SELECT'), 'anon has no profile columns');
select ok(not has_any_column_privilege(current_user, 'public.customer_addresses', 'SELECT'), 'anon has no address columns');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
insert into public.profiles (display_name) values ('Fixture A');
insert into public.customer_addresses (recipient_name, phone, address_line, city, region)
  values ('Fixture A', '000', 'Synthetic A', 'City A', 'Region A');
select is((select id from public.profiles), auth.uid(), 'A owns profile');
select is((select customer_id from public.customer_addresses), auth.uid(), 'A owns address');
select throws_ok($$update public.profiles set display_name = '  '$$, '23514', null, 'blank display name rejected');
select throws_ok($$update public.customer_addresses set city = '  '$$, '23514', null, 'blank city rejected');
select throws_ok('update public.profiles set id = gen_random_uuid()', '42501', null, 'no profile reassignment');

set local request.jwt.claims = '{"role":"authenticated"}';
select is((select count(*) from public.profiles), 0::bigint, 'missing subject cannot see profiles');
select is((select count(*) from public.customer_addresses), 0::bigint, 'missing subject cannot see addresses');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select count(*) from public.profiles), 0::bigint, 'B cannot see A profile');
select is((select count(*) from public.customer_addresses), 0::bigint, 'B cannot see A address');
update public.profiles set display_name = 'Forbidden';
update public.customer_addresses set city = 'Forbidden';
select throws_ok($$insert into public.customer_addresses (customer_id, recipient_name, phone, address_line, city, region)
  values ('00000000-0000-4000-8000-000000000001','B','000','Line','City','Region')$$,
  '42501', null, 'cannot forge ownership');
insert into public.profiles (display_name) values ('Fixture B');
insert into public.customer_addresses (recipient_name, phone, address_line, city, region)
  values ('Fixture B', '000', 'Synthetic B', 'City B', 'Region B');
update public.profiles set display_name = 'Edited B';
update public.customer_addresses set city = 'Edited city';
select is((select display_name from public.profiles), 'Edited B', 'B edits own profile');
select is((select city from public.customer_addresses), 'Edited city', 'B edits own address');
update public.profiles set display_name = 'Outdated' where id = auth.uid() and updated_at = '2000-01-01T00:00:00Z';
update public.customer_addresses set city = 'Outdated' where customer_id = auth.uid() and updated_at = '2000-01-01T00:00:00Z';
select is((select display_name from public.profiles), 'Edited B', 'stale profile edit changes nothing');
select is((select city from public.customer_addresses), 'Edited city', 'stale address edit changes nothing');
select lives_ok($$select id, recipient_name, phone, address_line, city, region, updated_at
  from public.customer_addresses where customer_id = auth.uid()
  order by created_at desc, id limit 6$$, 'address list projection and ordering permitted');
select throws_ok('update public.profiles set archived_at = now()', '42501', null, 'archive fields protected');
select throws_ok('update public.customer_addresses set customer_id = gen_random_uuid()', '42501', null, 'no reassignment');
select throws_ok('delete from public.profiles', '42501', null, 'no hard delete of profile');
select throws_ok('delete from public.customer_addresses', '42501', null, 'no hard delete of address');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select display_name from public.profiles), 'Fixture A', 'A profile unchanged and B hidden');
select is((select city from public.customer_addresses), 'City A', 'A address unchanged and B hidden');
reset role;
update public.profiles set archived_at = now() where id = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
select is((select count(*) from public.profiles), 0::bigint, 'archived profile hidden from owner');
select is((select count(*) from public.customer_addresses), 0::bigint, 'archived profile hides addresses');
reset role;
select * from finish();
rollback;
