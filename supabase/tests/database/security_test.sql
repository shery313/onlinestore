begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

select is_empty($$
 select relname from pg_class
 where relnamespace='public'::regnamespace and relkind in ('r','p') and not relrowsecurity
$$,'public tables require RLS');

select is_empty($$
 select relname from pg_class
 where relnamespace='public'::regnamespace and relkind='v'
 and not coalesce(reloptions @> array['security_invoker=true'],false)
$$,'public views retain caller permissions');

select is_empty($$
 select proname from pg_proc
 where pronamespace='public'::regnamespace and prosecdef
 and not coalesce(proconfig @> array['search_path=""'],false)
$$,'definer functions require an empty search path');

select is_empty($$
 select proname from pg_proc p
 cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
 where pronamespace='public'::regnamespace and prosecdef
 and a.grantee=0 and a.privilege_type='EXECUTE'
$$,'definer functions deny implicit PUBLIC execution');

select * from finish();
rollback;
