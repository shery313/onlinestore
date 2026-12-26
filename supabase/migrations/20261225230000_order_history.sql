-- M1 read model. No order placement or mutation grants for API roles.
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique default upper(substr(replace(gen_random_uuid()::text,'-',''),1,16))
    check (order_number ~ '^[0-9A-F]{16}$'),
  customer_id uuid references auth.users(id) on delete restrict,
  idempotency_hash text not null unique check (length(idempotency_hash) between 32 and 128),
  status text not null default 'pending_confirmation' check(status in
    ('pending_confirmation','confirmed','processing','packed','shipped','delivered','cancelled','delivery_failed','return_to_origin','returned')),
  status_reason text not null default 'Order placed' check(char_length(btrim(status_reason)) between 1 and 300),
  payment_method text not null default 'cod' check(payment_method='cod'),
  currency_code text not null default 'PKR' check(currency_code='PKR'),
  subtotal_minor bigint not null check(subtotal_minor between 0 and 9007199254740991),
  discount_minor bigint not null check(discount_minor between 0 and subtotal_minor),
  tax_minor bigint not null check(tax_minor>=0),
  shipping_minor bigint not null check(shipping_minor>=0),
  total_minor bigint not null check(total_minor between 0 and 9007199254740991),
  check(total_minor=subtotal_minor-discount_minor+tax_minor+shipping_minor),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique(id,order_number)
);
create index orders_customer_idx on public.orders(customer_id,created_at desc,order_number desc);
create index orders_status_idx on public.orders(status,created_at desc);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  order_number text not null,
  foreign key (order_id,order_number) references public.orders(id,order_number),
  variant_id uuid not null references public.product_variants(id),
  sku text not null check(char_length(btrim(sku)) between 1 and 80),
  title text not null check(char_length(btrim(title)) between 1 and 200),
  options jsonb not null check(jsonb_typeof(options)='object' and length(options::text)<=1000),
  quantity integer not null check(quantity>0),
  unit_price_minor bigint not null check(unit_price_minor between 0 and 9007199254740991),
  discount_minor bigint not null check(discount_minor between 0 and unit_price_minor*quantity),
  tax_minor bigint not null check(tax_minor>=0),
  line_total_minor bigint not null check(line_total_minor between 0 and 9007199254740991),
  check(line_total_minor=unit_price_minor*quantity-discount_minor+tax_minor),
  created_at timestamptz not null default now(),
  unique(order_id,variant_id)
);
create index order_items_variant_idx on public.order_items(variant_id);
create index order_items_number_idx on public.order_items(order_number,sku);

create table public.order_addresses (
  order_id uuid primary key,
  order_number text not null unique,
  foreign key (order_id,order_number) references public.orders(id,order_number),
  recipient_name text not null check(char_length(btrim(recipient_name)) between 1 and 120),
  phone text not null check(char_length(btrim(phone)) between 1 and 32),
  address_line text not null check(char_length(btrim(address_line)) between 1 and 500),
  city text not null check(char_length(btrim(city)) between 1 and 120),
  region text not null check(char_length(btrim(region)) between 1 and 120),
  created_at timestamptz not null default now()
);

create table public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  order_number text not null,
  foreign key (order_id,order_number) references public.orders(id,order_number),
  previous_status text,
  status text not null,
  reason text not null,
  actor_id uuid default auth.uid() references auth.users(id),
  actor_role name not null default current_user,
  created_at timestamptz not null default clock_timestamp(),
  unique(order_id,status)
);
create index order_history_number_idx on public.order_status_history(order_number,created_at);
create index order_history_actor_idx on public.order_status_history(actor_id);

create table public.payment_records (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  order_number text not null,
  foreign key (order_id,order_number) references public.orders(id,order_number),
  status text not null check(status in ('pending_collection','collected_by_courier','remitted_to_store')),
  amount_minor bigint not null check(amount_minor between 0 and 9007199254740991),
  currency_code text not null default 'PKR' check(currency_code='PKR'),
  reference text check(char_length(btrim(reference)) between 1 and 160),
  actor_id uuid default auth.uid() references auth.users(id),
  actor_role name not null default current_user,
  created_at timestamptz not null default clock_timestamp(),
  unique(order_id,status),
  check(status='pending_collection' or reference is not null)
);
create index payment_records_number_idx on public.payment_records(order_number,created_at);
create index payment_records_actor_idx on public.payment_records(actor_id);

create table public.shipments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  order_number text not null,
  foreign key (order_id,order_number) references public.orders(id,order_number),
  courier text not null check(char_length(btrim(courier)) between 1 and 120),
  tracking_code text not null check(char_length(btrim(tracking_code)) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique(order_id,courier,tracking_code)
);
create index shipments_tracking_idx on public.shipments(tracking_code);
create index shipments_number_idx on public.shipments(order_number,created_at);

