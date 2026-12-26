-- Only processed, public WebP renditions belong in this projection.
alter table public.product_variants add constraint variants_product_pair unique(product_id,id);
create table public.product_media (
 id uuid primary key default gen_random_uuid(),
 product_id uuid not null references public.products(id),
 variant_id uuid,
 foreign key(product_id,variant_id) references public.product_variants(product_id,id),
 storage_key text not null unique check(storage_key ~ '^[a-f0-9]{32}$'),
 alt_text text not null check(length(btrim(alt_text)) between 1 and 180 and alt_text ~ '[^[:space:]]'),
 sort_order integer not null check(sort_order between 0 and 5),
 created_at timestamptz not null default now(),
 archived_at timestamptz
);
create unique index media_position on public.product_media(product_id,variant_id,sort_order) nulls not distinct where archived_at is null;
alter table public.product_media enable row level security;
revoke all on public.product_media from public,anon,authenticated,service_role;
grant select(product_id,variant_id,storage_key,alt_text,sort_order) on public.product_media to anon,authenticated;
create policy published_media on public.product_media for select to anon,authenticated using (
 archived_at is null and exists(select 1 from public.products p where p.id=product_media.product_id)
 and (variant_id is null or exists(select 1 from public.product_variants v where v.id=product_media.variant_id))
);
create or replace view public.storefront_variants with (security_invoker=true) as
select p.slug,p.title,p.description,p.short_description,p.published_at,c.slug as category,c.name as category_name,
 v.sku,v.options,v.price_minor,v.id=p.primary_variant_id as is_primary,a.in_stock,
 coalesce((select jsonb_agg(jsonb_build_object('key',m.storage_key,'alt',m.alt_text)
 order by m.variant_id is null,m.sort_order)
 from public.product_media m where m.product_id=p.id and (m.variant_id=v.id or m.variant_id is null)), '[]'::jsonb) as media
from public.products p join public.categories c on p.category_id=c.id
join public.product_variants v on p.id=v.product_id
join public.variant_availability a on v.id=a.variant_id;
