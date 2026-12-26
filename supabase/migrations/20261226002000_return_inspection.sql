-- One final disposition per full return-to-origin shipment.
create table public.return_inspections (
 order_id uuid primary key references public.orders(id),
 accepted jsonb not null check(jsonb_typeof(accepted)='object'),
 note text not null check(length(note) between 1 and 260),
 actor_id uuid not null references auth.users(id),
 created_at timestamptz not null default clock_timestamp()
);
create index return_actor_idx on public.return_inspections(actor_id);
alter table public.return_inspections enable row level security;
revoke all on public.return_inspections from public,anon,authenticated,service_role;
create trigger protect_inspection before update or delete on public.return_inspections
 for each row execute function public.protect_order_event();

-- Block the generic fulfillment RPC from finishing an uninspected return.
create function public.require_inspection() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select from public.return_inspections where order_id=new.id) then
   raise check_violation;
 end if;
 return new;
end;
$$;
revoke all on function public.require_inspection() from public,anon,authenticated,service_role;
create trigger require_inspection before update of status on public.orders
 for each row when (new.status='returned' and old.status<>'returned')
 execute function public.require_inspection();

create function public.return_result(ref text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform public.check_order_staff(false);
 return (select jsonb_build_object('accepted',i.accepted,'at',i.created_at,'note',i.note)
 from public.return_inspections i join public.orders o on o.id=i.order_id
 where o.order_number=ref and o.archived_at is null);
end;
$$;

create function public.inspect_return(ref text, received boolean, quantities jsonb, reason_note text)
returns text language plpgsql security definer set search_path='' as $$
declare o public.orders%rowtype; prior public.return_inspections%rowtype; n integer;
begin
 perform public.check_order_staff(true);
 if not exists(select from public.staff_memberships m join public.staff_roles r on r.id=m.role_id
   join public.staff_permissions p on p.role_id=r.id
   where m.user_id=auth.uid() and m.archived_at is null and r.archived_at is null
   and p.archived_at is null and p.permission='inventory.restore') then raise insufficient_privilege; end if;
 if received is not true or jsonb_typeof(quantities) is distinct from 'object'
   or reason_note is null or length(reason_note)>260 or reason_note !~ '[^[:space:]]'
 then return 'invalid'; end if;
 select * into o from public.orders where order_number=ref and archived_at is null for update;
 if not found or o.status not in ('return_to_origin','returned') then return 'stale'; end if;
 select * into prior from public.return_inspections where order_id=o.id;
 if found then
   if prior.actor_id=auth.uid() and prior.accepted=quantities and prior.note=reason_note then return 'ok'; end if;
   return 'stale';
 end if;
 select count(*) into n from public.order_items where order_id=o.id;
 if n not between 1 and 200 or n<>(select count(*) from jsonb_object_keys(quantities))
 or n<>(select count(distinct sku) from public.order_items where order_id=o.id)
 or exists(
   select from public.order_items i where i.order_id=o.id and (
     jsonb_typeof(quantities->i.sku) is distinct from 'number'
     or (quantities->>i.sku) !~ '^[0-9]{1,10}$'
     or (quantities->>i.sku)::numeric>i.quantity
     or not exists(select from public.stock_ledger l where l.reference_id=o.id
       and l.variant_id=i.variant_id and l.movement='dispatch' and l.on_hand_delta=-i.quantity)
   )
 ) then return 'invalid'; end if;
 insert into public.return_inspections(order_id,accepted,note,actor_id)
 values(o.id,quantities,reason_note,auth.uid());
 if o.status='return_to_origin' and public.fulfill_order(ref,'return_to_origin','returned','Received and inspected')<>'ok'
 then raise check_violation; end if;
 insert into public.stock_ledger(variant_id,movement,on_hand_delta,reason,reference_id)
 select i.variant_id,'receipt',(quantities->>i.sku)::integer,'Return inspection - '||reason_note,o.id
 from public.order_items i where i.order_id=o.id and (quantities->>i.sku)::integer>0
 order by i.variant_id;
 insert into public.outbox_events(order_id,event_type) values(o.id,'return.inspected.v1');
 return 'ok';
exception when check_violation or unique_violation or invalid_text_representation or numeric_value_out_of_range then return 'invalid';
end;
$$;
revoke all on function public.return_result(text),public.inspect_return(text,boolean,jsonb,text) from public,anon,authenticated,service_role;
grant execute on function public.return_result(text),public.inspect_return(text,boolean,jsonb,text) to authenticated;
