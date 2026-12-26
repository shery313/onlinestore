-- One fixed PKR discount per cart. Offers require explicit configuration and activation.
create table public.coupons (
  code text primary key check (code collate "C" ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$'),
  amount_minor bigint not null check (amount_minor between 1 and 9007199254740991),
  minimum_minor bigint not null check (minimum_minor between 0 and 9007199254740991),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at>starts_at),
  max_uses integer not null check (max_uses>0),
  uses integer not null default 0 check (uses between 0 and max_uses),
  enabled boolean not null default false
);
create table public.coupon_redemptions (
  order_id uuid primary key references public.orders(id),
  code text not null references public.coupons(code),
  amount_minor bigint not null check (amount_minor between 1 and 9007199254740991),
  redeemed_at timestamptz not null default clock_timestamp()
);
create index coupon_redemptions_code_idx on public.coupon_redemptions(code);
create trigger protect_redemptions before update or delete on public.coupon_redemptions
  for each row execute function public.protect_order_event();
alter table public.coupons enable row level security;
alter table public.coupon_redemptions enable row level security;
revoke all on public.coupons,public.coupon_redemptions from public,anon,authenticated,service_role;

-- An applied code is a preference, never a price or a claim against the usage cap.
alter table public.carts add column coupon_code text references public.coupons(code);
create index carts_coupon_idx on public.carts(coupon_code) where coupon_code is not null;

-- Covers final line removal, expiry cleanup and successful checkout in shopping-cart transactions.
create function public.clear_empty_cart_coupon() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  update public.carts c set coupon_code=null
    where c.coupon_code is not null and c.id in (select cart_id from removed_lines)
    and not exists (select 1 from public.cart_items i where i.cart_id=c.id);
  return null;
end;
$$;
revoke all on function public.clear_empty_cart_coupon() from public,anon,authenticated,service_role;
create trigger clear_empty_cart_coupon after delete on public.cart_items
  referencing old table as removed_lines for each statement execute function public.clear_empty_cart_coupon();

-- Private to the cart and checkout functions. The minimum excludes shipping.
create function public.coupon_value(candidate text, subtotal numeric) returns bigint
language sql volatile strict security invoker set search_path='' as $$
  select c.amount_minor from public.coupons c
  where c.code=candidate and c.enabled and c.uses<c.max_uses
    and c.starts_at<=clock_timestamp() and clock_timestamp()<c.ends_at
    and subtotal>=c.minimum_minor and subtotal>c.amount_minor and subtotal<=9007199254740991
$$;
revoke all on function public.coupon_value(text,numeric) from public,anon,authenticated,service_role;

