-- Only explicitly scheduled public offers may be advertised.
alter table public.coupons add column advertised boolean not null default false;
create index public_offer_schedule on public.coupons(starts_at desc,code) where advertised and enabled;

create function public.current_offer() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('code',code,'amountMinor',amount_minor,'minimumMinor',minimum_minor)
 from public.coupons where advertised and enabled and uses<max_uses
 and starts_at<=statement_timestamp() and ends_at>statement_timestamp()
 order by starts_at desc,code limit 1
$$;
revoke all on function public.current_offer() from public,anon,authenticated,service_role;
grant execute on function public.current_offer() to anon,authenticated;

create function public.check_discount_staff() returns void language plpgsql security invoker set search_path='' as $$
begin
 if auth.uid() is null or auth.jwt()->>'aal' is distinct from 'aal2'
 or coalesce(auth.jwt()->>'is_anonymous','false')<>'false'
 or exists(select from unnest(array['admin.access','discounts.manage']) required(permission)
 where not exists(select from public.staff_memberships m join public.staff_roles r on r.id=m.role_id
 join public.staff_permissions p on p.role_id=r.id where m.user_id=auth.uid() and m.archived_at is null
 and r.archived_at is null and p.archived_at is null and p.permission=required.permission))
 then raise insufficient_privilege; end if;
end;
$$;
revoke all on function public.check_discount_staff() from public,anon,authenticated,service_role;

create function public.discount_schedule(page_no integer) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform public.check_discount_staff();
 if page_no is null or page_no not between 1 and 99999 then raise invalid_parameter_value; end if;
 return (select coalesce(jsonb_agg(x order by starts_at desc,code),'[]'::jsonb) from (
 select code,amount_minor,minimum_minor,starts_at,ends_at,uses,max_uses,
 case when not enabled then 'Stopped' when ends_at<=now() then 'Ended'
 when uses>=max_uses then 'Used up' when starts_at>now() then 'Scheduled' else 'Live' end as status
 from public.coupons where advertised order by starts_at desc,code limit 21 offset (page_no-1)*20) x);
end;
$$;
revoke all on function public.discount_schedule(integer) from public,anon,authenticated,service_role;
grant execute on function public.discount_schedule(integer) to authenticated;

create function public.change_discount(op text,token text,amount bigint default null,minimum bigint default null,
 begins timestamptz default null,expires timestamptz default null,cap integer default null)
returns text language plpgsql security definer set search_path='' as $$
declare saved public.coupons%rowtype;
begin
 perform public.check_discount_staff();
 if token is null or token collate "C" !~ '^[A-Z0-9][A-Z0-9_-]{2,31}$' then return 'invalid'; end if;
 if op='schedule' then
   if (amount between 100 and 9999999900 and minimum between amount+100 and 99999999900
     and amount%100=0 and minimum%100=0 and cap between 1 and 1000000
     and isfinite(begins) and isfinite(expires) and begins<expires and expires>clock_timestamp()) is not true
   then return 'invalid'; end if;
   insert into public.coupons(code,amount_minor,minimum_minor,starts_at,ends_at,max_uses,enabled,advertised)
   values(token,amount,minimum,begins,expires,cap,true,true)
   on conflict(code) do nothing returning * into saved;
   if not found then return 'duplicate'; end if;
 elsif op='stop' then
   update public.coupons set enabled=false where code=token and advertised and enabled returning * into saved;
   if not found then return 'stale'; end if;
 else return 'invalid'; end if;
 insert into public.staff_access_audit(entity,entity_id,operation,next_data)
 values('event_discount',gen_random_uuid(),op,to_jsonb(saved));
 return 'ok';
end;
$$;
revoke all on function public.change_discount(text,text,bigint,bigint,timestamptz,timestamptz,integer) from public,anon,authenticated,service_role;
grant execute on function public.change_discount(text,text,bigint,bigint,timestamptz,timestamptz,integer) to authenticated;
