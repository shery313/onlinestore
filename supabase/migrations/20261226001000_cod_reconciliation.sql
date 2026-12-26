-- Record evidence without authorizing transfers or mutating fulfilment.
create table public.cod_reconciliations(
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.orders(id),
 stage text not null check(stage in ('collected_by_courier','remitted_to_store')),
 reference text not null check(length(reference) between 1 and 160),
 reported_minor bigint not null check(reported_minor between 0 and 9007199254740991),
 expected_minor bigint not null,
 actor_id uuid not null references auth.users(id),
 created_at timestamptz not null default clock_timestamp(),
 unique(order_id,stage,reference,reported_minor)
);
create index cod_actor_idx on public.cod_reconciliations(actor_id);
create index cod_order_idx on public.cod_reconciliations(order_id,created_at desc);
alter table public.cod_reconciliations enable row level security;
revoke all on public.cod_reconciliations from public,anon,authenticated,service_role;
create trigger protect_reconciliations before update or delete on public.cod_reconciliations
 for each row execute function public.protect_order_event();

create function public.check_cod_staff(writing boolean) returns void
language plpgsql security invoker set search_path='' as $$
begin
 perform public.check_order_staff(false);
 if not exists(select from public.staff_memberships m join public.staff_roles r on r.id=m.role_id
   join public.staff_permissions p on p.role_id=r.id
   where m.user_id=auth.uid() and m.archived_at is null and r.archived_at is null
     and p.archived_at is null and p.permission='cod.read') then raise insufficient_privilege; end if;
 if writing and not exists(select from public.staff_memberships m join public.staff_roles r on r.id=m.role_id
   join public.staff_permissions p on p.role_id=r.id
   where m.user_id=auth.uid() and m.archived_at is null and r.archived_at is null
     and p.archived_at is null and p.permission='cod.reconcile') then raise insufficient_privilege; end if;
end;
$$;
revoke all on function public.check_cod_staff(boolean) from public,anon,authenticated,service_role;

create function public.record_cod(ref text, step_name text, reported bigint, evidence text)
returns text language plpgsql security definer set search_path='' as $$
declare o public.orders%rowtype;
begin
 perform public.check_cod_staff(true);
 if step_name is null or step_name not in ('collected_by_courier','remitted_to_store')
   or reported is null or reported not between 0 and 9007199254740991
   or evidence is null or length(evidence)>160 or evidence !~ '[^[:space:]]' or evidence ~ '[[:cntrl:]]'
 then return 'invalid'; end if;
 evidence:=btrim(evidence);
 select * into o from public.orders where order_number=ref and archived_at is null and status='delivered' for update;
 if not found then return 'stale'; end if;
 if exists(select from public.payment_records where order_id=o.id and status=step_name) then
   if exists(select from public.payment_records where order_id=o.id and status=step_name and reference=evidence and amount_minor=reported)
     then return 'ok'; end if;
   return 'stale';
 end if;
 if not exists(select from public.payment_records where order_id=o.id and status=
   case step_name when 'remitted_to_store' then 'collected_by_courier' else 'pending_collection' end)
 then return 'stale'; end if;
 insert into public.cod_reconciliations(order_id,stage,reference,reported_minor,expected_minor,actor_id)
 values(o.id,step_name,evidence,reported,o.total_minor,auth.uid()) on conflict do nothing;
 if reported<>o.total_minor then return 'mismatch'; end if;
 insert into public.payment_records(order_id,order_number,status,amount_minor,reference)
 values(o.id,ref,step_name,o.total_minor,evidence);
 insert into public.outbox_events(order_id,event_type) values(o.id,'cod.'||step_name||'.v1');
 return 'ok';
end;
$$;

create function public.cod_report(ref text default null, state_filter text default null, page_no integer default 1)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare report jsonb;
begin
 perform public.check_cod_staff(false);
 if page_no is null or page_no not between 1 and 99999 then raise invalid_parameter_value; end if;
 with balances as (
   select o.id,o.order_number,o.total_minor,o.updated_at,
    coalesce(r.status,c.status,'pending_collection') as status,
    c.reference as collection_ref,c.created_at as collected_at,
    r.reference as remittance_ref,r.created_at as remitted_at,
    exists(select from public.cod_reconciliations e where e.order_id=o.id
     and e.reported_minor<>e.expected_minor and r.id is null
     and e.stage=case when c.id is null then 'collected_by_courier' else 'remitted_to_store' end) as mismatch
   from public.orders o
   left join public.payment_records c on c.order_id=o.id and c.status='collected_by_courier'
   left join public.payment_records r on r.order_id=o.id and r.status='remitted_to_store'
   where o.status='delivered' and o.archived_at is null
 ), page_rows as (
   select * from balances where (ref is null or order_number=ref)
    and (state_filter is null or status=state_filter or (state_filter='mismatch' and mismatch))
   order by updated_at desc,order_number desc limit 21 offset (page_no-1)*20
 )
 select jsonb_build_object(
   'pending',coalesce(sum(total_minor) filter(where status='pending_collection'),0)::text,
   'collected',coalesce(sum(total_minor) filter(where status<>'pending_collection'),0)::text,
   'outstanding',coalesce(sum(total_minor) filter(where status='collected_by_courier'),0)::text,
   'remitted',coalesce(sum(total_minor) filter(where status='remitted_to_store'),0)::text,
   'rows',coalesce((select jsonb_agg((to_jsonb(p)-'id') || jsonb_build_object('exception',
      (select jsonb_build_object('amount',e.reported_minor,'reference',e.reference,'at',e.created_at,'stage',e.stage)
       from public.cod_reconciliations e where e.order_id=p.id and e.reported_minor<>e.expected_minor
       order by e.created_at desc limit 1)) order by p.updated_at desc,p.order_number desc) from page_rows p),'[]'::jsonb)
 ) into report from balances;
 return report;
end;
$$;
revoke all on function public.record_cod(text,text,bigint,text),public.cod_report(text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.record_cod(text,text,bigint,text),public.cod_report(text,text,integer) to authenticated;
