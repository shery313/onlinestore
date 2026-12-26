-- No customer, order or staff identifiers in the public projection.
create table public.reviews(
 id uuid primary key default gen_random_uuid(),
 product_id uuid not null references public.products(id),
 customer_id uuid not null references auth.users(id),
 order_id uuid not null references public.orders(id),
 rating smallint not null check(rating between 1 and 5),
 body text not null check(char_length(body) between 10 and 800),
 status text not null default 'pending' check(status in('pending','approved','rejected','reported')),
 created_at timestamptz not null default now(),
 unique(customer_id,product_id)
);
create index reviews_public_idx on public.reviews(product_id,status,created_at desc);
create index reviews_moderation_idx on public.reviews(status,created_at);
create table public.review_reports(
 customer_id uuid not null references auth.users(id),
 review_id uuid not null references public.reviews(id),
 created_at timestamptz not null default now(),
 primary key(customer_id,review_id)
);
alter table public.reviews enable row level security;
alter table public.review_reports enable row level security;
revoke all on public.reviews,public.review_reports from public,anon,authenticated,service_role;

create function public.product_reviews(item text,page_no integer default 1) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare pid uuid;
begin
 if page_no is null or page_no not between 1 and 10000 then raise invalid_parameter_value;end if;
 select id into pid from public.products where slug=item and archived_at is null and published_at<=now();
 return (select jsonb_build_object('count',count(*),'average',round(avg(rating),1),
 'rows',coalesce((select jsonb_agg(r order by r.created_at desc,r.id) from
 (select id,rating,body,created_at from public.reviews where product_id=pid and status='approved'
 order by created_at desc,id limit 5 offset (page_no-1)*5) r),'[]'::jsonb))
 from public.reviews where product_id=pid and status='approved');
end;
$$;
revoke all on function public.product_reviews(text,integer) from public,anon,authenticated,service_role;
grant execute on function public.product_reviews(text,integer) to anon,authenticated;

create function public.customer_review(op text,item text,stars integer default null,comment_text text default null,review_key uuid default null)
returns text language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();pid uuid;purchase uuid;
begin
 if actor is null or coalesce(auth.jwt()->>'is_anonymous','false')<>'false' then raise insufficient_privilege;end if;
 select id into pid from public.products where slug=item and archived_at is null and published_at<=now();
 if pid is null then return 'invalid';end if;
 perform pg_advisory_xact_lock(hashtextextended('reviews/'||actor::text,0));
 if op='report' then
  if (select count(*) from public.review_reports where customer_id=actor and created_at>now()-interval '24 hours')>=10 then return 'limited';end if;
  perform 1 from public.reviews where id=review_key and product_id=pid and customer_id<>actor and status='approved' for update;
  if not found then return 'invalid';end if;
  insert into public.review_reports(customer_id,review_id) values(actor,review_key) on conflict do nothing;
  if not found then return 'duplicate';end if;
  update public.reviews set status='reported' where id=review_key;
  return 'reported';
 end if;
 if op is distinct from 'submit' or stars is null or stars not between 1 and 5 or comment_text is null
 or char_length(btrim(comment_text)) not between 10 and 800 or comment_text ~ '[[:cntrl:]]'
 or comment_text ~* '(https?://|www[.]|@|[0-9]{7,})' then return 'invalid';end if;
 if (select count(*) from public.reviews where customer_id=actor and created_at>now()-interval '24 hours')>=5 then return 'limited';end if;
 select o.id into purchase from public.orders o join public.order_items i on i.order_id=o.id
 join public.product_variants v on v.id=i.variant_id
 where o.customer_id=actor and o.status='delivered' and v.product_id=pid
 order by o.created_at desc limit 1 for share of o;
 if not found then return 'unverified';end if;
 insert into public.reviews(customer_id,product_id,order_id,rating,body) values(actor,pid,purchase,stars,btrim(comment_text))
 on conflict(customer_id,product_id) do nothing;
 if not found then return 'duplicate';end if;
 return 'submitted';
end;
$$;
revoke all on function public.customer_review(text,text,integer,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.customer_review(text,text,integer,text,uuid) to authenticated;

create function public.moderate_reviews(op text,review_key uuid default null,expected text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or auth.jwt()->>'aal' is distinct from 'aal2'
 or coalesce(auth.jwt()->>'is_anonymous','false')<>'false'
 or exists(select from unnest(array['admin.access','reviews.manage']) required(permission)
 where not exists(select from public.staff_memberships m join public.staff_roles r on r.id=m.role_id
 join public.staff_permissions p on p.role_id=r.id where m.user_id=auth.uid() and m.archived_at is null
 and r.archived_at is null and p.archived_at is null and p.permission=required.permission))
 then raise insufficient_privilege; end if;
 if op='queue' then
 return (select coalesce(jsonb_agg(x order by x.created_at,x.id),'[]'::jsonb) from
 (select r.id,r.body,r.status,r.rating,r.created_at,p.title from public.reviews r join public.products p on p.id=r.product_id
 where r.status in ('pending','reported') and r.customer_id<>auth.uid() order by r.created_at,r.id limit 20) x);
 end if;
 if op is null or op not in ('approved','rejected') then raise invalid_parameter_value;end if;
 update public.reviews set status=op where id=review_key and status=expected and status in('pending','reported') and customer_id<>auth.uid();
 if not found then return '"stale"';end if;
 insert into public.staff_access_audit(entity,entity_id,operation,previous_data,next_data)
 values('review',review_key,op,jsonb_build_object('status',expected),jsonb_build_object('status',op));
 return '"ok"';
end;
$$;
revoke all on function public.moderate_reviews(text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.moderate_reviews(text,uuid,text) to authenticated;
