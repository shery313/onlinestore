alter table public.products add column search_document tsvector generated always as (
 setweight(to_tsvector('simple'::regconfig,title),'A') ||
 setweight(to_tsvector('simple'::regconfig,coalesce(brand,'') || ' ' || short_description),'B') ||
 setweight(to_tsvector('simple'::regconfig,description),'C')
) stored;
create index products_search_idx on public.products using gin(search_document);
grant select(search_document) on public.products to anon,authenticated;

-- Filter before picking a representative SKU. Never aggregate prices across variants.
create function public.search_catalog(
 term text default '', group_slug text default '', minimum bigint default 0,
 maximum bigint default 9007199254740991, available_only boolean default false,
 attribute_value text default '', ordering text default 'relevant', page_number integer default 1
) returns setof public.storefront_variants
language plpgsql stable security invoker set search_path='' as $$
declare
 words tsquery;
begin
 if length(term)>100 or length(group_slug)>120 or length(attribute_value)>60
    or minimum<0 or maximum>9007199254740991 or minimum>maximum
    or page_number is null or page_number not between 1 and 99999
    or ordering not in ('relevant','low','high','new')
 then raise exception 'Invalid search' using errcode='22023'; end if;
 if btrim(term)<>'' then words:=plainto_tsquery('simple',term); end if;
 return query
 with matches as (
   select distinct on (p.id) p.slug,v.sku,v.price_minor,p.published_at,
      case when words is null then 0 else ts_rank(p.search_document,words) end as score
   from public.products p join public.product_variants v on v.product_id=p.id
   join public.categories c on c.id=p.category_id
   join public.variant_availability a on a.variant_id=v.id
   where (words is null or p.search_document @@ words)
     and (group_slug='' or c.slug=group_slug)
     and v.price_minor between minimum and maximum
     and (not available_only or a.in_stock)
     and (attribute_value='' or exists (
       select 1 from jsonb_each_text(v.options) opt where lower(opt.value)=lower(attribute_value)
     ))
   order by p.id,case when ordering='low' then v.price_minor end,
     case when ordering='high' then v.price_minor end desc,
     (v.id=p.primary_variant_id) desc,v.sku
 ), ranked as (
   select m.slug,m.sku,row_number() over(order by
     case when ordering='relevant' then m.score end desc,
     case when ordering='low' then m.price_minor end,
     case when ordering='high' then m.price_minor end desc,
     m.published_at desc,m.slug) as position
   from matches m order by position limit 13 offset (page_number-1)*12
 )
 select s.* from ranked r join public.storefront_variants s on s.slug=r.slug and s.sku=r.sku order by r.position;
end;
$$;
revoke all on function public.search_catalog(text,text,bigint,bigint,boolean,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.search_catalog(text,text,bigint,bigint,boolean,text,text,integer) to anon,authenticated;
