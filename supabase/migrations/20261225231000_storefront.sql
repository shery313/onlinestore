-- Mirror only a boolean, never warehouse counts.
create table public.variant_availability(
 variant_id uuid primary key references public.product_variants(id),
 in_stock boolean not null
);
alter table public.variant_availability enable row level security;
revoke all on public.variant_availability from public,anon,authenticated,service_role;
grant select on public.variant_availability to anon,authenticated;
create policy published_availability on public.variant_availability for select to anon,authenticated
 using (exists(select 1 from public.product_variants v where v.id=variant_id));

create function public.sync_availability() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 insert into public.variant_availability(variant_id,in_stock) values(new.variant_id,new.available_qty>0)
 on conflict(variant_id) do update set in_stock=excluded.in_stock
 where variant_availability.in_stock<>excluded.in_stock;
 return null;
end;
$$;
revoke all on function public.sync_availability() from public,anon,authenticated,service_role;
create trigger availability after insert or update on public.stock_balances
 for each row execute function public.sync_availability();
insert into public.variant_availability select variant_id,available_qty>0 from public.stock_balances
on conflict(variant_id) do nothing;

create view public.storefront_variants with (security_invoker=true) as
select p.slug,p.title,p.description,p.short_description,p.published_at,c.slug as category,c.name as category_name,
 v.sku,v.options,v.price_minor,v.id=p.primary_variant_id as is_primary,a.in_stock
from public.products p join public.categories c on p.category_id=c.id
join public.product_variants v on p.id=v.product_id
join public.variant_availability a on v.id=a.variant_id;
revoke all on public.storefront_variants from public,anon,authenticated,service_role;
grant select on public.storefront_variants to anon,authenticated;
