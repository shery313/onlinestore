-- One explicitly approved tax-inclusive COD method per city/region.
create table public.shipping_rates(
 id uuid primary key default gen_random_uuid(),
 city text not null check(length(btrim(city)) between 1 and 120),
 region text not null check(length(btrim(region)) between 1 and 120),
 method text not null check(length(btrim(method)) between 1 and 100),
 fee_minor bigint not null check(fee_minor between 0 and 9007199254740991),
 cod_limit_minor bigint not null check(cod_limit_minor between 1 and 9007199254740991),
 prices_tax_inclusive boolean not null default false,
 enabled boolean not null default false
);
create unique index active_cod_zone on public.shipping_rates(lower(btrim(city)),lower(btrim(region))) where enabled;
alter table public.orders add column checkout_payload_hash text, add column shipping_method text;
alter table public.order_addresses add column contact_email text,add column delivery_notes text;
create table public.outbox_events(
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.orders(id),
 event_type text not null,
 created_at timestamptz not null default now(),
 attempts integer not null default 0,
 published_at timestamptz,
 unique(order_id,event_type)
);
create index pending_outbox on public.outbox_events(created_at) where published_at is null;
alter table public.outbox_events enable row level security;
alter table public.shipping_rates enable row level security;
revoke all on public.shipping_rates,public.outbox_events from public,anon,authenticated,service_role;

create function public.cod_checkout(guest_token text, delivery jsonb, request_id uuid, accepted_quote text default null)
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
 if subtotal+rate.fee_minor>rate.cod_limit_minor or subtotal+rate.fee_minor<=0 then return '{"error":"limit"}'; end if;
 quote:=encode(sha256(convert_to(jsonb_build_array(identity_key,delivery,lines,rate.id,rate.method,rate.fee_minor)::text,'UTF8')),'hex');
 if accepted_quote is null then
   return jsonb_build_object('quote',quote,'items',lines,'subtotal',subtotal,'fee',rate.fee_minor,
     'total',subtotal+rate.fee_minor,'method',rate.method);
 end if;
 if quote<>accepted_quote then return '{"error":"changed"}'; end if;
 insert into public.orders(customer_id,idempotency_hash,checkout_payload_hash,shipping_method,subtotal_minor,
   discount_minor,tax_minor,shipping_minor,total_minor)
 values(actor,identity_key,fingerprint,rate.method,subtotal,0,0,rate.fee_minor,subtotal+rate.fee_minor) returning * into placed;
 insert into public.order_addresses(order_id,order_number,recipient_name,phone,address_line,city,region,contact_email,delivery_notes)
 values(placed.id,placed.order_number,delivery->>'recipient_name',delivery->>'phone',delivery->>'address_line',
 delivery->>'city',delivery->>'region',nullif(delivery->>'email',''),nullif(delivery->>'notes',''));
 insert into public.order_items(order_id,order_number,variant_id,sku,title,options,quantity,unit_price_minor,discount_minor,tax_minor,line_total_minor)
 select placed.id,placed.order_number,l.id,l.sku,l.title,l.options,l.quantity,l.price,0,0,l.quantity*l.price
 from jsonb_to_recordset(lines) as l(id uuid,sku text,title text,options jsonb,quantity integer,price bigint);
 insert into public.stock_ledger(variant_id,movement,reserved_delta,reason,reference_id)
 select variant_id,'reserve',quantity,'COD order reservation',placed.id from public.cart_items where cart_id=basket.id order by variant_id;
 insert into public.outbox_events(order_id,event_type) values(placed.id,'order.created.v1');
 delete from public.cart_items where cart_id=basket.id;
 return jsonb_build_object('reference',placed.order_number,'status',placed.status);
end;
$$;
revoke all on function public.cod_checkout(text,jsonb,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.cod_checkout(text,jsonb,uuid,text) to anon,authenticated;