create function public.guard_order_transition() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if tg_op='DELETE' then raise exception 'Archive orders instead'; end if;
  if tg_op='INSERT' then
    if new.status <> 'pending_confirmation' then raise exception 'Invalid initial state' using errcode='23514'; end if;
    return new;
  end if;
  if (to_jsonb(new)-array['status','status_reason','archived_at']) is distinct from
     (to_jsonb(old)-array['status','status_reason','archived_at']) then
    raise exception 'Immutable order snapshot' using errcode='23514';
  end if;
  if new.status <> old.status then
    if new.status_reason=old.status_reason or not (case old.status
      when 'pending_confirmation' then new.status in ('confirmed','cancelled')
      when 'confirmed' then new.status in ('processing','cancelled')
      when 'processing' then new.status in ('packed','cancelled')
      when 'packed' then new.status in ('shipped','cancelled')
      when 'shipped' then new.status in ('delivered','delivery_failed','return_to_origin')
      when 'delivery_failed' then new.status='return_to_origin'
      when 'return_to_origin' then new.status='returned'
      else false end)
    then raise exception 'Invalid order transition or missing new reason' using errcode='23514'; end if;
  elsif new.status_reason<>old.status_reason then
    raise exception 'Status reason requires transition' using errcode='23514';
  end if;
  new.updated_at:=clock_timestamp();
  return new;
end;
$$;

create function public.append_order_state() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if tg_op='INSERT' then
    insert into public.payment_records(order_id,order_number,status,amount_minor)
    values(new.id,new.order_number,'pending_collection',new.total_minor);
  end if;
  if tg_op='INSERT' or new.status<>old.status then
    insert into public.order_status_history(order_id,order_number,previous_status,status,reason)
    values(new.id,new.order_number,old.status,new.status,new.status_reason);
  end if;
  return null;
end;
$$;

create function public.guard_cod_record() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.amount_minor is distinct from (select total_minor from public.orders where id=new.order_id) then
    raise exception 'COD amount mismatch' using errcode='23514';
  end if;
  if new.status<>'pending_collection' and not exists (
    select 1 from public.payment_records where order_id=new.order_id
      and status=case new.status when 'collected_by_courier' then 'pending_collection' else 'collected_by_courier' end
  ) then raise exception 'Invalid COD sequence' using errcode='23514'; end if;
  return new;
end;
$$;

create function public.protect_order_event() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  raise exception 'Order events and snapshots are append-only';
end;
$$;
revoke all on function public.guard_order_transition(), public.append_order_state(),
  public.guard_cod_record(),public.protect_order_event() from public,anon,authenticated,service_role;
create trigger order_transition before insert or update or delete on public.orders for each row execute function public.guard_order_transition();
create trigger order_events after insert or update on public.orders for each row execute function public.append_order_state();
create trigger cod_check before insert on public.payment_records for each row execute function public.guard_cod_record();
create trigger lock_items before update or delete on public.order_items for each row execute function public.protect_order_event();
create trigger lock_address before update or delete on public.order_addresses for each row execute function public.protect_order_event();
create trigger lock_history before update or delete on public.order_status_history for each row execute function public.protect_order_event();
create trigger lock_payments before update or delete on public.payment_records for each row execute function public.protect_order_event();

alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_addresses enable row level security;
alter table public.order_status_history enable row level security;
alter table public.payment_records enable row level security;
alter table public.shipments enable row level security;
revoke all on public.orders,public.order_items,public.order_addresses,public.order_status_history,
  public.payment_records,public.shipments from public,anon,authenticated,service_role;
grant select(order_number,customer_id,status,created_at,subtotal_minor,discount_minor,tax_minor,shipping_minor,total_minor,currency_code,payment_method) on public.orders to authenticated;
grant select(order_number,title,sku,options,quantity,unit_price_minor,line_total_minor,discount_minor,tax_minor) on public.order_items to authenticated;
grant select(order_number,recipient_name,address_line,city,region) on public.order_addresses to authenticated;
grant select(order_number,status,created_at) on public.order_status_history to authenticated;
grant select(order_number,status,created_at) on public.payment_records to authenticated;
grant select(order_number,courier,tracking_code,created_at) on public.shipments to authenticated;
create policy own_orders on public.orders for select to authenticated
  using (customer_id=(select auth.uid()) and archived_at is null);
create policy own_items on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.order_number=order_items.order_number));
create policy own_order_address on public.order_addresses for select to authenticated
  using (exists (select 1 from public.orders o where o.order_number=order_addresses.order_number));
create policy own_order_history on public.order_status_history for select to authenticated
  using (exists (select 1 from public.orders o where o.order_number=order_status_history.order_number));
create policy own_payments on public.payment_records for select to authenticated
  using (exists (select 1 from public.orders o where o.order_number=payment_records.order_number));
create policy own_shipments on public.shipments for select to authenticated
  using (archived_at is null and exists (select 1 from public.orders o where o.order_number=shipments.order_number));
