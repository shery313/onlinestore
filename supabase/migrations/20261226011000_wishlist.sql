-- A bounded set of customer preferences. Removing a preference never changes catalog history.
create table public.wishlists (
 customer_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 variant_id uuid not null references public.product_variants(id),
 slot smallint not null check (slot between 1 and 30),
 saved_at timestamptz not null default now(),
 primary key(customer_id,variant_id),
 unique(customer_id,slot)
);
alter table public.wishlists enable row level security;
revoke all on public.wishlists from public,anon,authenticated,service_role;
grant select,delete on public.wishlists to authenticated;
grant insert(variant_id,slot) on public.wishlists to authenticated;
create policy own_preferences on public.wishlists for select to authenticated
 using(customer_id=(select auth.uid()) and coalesce((select auth.jwt())->>'is_anonymous','false')='false');
create policy save_visible on public.wishlists for insert to authenticated
 with check(customer_id=(select auth.uid()) and coalesce((select auth.jwt())->>'is_anonymous','false')='false'
 and exists(select 1 from public.product_variants v join public.products p on p.id=v.product_id
 join public.categories c on c.id=p.category_id where v.id=variant_id));
create policy forget_own on public.wishlists for delete to authenticated
 using(customer_id=(select auth.uid()) and coalesce((select auth.jwt())->>'is_anonymous','false')='false');
