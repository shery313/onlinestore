alter table public.stock_balances add column low_stock_threshold integer check(low_stock_threshold>=0);
grant select(low_stock_threshold) on public.stock_balances to authenticated;

create table public.inventory_adjustments(
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null unique,
 variant_id uuid not null references public.stock_balances(variant_id),
 actor_id uuid not null references auth.users(id),
 kind text not null check(kind in ('receipt','correction','threshold')),
 amount integer not null,
 reason text not null check(length(reason) between 1 and 300),
 previous_version bigint not null,
 previous_on_hand integer not null,
 previous_threshold integer,
 created_at timestamptz not null default clock_timestamp(),
 unique(variant_id,previous_version)
);
create index adjustments_actor_idx on public.inventory_adjustments(actor_id);
create index threshold_history_idx on public.inventory_adjustments(variant_id,created_at desc,id) where kind='threshold';
alter table public.inventory_adjustments enable row level security;
revoke all on public.inventory_adjustments from public,anon,authenticated,service_role;
create trigger protect_adjustments before update or delete on public.inventory_adjustments
 for each row execute function public.protect_order_event();

create function public.check_inventory_staff(writing boolean) returns void
language plpgsql security invoker set search_path='' as $$
begin
 if auth.uid() is null or auth.jwt()->>'aal' is distinct from 'aal2'
 or coalesce(auth.jwt()->>'is_anonymous','false')<>'false'
 or exists (
   select from unnest(case when writing then array['admin.access','inventory.read','inventory.adjust']
     else array['admin.access','inventory.read'] end) required(permission)
   where not exists (
    select from public.staff_memberships m join public.staff_roles r on r.id=m.role_id
    join public.staff_permissions p on p.role_id=r.id
    where m.user_id=auth.uid() and m.archived_at is null and r.archived_at is null
      and p.archived_at is null and p.permission=required.permission
   )
 ) then raise insufficient_privilege; end if;
end;
$$;
revoke all on function public.check_inventory_staff(boolean) from public,anon,authenticated,service_role;

create function public.adjust_inventory(item uuid, expected_version bigint, request_key uuid,
 operation text, units integer, note text) returns text
language plpgsql security definer set search_path='' as $$
declare b public.stock_balances%rowtype; prior public.inventory_adjustments%rowtype; adjustment uuid;
begin
 perform public.check_inventory_staff(true);
 if request_key is null or expected_version is null or expected_version<0 or units is null
 or operation is null or operation not in ('receipt','correction','threshold')
 or note is null or note !~ '[^[:space:]]' or length(note)>300
 or (operation='receipt' and units<=0) or (operation='correction' and units=0)
 or (operation='threshold' and units<0) then return 'invalid'; end if;
 select s.* into b from public.stock_balances s join public.product_variants v on v.id=s.variant_id
 where s.variant_id=item and v.archived_at is null for update of s for share of v;
 if not found then return 'stale'; end if;
 select * into prior from public.inventory_adjustments where request_id=request_key;
 if found then
   if prior.actor_id=auth.uid() and prior.variant_id=item and prior.previous_version=expected_version
     and prior.kind=operation and prior.amount=units and prior.reason=note then return 'ok'; end if;
   return 'stale';
 end if;
 if b.version<>expected_version then return 'stale'; end if;
 if operation='threshold' then
   if units=b.low_stock_threshold then return 'unchanged'; end if;
 elsif b.on_hand_qty::bigint+units not between b.reserved_qty and 2147483647 then
   return 'range';
 end if;
 insert into public.inventory_adjustments(request_id,variant_id,actor_id,kind,amount,reason,
   previous_version,previous_on_hand,previous_threshold)
 values(request_key,item,auth.uid(),operation,units,note,b.version,b.on_hand_qty,b.low_stock_threshold)
 returning id into adjustment;
 if operation='threshold' then
   update public.stock_balances set low_stock_threshold=units,version=version+1,updated_at=clock_timestamp()
   where variant_id=item;
 else
   insert into public.stock_ledger(variant_id,movement,on_hand_delta,reason,reference_id,created_at)
   values(item,operation,units,note,adjustment,clock_timestamp());
 end if;
 return 'ok';
exception when unique_violation then return 'stale';
end;
$$;

create function public.inventory_history(item uuid,page_no integer default 1) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform public.check_inventory_staff(false);
 if page_no is null or page_no not between 1 and 99999 then raise invalid_parameter_value; end if;
 return (select jsonb_build_object('sku',v.sku,'on_hand',b.on_hand_qty,'reserved',b.reserved_qty,
  'threshold',b.low_stock_threshold,'version',b.version::text,
  'entries',coalesce((select jsonb_agg(e order by e.at desc,e.id) from (
   select l.id,l.created_at as at,l.movement as kind,l.on_hand_delta as delta,l.reserved_delta as reserved,
    l.reference_id as reference,a.actor_id,a.reason,a.previous_on_hand as before,null::integer as threshold
   from public.stock_ledger l left join public.inventory_adjustments a on a.id=l.reference_id and a.variant_id=l.variant_id
   where l.variant_id=item
   union all
   select a.id,a.created_at,a.kind,0,0,a.id,a.actor_id,a.reason,a.previous_threshold,a.amount
   from public.inventory_adjustments a where a.variant_id=item and a.kind='threshold'
   order by at desc,id limit 21 offset (page_no-1)*20
  ) e),'[]'::jsonb))
 from public.stock_balances b join public.product_variants v on v.id=b.variant_id
 where b.variant_id=item and v.archived_at is null);
end;
$$;
revoke all on function public.adjust_inventory(uuid,bigint,uuid,text,integer,text),public.inventory_history(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.adjust_inventory(uuid,bigint,uuid,text,integer,text),public.inventory_history(uuid,integer) to authenticated;
