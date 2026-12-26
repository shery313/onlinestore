-- Stable gives every panel the same statement snapshot. Skip unauthorized scans entirely.
create function public.operations_dashboard() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 grants text[];
 result jsonb := jsonb_build_object('as_of',statement_timestamp());
begin
 if auth.uid() is null or auth.jwt()->>'aal' is distinct from 'aal2'
    or coalesce(auth.jwt()->>'is_anonymous','false')<>'false' then raise insufficient_privilege; end if;
 select array_agg(distinct p.permission) into grants
 from public.staff_memberships m join public.staff_roles r on r.id=m.role_id
 join public.staff_permissions p on p.role_id=r.id
 where m.user_id=auth.uid() and m.archived_at is null and r.archived_at is null and p.archived_at is null
 and p.permission in ('admin.access','orders.read','cod.read','inventory.read');
 if ('admin.access'=any(grants)) is not true then raise insufficient_privilege; end if;

 if 'orders.read'=any(grants) then
   select result || jsonb_build_object('stages',coalesce(jsonb_object_agg(status,n),'{}'::jsonb))
   into result from (
     select status,count(*) n from public.orders where archived_at is null group by status
   ) totals;
   if 'cod.read'=any(grants) then
     -- Same delivered-only stages as cod_report. Exclude resolved discrepancies.
     select result || jsonb_build_object('cod',jsonb_build_object(
       'pending',coalesce(sum(o.total_minor) filter(where c.id is null),0)::text,
       'outstanding',coalesce(sum(o.total_minor) filter(where c.id is not null),0)::text,
       'mismatches',count(*) filter(where exists(
         select from public.cod_reconciliations e where e.order_id=o.id and e.reported_minor<>e.expected_minor
         and e.stage=case when c.id is null then 'collected_by_courier' else 'remitted_to_store' end
       ))
     )) into result
     from public.orders o
     left join public.payment_records c on c.order_id=o.id and c.status='collected_by_courier'
     where o.status='delivered' and o.archived_at is null
     and not exists(select from public.payment_records r where r.order_id=o.id and r.status='remitted_to_store');
   end if;
 end if;

 if 'inventory.read'=any(grants) then
   with low as (
     select b.variant_id,v.sku,b.available_qty as available,b.low_stock_threshold as threshold
     from public.stock_balances b join public.product_variants v on v.id=b.variant_id
     where v.archived_at is null and b.available_qty<=b.low_stock_threshold
   )
   select result || jsonb_build_object('stock',jsonb_build_object(
     'count',(select count(*) from low),
     'items',coalesce((select jsonb_agg(t order by available,sku) from
       (select * from low order by available,sku limit 5) t),'[]'::jsonb)
   )) into result;
 end if;
 return result;
end;
$$;
revoke all on function public.operations_dashboard() from public,anon,authenticated,service_role;
grant execute on function public.operations_dashboard() to authenticated;
