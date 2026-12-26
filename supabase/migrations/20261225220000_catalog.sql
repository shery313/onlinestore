-- Catalog content and pricing. Clients receive read-only published projections.
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.categories(id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  slug text not null unique check (length(slug) <= 120 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  sort_order integer not null default 0,
  published boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not published or archived_at is null),
  unique (id,published),
  -- MATCH SIMPLE skips this constraint for roots and drafts.
  require_live_parent boolean generated always as (case when published then true end) stored,
  foreign key (parent_id,require_live_parent) references public.categories(id,published)
);
create index categories_parent_idx on public.categories(parent_id,sort_order,id);

create function public.guard_category_tree() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.parent_id is not null then
    perform pg_advisory_xact_lock(9037,1);
    if exists (
      with recursive ancestors(id,parent_id) as (
        select id,parent_id from public.categories where id=new.parent_id
        union
        select c.id,c.parent_id from public.categories c join ancestors a on c.id=a.parent_id
      ) select 1 from ancestors where id=new.id
    ) then raise exception 'Category cycle' using errcode='23514'; end if;
  end if;
  return null;
end;
$$;
revoke all on function public.guard_category_tree() from public,anon,authenticated,service_role;
create trigger guard_category_tree after insert or update of parent_id on public.categories
  for each row execute function public.guard_category_tree();

create table public.products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories(id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  slug text not null unique check (length(slug)<=160 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  short_description text not null default '' check (length(short_description)<=500),
  description text not null default '' check (length(description)<=30000),
  specifications jsonb not null default '{}' check (jsonb_typeof(specifications)='object'),
  brand text check (char_length(btrim(brand)) between 1 and 120),
  seo_title text,
  seo_description text,
  published_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary_variant_id uuid,
  require_live boolean generated always as (case when published_at is not null then true end) stored,
  check (published_at is null or (archived_at is null and primary_variant_id is not null
    and btrim(description)<>'' and btrim(short_description)<>'')),
  foreign key (category_id,require_live) references public.categories(id,published)
);
create index products_category_idx on public.products(category_id,published_at desc,id);
create index products_live_idx on public.products(published_at desc,id) where published_at is not null;

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  sku text not null check (sku=btrim(sku) and sku ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,79}$'),
  options jsonb not null default '{}' check (jsonb_typeof(options)='object' and length(options::text)<=1000),
  price_minor bigint not null check (price_minor between 0 and 9007199254740991),
  compare_at_minor bigint check (compare_at_minor between price_minor and 9007199254740991),
  currency_code text not null default 'PKR' check (currency_code='PKR'),
  weight_grams integer check (weight_grams>0),
  active boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not active or archived_at is null),
  unique (product_id,id,active)
);
create unique index product_variants_sku_idx on public.product_variants(lower(sku)) where archived_at is null;
create unique index product_variants_options_idx on public.product_variants(product_id,options) where archived_at is null;
alter table public.products add constraint products_live_variant
  foreign key (id,primary_variant_id,require_live) references public.product_variants(product_id,id,active);
create index products_primary_variant_idx on public.products(primary_variant_id);

create function public.touch_catalog_record() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op='DELETE' then raise exception 'Archive catalog records instead'; end if;
  new.updated_at:=statement_timestamp();
  return new;
end;
$$;
revoke all on function public.touch_catalog_record() from public,anon,authenticated,service_role;
create trigger category_touch before update or delete on public.categories for each row execute function public.touch_catalog_record();
create trigger product_touch before update or delete on public.products for each row execute function public.touch_catalog_record();
create trigger variant_touch before update or delete on public.product_variants for each row execute function public.touch_catalog_record();

alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
revoke all on public.categories,public.products,public.product_variants from public,anon,authenticated,service_role;
grant select(id,parent_id,name,slug,sort_order) on public.categories to anon,authenticated;
grant select(id,category_id,title,slug,short_description,description,specifications,brand,seo_title,seo_description,published_at,primary_variant_id)
  on public.products to anon,authenticated;
grant select(id,product_id,sku,options,price_minor,compare_at_minor,currency_code,weight_grams)
  on public.product_variants to anon,authenticated;
create policy live_categories on public.categories for select to anon,authenticated using (published and archived_at is null);
create policy live_products on public.products for select to anon,authenticated
  using (published_at <= now() and archived_at is null);
create policy live_variants on public.product_variants for select to anon,authenticated
  using (active and archived_at is null and exists (select 1 from public.products p where p.id=product_id));