create function public.cart_coupon(guest_token text, operation text, code text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  basket public.carts%rowtype;
  candidate text;
  lines jsonb;
  subtotal numeric;
  deduction bigint;
begin
  if (actor is null and (guest_token is null or guest_token !~ '^[a-f0-9]{64}$'))
     or (actor is not null and guest_token is not null) then raise insufficient_privilege; end if;
  if operation is null or operation not in ('read','apply','remove')
     or (operation<>'apply' and code is not null) then return '{"error":"invalid"}'; end if;
  select * into basket from public.carts
    where customer_id=actor or guest_hash=sha256(convert_to(guest_token,'UTF8')) for update;
  if not found or basket.expires_at<=now() then return '{"error":"cart"}'; end if;
  -- Count even unsuccessful attempts against the cart's shared write budget.
  if operation<>'read' then
    if basket.window_start<=now()-interval '1 minute' then
      update public.carts set window_start=now(),writes=1 where id=basket.id;
    elsif basket.writes>=30 then return '{"error":"limited"}';
    else update public.carts set writes=writes+1 where id=basket.id;
    end if;
  end if;
  if operation='remove' then
    update public.carts set coupon_code=null where id=basket.id;
    return '{"code":null,"discount":0}';
  elsif operation='apply' then
    if code is null or octet_length(code)>128 then return '{"error":"coupon"}'; end if;
    candidate:=upper(btrim(code) collate "C");
    if candidate collate "C" !~ '^[A-Z0-9][A-Z0-9_-]{2,31}$' then return '{"error":"coupon"}'; end if;
  else
    candidate:=basket.coupon_code;
    if candidate is null then return '{"code":null,"discount":0}'; end if;
  end if;
  lines:=public.shopping_cart('read',guest_token)->'items';
  if jsonb_array_length(lines)=0 or exists(select 1 from jsonb_array_elements(lines) l where not (l->>'available')::boolean)
    then return '{"error":"cart"}'; end if;
  select sum((l->>'price')::numeric*(l->>'quantity')::integer) into subtotal from jsonb_array_elements(lines) l;
  deduction:=public.coupon_value(candidate,subtotal);
  if deduction is null then return '{"error":"coupon"}'; end if;
  if operation='apply' then
    update public.carts set coupon_code=candidate where id=basket.id;
  end if;
  return jsonb_build_object('code',candidate,'discount',deduction);
end;
$$;
revoke all on function public.cart_coupon(text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.cart_coupon(text,text,text) to anon,authenticated;

create or replace function public.cod_checkout(guest_token text, delivery jsonb, request_id uuid, accepted_quote text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid();
 basket public.carts%rowtype;
 rate public.shipping_rates%rowtype;
 previous public.orders%rowtype;
 placed public.orders%rowtype;
 identity_key text;
 fingerprint text;
 quote text;
 lines jsonb;
 subtotal numeric;
 deduction bigint:=0;
 payable numeric;
 terms jsonb;
begin
 if (actor is null and (guest_token is null or guest_token !~ '^[a-f0-9]{64}$'))
 or (actor is not null and guest_token is not null) then raise insufficient_privilege; end if;
 if request_id is null or delivery is null or jsonb_typeof(delivery)<>'object' or length(delivery::text)>4096
 then return '{"error":"invalid"}'; end if;
 if not (delivery ?& array['recipient_name','phone','address_line','city','region'])
 or exists(select from jsonb_each(delivery) d where jsonb_typeof(d.value)<>'string'
   or d.key not in ('recipient_name','phone','address_line','city','region','email','notes')
   or (d.key not in ('email','notes') and (delivery->>d.key) !~ '[^[:space:]]')
   or length(delivery->>d.key)>case d.key when 'phone' then 32 when 'address_line' then 500
     when 'notes' then 500 when 'email' then 254 else 120 end)
 or delivery->>'phone' !~ '^[+]?[0-9 ()-]+$'
 or length(regexp_replace(delivery->>'phone','[^0-9]','','g')) not between 7 and 15
 or (coalesce(delivery->>'email','')<>'' and delivery->>'email' !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$')
 then return '{"error":"invalid"}'; end if;
 select * into basket from public.carts where customer_id=actor or guest_hash=sha256(convert_to(guest_token,'UTF8')) for update;
 if not found or basket.expires_at<=now() then return '{"error":"cart"}'; end if;
 identity_key:=encode(sha256(convert_to(basket.id::text||request_id::text,'UTF8')),'hex');
 if accepted_quote is not null then
   if accepted_quote !~ '^[a-f0-9]{64}$' then return '{"error":"invalid"}'; end if;
   fingerprint:=encode(sha256(convert_to(delivery::text||accepted_quote,'UTF8')),'hex');
   select * into previous from public.orders where idempotency_hash=identity_key;
   if found then
     if previous.checkout_payload_hash is distinct from fingerprint then return '{"error":"changed"}'; end if;
     return jsonb_build_object('reference',previous.order_number,'status',previous.status);
   end if;
 end if;
 if basket.window_start<=now()-interval '1 minute' then
   update public.carts set window_start=now(),writes=1 where id=basket.id;
 elsif basket.writes>=30 then return '{"error":"limited"}';
 else update public.carts set writes=writes+1 where id=basket.id;
 end if;
 select * into rate from public.shipping_rates where enabled and prices_tax_inclusive
   and lower(btrim(city))=lower(btrim(delivery->>'city')) and lower(btrim(region))=lower(btrim(delivery->>'region')) for share;
 if not found then return '{"error":"zone"}'; end if;
 if accepted_quote is not null then
   perform b.variant_id from public.cart_items i
     join public.stock_balances b on b.variant_id=i.variant_id
     join public.product_variants v on v.id=i.variant_id join public.products p on p.id=v.product_id
     where i.cart_id=basket.id order by b.variant_id for update of b for share of v,p;
 end if;
 lines:=public.shopping_cart('read',guest_token)->'items';
 if jsonb_array_length(lines)=0 or exists(select from jsonb_array_elements(lines) l where not (l->>'available')::boolean)
 then return '{"error":"cart"}'; end if;
 select sum((l->>'price')::numeric*(l->>'quantity')::integer) into subtotal from jsonb_array_elements(lines) l;
 if subtotal>9007199254740991 then return '{"error":"limit"}'; end if;
 terms:=jsonb_build_array(identity_key,delivery,lines,rate.id,rate.method,rate.fee_minor);
 if basket.coupon_code is not null then
   -- Serialize final claims after the sorted inventory locks. Check time and usage after waiting.
   if accepted_quote is not null then
     perform 1 from public.coupons where code=basket.coupon_code for no key update;
   end if;
   deduction:=public.coupon_value(basket.coupon_code,subtotal);
   if deduction is null then return '{"error":"coupon"}'; end if;
   terms:=terms||jsonb_build_array(basket.coupon_code,deduction);
 end if;
 payable:=subtotal-deduction+rate.fee_minor;
 if payable>rate.cod_limit_minor or payable<=0 then return '{"error":"limit"}'; end if;
 quote:=encode(sha256(convert_to(terms::text,'UTF8')),'hex');
 if accepted_quote is null then
   return jsonb_build_object('quote',quote,'items',lines,'subtotal',subtotal,'fee',rate.fee_minor,
     'coupon',basket.coupon_code,'discount',deduction,'total',payable,'method',rate.method);
 end if;
 if quote<>accepted_quote then return '{"error":"changed"}'; end if;
 insert into public.orders(customer_id,idempotency_hash,checkout_payload_hash,shipping_method,subtotal_minor,
   discount_minor,tax_minor,shipping_minor,total_minor)
 values(actor,identity_key,fingerprint,rate.method,subtotal,deduction,0,rate.fee_minor,payable) returning * into placed;
 if basket.coupon_code is not null then
   update public.coupons set uses=uses+1 where code=basket.coupon_code;
   insert into public.coupon_redemptions(order_id,code,amount_minor)
   values(placed.id,basket.coupon_code,deduction);
 end if;
 insert into public.order_addresses(order_id,order_number,recipient_name,phone,address_line,city,region,contact_email,delivery_notes)
 values(placed.id,placed.order_number,delivery->>'recipient_name',delivery->>'phone',delivery->>'address_line',
 delivery->>'city',delivery->>'region',nullif(delivery->>'email',''),nullif(delivery->>'notes',''));
 -- Allocate in stable variant order. Differences of cumulative integer quotients
 -- distribute rounding remainders and sum to exactly the original deduction.
 with amounts as (
   select l.*,l.quantity*l.price as gross,sum(l.quantity*l.price) over (order by l.id) as running
   from jsonb_to_recordset(lines) as l(id uuid,sku text,title text,options jsonb,quantity integer,price bigint)
 ), priced as (
   select a.*,case when deduction=0 then 0::bigint else
     (div(deduction*a.running,subtotal)-div(deduction*(a.running-a.gross),subtotal))::bigint
     end as allocated from amounts a
 )
 insert into public.order_items(order_id,order_number,variant_id,sku,title,options,quantity,unit_price_minor,discount_minor,tax_minor,line_total_minor)
 select placed.id,placed.order_number,l.id,l.sku,l.title,l.options,l.quantity,l.price,l.allocated,0,l.gross-l.allocated
 from priced l;
 insert into public.stock_ledger(variant_id,movement,reserved_delta,reason,reference_id)
 select variant_id,'reserve',quantity,'COD order reservation',placed.id from public.cart_items where cart_id=basket.id order by variant_id;
 insert into public.outbox_events(order_id,event_type) values(placed.id,'order.created.v1');
 delete from public.cart_items where cart_id=basket.id;
 return jsonb_build_object('reference',placed.order_number,'status',placed.status);
end;
$$;
revoke all on function public.cod_checkout(text,jsonb,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.cod_checkout(text,jsonb,uuid,text) to anon,authenticated;
