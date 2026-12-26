-- FR-025. Auth supplies the owner. Clients cannot write identifiers or timestamps.
create table public.profiles (
  id uuid primary key default auth.uid() references auth.users(id) on delete restrict,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 120),
  phone text check (char_length(btrim(phone)) between 1 and 32),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

create table public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null default auth.uid() references public.profiles(id) on delete restrict,
  recipient_name text not null check (char_length(btrim(recipient_name)) between 1 and 120),
  phone text not null check (char_length(btrim(phone)) between 1 and 32),
  address_line text not null check (char_length(btrim(address_line)) between 1 and 500),
  city text not null check (char_length(btrim(city)) between 1 and 120),
  region text not null check (char_length(btrim(region)) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

create index customer_addresses_owner_idx
  on public.customer_addresses (customer_id, created_at desc, id);

alter table public.profiles enable row level security;
alter table public.customer_addresses enable row level security;

revoke all on public.profiles, public.customer_addresses from public, anon, authenticated, service_role;
grant select (id, display_name, phone, created_at, updated_at)
  on public.profiles to authenticated;
grant select (id, customer_id, recipient_name, phone, address_line, city, region, created_at, updated_at)
  on public.customer_addresses to authenticated;
grant insert (display_name, phone), update (display_name, phone)
  on public.profiles to authenticated;
grant insert (recipient_name, phone, address_line, city, region),
      update (recipient_name, phone, address_line, city, region)
  on public.customer_addresses to authenticated;

create policy profile_owner on public.profiles
  for all to authenticated
  using (id = (select auth.uid()) and archived_at is null)
  with check (id = (select auth.uid()) and archived_at is null);

-- The parent profile policy also blocks address access after profile archival.
create policy address_owner on public.customer_addresses
  for all to authenticated
  using (
    customer_id = (select auth.uid()) and archived_at is null
    and exists (select 1 from public.profiles p where p.id = customer_id)
  )
  with check (
    customer_id = (select auth.uid()) and archived_at is null
    and exists (select 1 from public.profiles p where p.id = customer_id)
  );

create function public.touch_customer_updated_at() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  new.updated_at := statement_timestamp();
  return new;
end;
$$;

revoke all on function public.touch_customer_updated_at() from public, anon, authenticated, service_role;

create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_customer_updated_at();
create trigger addresses_touch before update on public.customer_addresses
  for each row execute function public.touch_customer_updated_at();
