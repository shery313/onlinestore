-- Append only fields already granted by the catalog migration. Retain caller RLS.
create or replace view public.storefront_variants with (security_invoker=true) as
select p.slug,p.title,p.description,p.short_description,p.published_at,c.slug as category,c.name as category_name,
 v.sku,v.options,v.price_minor,v.id=p.primary_variant_id as is_primary,a.in_stock,
 coalesce((select jsonb_agg(jsonb_build_object('key',m.storage_key,'alt',m.alt_text)
 order by m.variant_id is null,m.sort_order)
 from public.product_media m where m.product_id=p.id and (m.variant_id=v.id or m.variant_id is null)), '[]'::jsonb) as media, p.seo_title, p.seo_description, p.brand,
 p.specifications->'size_guide' as size_guide,p.specifications->'pair_with' as pair_with
from public.products p join public.categories c on p.category_id=c.id
join public.product_variants v on p.id=v.product_id
join public.variant_availability a on v.id=a.variant_id;

-- Build only quoted lexemes from PostgreSQL's own text parser. Never evaluate user tsquery syntax.
create function public.suggest_catalog(term text)
returns setof public.storefront_variants
language plpgsql stable security invoker set search_path='' as $$
declare words tsquery;
begin
 if term is null or length(btrim(term)) not between 2 and 60 or term ~ '[[:cntrl:]]' then return; end if;
 select to_tsquery('simple',string_agg(quote_literal(token)||':*',' & ')) into words
 from unnest(tsvector_to_array(to_tsvector('simple',term))) as parts(token)
 having count(*) between 1 and 6 and max(length(token))>=2;
 if words is null then return; end if;
 return query
 with matches as (
 select p.slug,ts_rank(p.search_document,words) score
 from public.products p where p.search_document @@ words
 order by score desc,p.slug limit 5
 )
 select s.* from matches m join public.storefront_variants s on s.slug=m.slug and s.is_primary
 order by m.score desc,m.slug;
end;
$$;
revoke all on function public.suggest_catalog(text) from public,anon,authenticated,service_role;
grant execute on function public.suggest_catalog(text) to anon,authenticated;
