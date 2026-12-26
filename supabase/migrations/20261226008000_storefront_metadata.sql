-- Append only fields already granted by the catalog migration. Retain caller RLS.
create or replace view public.storefront_variants with (security_invoker=true) as
select p.slug,p.title,p.description,p.short_description,p.published_at,c.slug as category,c.name as category_name,
 v.sku,v.options,v.price_minor,v.id=p.primary_variant_id as is_primary,a.in_stock,
 coalesce((select jsonb_agg(jsonb_build_object('key',m.storage_key,'alt',m.alt_text)
 order by m.variant_id is null,m.sort_order)
 from public.product_media m where m.product_id=p.id and (m.variant_id=v.id or m.variant_id is null)), '[]'::jsonb) as media, p.seo_title, p.seo_description, p.brand
from public.products p join public.categories c on p.category_id=c.id
join public.product_variants v on p.id=v.product_id
join public.variant_availability a on v.id=a.variant_id;
