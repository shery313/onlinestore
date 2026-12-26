-- Balances start empty. An inserted movement updates one row in the same transaction.
create table public.stock_balances (
  variant_id uuid primary key references public.product_variants(id) on delete restrict,
  on_hand_qty integer not null default 0 check(on_hand_qty>=0),
  reserved_qty integer not null default 0 check(reserved_qty between 0 and on_hand_qty),
  available_qty integer generated always as (on_hand_qty-reserved_qty) stored,
  version bigint not null default 0 check(version>=0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.stock_ledger (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.stock_balances(variant_id) on delete restrict,
  movement text not null,
  on_hand_delta integer not null default 0,
  reserved_delta integer not null default 0,
  reason text not null check (char_length(btrim(reason)) between 1 and 300),
  reference_id uuid not null,
  actor_id uuid default auth.uid() references auth.users(id) on delete restrict,
  actor_role name not null default current_user,
  created_at timestamptz not null default now(),
  unique(variant_id,movement,reference_id),
  check (
    (movement='receipt' and on_hand_delta>0 and reserved_delta=0) or
    (movement='correction' and on_hand_delta<>0 and reserved_delta=0) or
    (movement='reserve' and on_hand_delta=0 and reserved_delta>0) or
    (movement='release' and on_hand_delta=0 and reserved_delta<0) or
    (movement='dispatch' and on_hand_delta<0 and reserved_delta=on_hand_delta)
  )
);
create index stock_ledger_history_idx on public.stock_ledger(variant_id,created_at desc,id);
create index stock_actor_idx on public.stock_ledger(actor_id);
create index stock_reference_idx on public.stock_ledger(reference_id);
create unique index stock_one_settlement_idx on public.stock_ledger(variant_id,reference_id)
  where movement in ('release','dispatch');

alter table public.stock_balances enable row level security;
alter table public.stock_ledger enable row level security;
revoke all on public.stock_balances,public.stock_ledger from public,anon,authenticated,service_role;
grant select(variant_id,on_hand_qty,reserved_qty,available_qty,version,updated_at) on public.stock_balances to authenticated;
create policy inventory_read on public.stock_balances for select to authenticated using (
  exists (select 1 from public.staff_permissions where permission='inventory.read')
  and exists (select 1 from public.staff_permissions where permission='admin.access')
);
create policy inventory_skus on public.product_variants for select to authenticated using (
  archived_at is null and
  exists (select 1 from public.staff_permissions where permission='inventory.read')
  and exists (select 1 from public.staff_permissions where permission='admin.access')
);

create function public.initialize_stock() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.stock_balances(variant_id) values(new.id);
  return null;
end;
$$;
create function public.apply_stock_movement() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op <> 'INSERT' then raise exception 'Stock ledger is append-only'; end if;
  if new.movement in ('release','dispatch') and not exists (
    select 1 from public.stock_ledger
    where variant_id=new.variant_id and reference_id=new.reference_id
      and movement='reserve' and reserved_delta=-new.reserved_delta
  ) then raise exception 'Reservation mismatch' using errcode='23514'; end if;
  update public.stock_balances set
    on_hand_qty=on_hand_qty+new.on_hand_delta,
    reserved_qty=reserved_qty+new.reserved_delta,
    version=version+1, updated_at=statement_timestamp()
  where variant_id=new.variant_id;
  if not found then raise exception 'No balance for variant'; end if;
  return null;
end;
$$;
revoke all on function public.initialize_stock(),public.apply_stock_movement() from public,anon,authenticated,service_role;
create trigger stock_on_variant after insert on public.product_variants for each row execute function public.initialize_stock();
create trigger stock_movement after insert or update or delete on public.stock_ledger for each row execute function public.apply_stock_movement();
