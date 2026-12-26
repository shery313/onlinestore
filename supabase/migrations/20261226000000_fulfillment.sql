alter table public.shipments add column tracking_url text check (
 length(tracking_url)<=500 and tracking_url ~ '^https://[A-Za-z0-9.-]+[.][A-Za-z]{2,}(/[^[:space:]]*)?$'
);
grant select(tracking_url) on public.shipments to authenticated;

-- Caller is a definer function, so repeat membership predicates explicitly.
create function public.check_order_staff(write_access boolean) returns void
language plpgsql security invoker set search_path='' as $$
begin
 if auth.uid() is null or auth.jwt()->>'aal' is distinct from 'aal2'
 or coalesce(auth.jwt()->>'is_anonymous','false')<>'false'
 or exists (
   select 1 from unnest(case when write_access then array['admin.access','orders.read','orders.fulfill']
     else array['admin.access','orders.read'] end) required(permission)
   where not exists (
    select from public.staff_memberships m join public.staff_roles r on r.id=m.role_id
    join public.staff_permissions p on p.role_id=r.id
    where m.user_id=auth.uid() and m.archived_at is null and r.archived_at is null
      and p.archived_at is null and p.permission=required.permission
   )
 ) then raise insufficient_privilege; end if;
end;
$$;
revoke all on function public.check_order_staff(boolean) from public,anon,authenticated,service_role;

create function public.staff_orders(ref text default null, state_filter text default null, page_no integer default 1)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare o public.orders%rowtype;
begin
 perform public.check_order_staff(false);
 if ref is null then
   if page_no is null or page_no not between 1 and 99999 then raise invalid_parameter_value; end if;
   return coalesce((select jsonb_agg(t) from (
     select order_number,status,total_minor,created_at from public.orders
     where archived_at is null and (state_filter is null or status=state_filter)
     order by created_at desc,order_number desc limit 21 offset (page_no-1)*20
   ) t),'[]'::jsonb);
 end if;
 select * into o from public.orders where order_number=ref and archived_at is null;
 if not found then return null; end if;
 return jsonb_build_object('order_number',ref,'status',o.status,'total_minor',o.total_minor,'created_at',o.created_at,
   'shipping',o.shipping_minor,'method',o.shipping_method,'subtotal',o.subtotal_minor,'discount',o.discount_minor,'tax',o.tax_minor,
   'address',(select jsonb_build_object('name',recipient_name,'phone',phone,'street',address_line,
     'city',city,'region',region,'notes',delivery_notes) from public.order_addresses where order_id=o.id),
   'items',(select jsonb_agg(jsonb_build_object('sku',sku,'title',title,'quantity',quantity,'price',unit_price_minor,'total',line_total_minor) order by sku)
     from public.order_items where order_id=o.id),
   'history',(select jsonb_agg(jsonb_build_object('status',status,'reason',reason,'at',created_at) order by created_at)
     from public.order_status_history where order_id=o.id),
   'shipment',(select jsonb_build_object('courier',courier,'code',tracking_code,'url',tracking_url)
     from public.shipments where order_id=o.id and archived_at is null order by created_at desc limit 1)
 );
end;
$$;

create function public.fulfill_order(ref text, expected text, target text, note text,
 carrier text default null, tracking text default null, link text default null)
returns text language plpgsql security definer set search_path='' as $$
declare o public.orders%rowtype;
begin
 perform public.check_order_staff(true);
 select * into o from public.orders where order_number=ref and archived_at is null for update;
 if not found then return 'stale'; end if;
 if target is null or expected is null or note is null or note !~ '[^[:space:]]' or length(note)>260 then return 'invalid'; end if;
 if target='shipped' and (coalesce(carrier,'') !~ '[^[:space:]]' or coalesce(tracking,'') !~ '[^[:space:]]'
    or length(carrier)>120 or length(tracking)>120 or length(link)>500
    or link !~ '^https://[A-Za-z0-9.-]+[.][A-Za-z]{2,}(/[^[:space:]]*)?$') then return 'invalid'; end if;
 if exists(select from public.order_status_history h where h.order_id=o.id and h.status=target
   and h.previous_status=expected and h.reason=target||' - '||note and h.actor_id=auth.uid()
   and (target<>'shipped' or exists(select from public.shipments s where s.order_id=o.id and s.courier=carrier
      and s.tracking_code=tracking and s.tracking_url is not distinct from link))) then return 'ok'; end if;
 if o.status<>expected or target=o.status then return 'stale'; end if;
 -- Existing order_transition trigger enforces every legal edge before any settlement.
 update public.orders set status=target,status_reason=target||' - '||note where id=o.id;
 if target in ('shipped','cancelled') then
   if not exists(select from public.order_items where order_id=o.id) then raise check_violation; end if;
   insert into public.stock_ledger(variant_id,movement,on_hand_delta,reserved_delta,reason,reference_id)
    select variant_id,case when target='shipped' then 'dispatch' else 'release' end,
     case when target='shipped' then -quantity else 0 end,-quantity,note,o.id
    from public.order_items where order_id=o.id order by variant_id;
 end if;
 if target='shipped' then
   insert into public.shipments(order_id,order_number,courier,tracking_code,tracking_url)
    values(o.id,ref,carrier,tracking,link);
 end if;
 insert into public.outbox_events(order_id,event_type) values(o.id,'order.'||target||'.v1');
 return 'ok';
exception when check_violation or unique_violation then return 'invalid';
end;
$$;
revoke all on function public.staff_orders(text,text,integer),public.fulfill_order(text,text,text,text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.staff_orders(text,text,integer),public.fulfill_order(text,text,text,text,text,text,text) to authenticated;
