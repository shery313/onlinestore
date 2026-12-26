-- Carts contain no prices or addresses. Guest session is one-to-one with cart.
create table public.carts (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid unique references auth.users(id),
 guest_hash bytea unique,
 check(num_nonnulls(customer_id,guest_hash)=1),
 expires_at timestamptz not null default now()+interval '7 days',
 window_start timestamptz not null default now(),
 writes integer not null default 0
);
create index carts_expiry on public.carts(expires_at);
create table public.cart_items(
 cart_id uuid not null references public.carts(id),
 variant_id uuid not null references public.product_variants(id),
 quantity integer not null check(quantity between 1 and 99),
 primary key(cart_id,variant_id)
);
create index cart_variant on public.cart_items(variant_id);
alter table public.carts enable row level security;
alter table public.cart_items enable row level security;
revoke all on public.carts, public.cart_items from public,anon,authenticated,service_role;

-- Only the verified JWT subject or a 256-bit bearer token can select a cart.
create function public.shopping_cart(
 operation text, guest_token text default null, item_id uuid default null,
 units integer default null, product_slug text default null, item_sku text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid();
 token_hash bytea;
 basket public.carts%rowtype;
 target uuid;
 amount integer;
 lines jsonb;
begin
 if actor is null then
   if guest_token is null or guest_token !~ '^[0-9a-f]{64}$' then raise insufficient_privilege; end if;
   token_hash:=sha256(convert_to(guest_token,'UTF8'));
 elsif guest_token is not null then raise insufficient_privilege;
 end if;
 if operation is null or operation not in ('read','add','update','remove') or
   (operation in ('add','update') and (units is null or units not between 1 and 99)) then
   return '{"error":"invalid"}';
 end if;
 if operation='add' then
   select v.id into target from public.product_variants v join public.products p on p.id=v.product_id
     where p.slug=product_slug and lower(v.sku)=lower(item_sku) and v.sku=item_sku
       and p.published_at<=now() and p.archived_at is null and v.active and v.archived_at is null;
   if target is null then return '{"error":"stock"}'; end if;
   insert into public.carts(customer_id,guest_hash) values(actor,token_hash) on conflict do nothing;
 else target:=item_id;
 end if;
 select * into basket from public.carts
 where customer_id=actor or guest_hash=token_hash for update;
 if not found or (basket.expires_at<=now() and operation<>'add') then
    if operation='read' then return '{"items":[]}'; end if;
    return '{"error":"expired"}';
 end if;
 if operation<>'read' then
   if basket.expires_at<=now() then
     delete from public.cart_items where cart_id=basket.id;
     update public.carts set expires_at=now()+interval '7 days' where id=basket.id;
   end if;
   if basket.window_start<=now()-interval '1 minute' then
     update public.carts set window_start=now(),writes=1 where id=basket.id;
   elsif basket.writes>=30 then return '{"error":"limited"}';
   else update public.carts set writes=writes+1 where id=basket.id;
   end if;
   select quantity into amount from public.cart_items where cart_id=basket.id and variant_id=target;
   if amount is null and operation<>'add' then return '{"error":"expired"}'; end if;
   if operation='remove' then
     delete from public.cart_items where cart_id=basket.id and variant_id=target;
   else
     if amount is null and (select count(*) from public.cart_items where cart_id=basket.id)>=30 then
       return '{"error":"full"}';
     end if;
     amount:=units+case when operation='add' then coalesce(amount,0) else 0 end;
     if amount>99 then return '{"error":"invalid"}'; end if;
     if not exists(select 1 from public.product_variants v join public.products p on p.id=v.product_id
       join public.stock_balances b on b.variant_id=v.id where v.id=target and v.active
       and v.archived_at is null and p.published_at<=now() and p.archived_at is null and b.available_qty>=amount)
       then return '{"error":"stock"}'; end if;
     insert into public.cart_items values(basket.id,target,amount)
       on conflict(cart_id,variant_id) do update set quantity=excluded.quantity;
   end if;
 end if;
 select jsonb_agg(jsonb_build_object('id',i.variant_id,'quantity',i.quantity,
   'title',live.title,'slug',live.slug,'sku',live.sku,'options',live.options,
   'price',live.price_minor,'available',coalesce(live.available_qty>=i.quantity,false))
   order by i.variant_id) into lines
 from public.cart_items i left join (
   select v.id,v.sku,v.options,v.price_minor,p.slug,p.title,b.available_qty
   from public.product_variants v join public.products p on p.id=v.product_id
   join public.stock_balances b on b.variant_id=v.id
   where v.active and v.archived_at is null and p.published_at<=now() and p.archived_at is null
 ) live on live.id=i.variant_id where i.cart_id=basket.id;
 return jsonb_build_object('items',coalesce(lines,'[]'::jsonb));
end;
$$;
revoke all on function public.shopping_cart(text,text,uuid,integer,text,text) from public,anon,authenticated,service_role;
grant execute on function public.shopping_cart(text,text,uuid,integer,text,text) to anon,authenticated;
