-- One fixed amount or whole percentage per cart. Optional pair required for eligibility.
alter table public.coupons alter column amount_minor drop not null,
 add column percent_off smallint check(percent_off between 1 and 99),
 add column first_product uuid references public.products(id),
 add column second_product uuid references public.products(id),
 add constraint one_discount check(num_nonnulls(amount_minor,percent_off)=1),
 add constraint complete_pair check((first_product is null and second_product is null)
 or (first_product is not null and second_product is not null and first_product<>second_product));

create table public.delivery_offer (
 singleton boolean primary key default true check(singleton),
 threshold_minor bigint check(threshold_minor between 100 and 99999999900)
);
insert into public.delivery_offer default values;
alter table public.delivery_offer enable row level security;
revoke all on public.delivery_offer from public,anon,authenticated,service_role;

create function public.set_delivery_offer(threshold bigint) returns text
language plpgsql security definer set search_path='' as $$
declare old_value bigint;
begin
 perform public.check_discount_staff();
 if threshold is not null and (threshold not between 100 and 99999999900 or threshold%100<>0) then return 'invalid';end if;
 select threshold_minor into old_value from public.delivery_offer where singleton for update;
 update public.delivery_offer set threshold_minor=threshold where singleton;
 insert into public.staff_access_audit(entity,entity_id,operation,previous_data,next_data)
 values('delivery_offer',gen_random_uuid(),'set',jsonb_build_object('threshold',old_value),jsonb_build_object('threshold',threshold));
 return 'ok';
end;
$$;
revoke all on function public.set_delivery_offer(bigint) from public,anon,authenticated,service_role;
grant execute on function public.set_delivery_offer(bigint) to authenticated;

create function public.publish_promotion(token text,amount bigint,percent_off integer,minimum bigint,
 begins timestamptz,expires timestamptz,cap integer,first_slug text,second_slug text)
returns text language plpgsql security definer set search_path='' as $$
declare a uuid;b uuid;saved public.coupons%rowtype;
begin
 perform public.check_discount_staff();
 if (token collate "C" ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$'
 and minimum between 100 and 99999999900 and minimum%100=0
 and ((amount is null and percent_off between 1 and 99) or (percent_off is null and amount between 100 and 9999999900 and amount%100=0 and amount<minimum))
 and isfinite(begins) and isfinite(expires) and begins<expires and expires>clock_timestamp()
 and cap between 1 and 1000000) is not true then return 'invalid';end if;
 if first_slug is not null or second_slug is not null then
  select id into a from public.products where slug=first_slug and archived_at is null and published_at<=now() for share;
  select id into b from public.products where slug=second_slug and archived_at is null and published_at<=now() for share;
  if a is null or b is null or a=b then return 'invalid';end if;
 end if;
 insert into public.coupons(code,amount_minor,percent_off,minimum_minor,starts_at,ends_at,max_uses,enabled,advertised,first_product,second_product)
 values(token,amount,percent_off,minimum,begins,expires,cap,true,true,a,b)
 on conflict(code) do nothing returning * into saved;
 if not found then return 'duplicate';end if;
 insert into public.staff_access_audit(entity,entity_id,operation,next_data)
 values('event_discount',gen_random_uuid(),'schedule',to_jsonb(saved));
 return 'ok';
end;
$$;
revoke all on function public.publish_promotion(text,bigint,integer,bigint,timestamptz,timestamptz,integer,text,text) from public,anon,authenticated,service_role;
grant execute on function public.publish_promotion(text,bigint,integer,bigint,timestamptz,timestamptz,integer,text,text) to authenticated;

-- Never expose private codes, hidden products, customer identities or counters.
create function public.promotion_board() returns jsonb language sql stable security definer set search_path='' as $$
select jsonb_build_object('threshold',(select threshold_minor from public.delivery_offer where singleton),
 'offers',coalesce((select jsonb_agg(item order by starts desc,token) from (
 select c.starts_at starts,c.code token,jsonb_build_object('code',c.code,'amount',c.amount_minor,'percent',c.percent_off,
 'minimum',c.minimum_minor,'ends',c.ends_at,'pair',case when a.id is null then '[]'::jsonb else
 jsonb_build_array(jsonb_build_object('slug',a.slug,'title',a.title),jsonb_build_object('slug',b.slug,'title',b.title)) end) item
 from public.coupons c
 left join public.products a on a.id=c.first_product and a.archived_at is null and a.published_at<=statement_timestamp()
 left join public.products b on b.id=c.second_product and b.archived_at is null and b.published_at<=statement_timestamp()
 where c.advertised and c.enabled and c.uses<c.max_uses and c.starts_at<=statement_timestamp() and c.ends_at>statement_timestamp()
 and (c.first_product is null or (a.id is not null and b.id is not null))
 order by c.starts_at desc,c.code limit 6) active),'[]'::jsonb))
$$;
revoke all on function public.promotion_board() from public,anon,authenticated,service_role;
grant execute on function public.promotion_board() to anon,authenticated;

create function public.promotion_value(candidate text,subtotal numeric,lines jsonb) returns bigint
language sql volatile strict security invoker set search_path='' as $$
 select value from (
 select coalesce(c.amount_minor, div(subtotal*c.percent_off,100)::bigint) as value
 from public.coupons c where c.code=candidate and c.enabled and c.uses<c.max_uses
 and c.starts_at<=clock_timestamp() and clock_timestamp()<c.ends_at
 and subtotal>=c.minimum_minor and subtotal<=9007199254740991
 and (c.first_product is null or (select count(distinct v.product_id)
 from jsonb_array_elements(lines) l join public.product_variants v on v.id=(l->>'id')::uuid
 where v.product_id in(c.first_product,c.second_product))=2)
 ) eligible where value>0 and value<subtotal
$$;
revoke all on function public.promotion_value(text,numeric,jsonb) from public,anon,authenticated,service_role;

create or replace function public.current_offer() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('code',code,'amountMinor',amount_minor,'minimumMinor',minimum_minor)
 from public.coupons where first_product is null and percent_off is null and advertised and enabled and uses<max_uses
 and starts_at<=statement_timestamp() and ends_at>statement_timestamp()
 order by starts_at desc,code limit 1
$$;
revoke all on function public.current_offer() from public,anon,authenticated,service_role;
grant execute on function public.current_offer() to anon,authenticated;

create or replace function public.discount_schedule(page_no integer) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform public.check_discount_staff();
 if page_no is null or page_no not between 1 and 99999 then raise invalid_parameter_value; end if;
 return (select coalesce(jsonb_agg(x order by starts_at desc,code),'[]'::jsonb) from (
 select code,amount_minor,percent_off,(select slug from public.products where id=first_product) first_slug,(select slug from public.products where id=second_product) second_slug,minimum_minor,starts_at,ends_at,uses,max_uses,
 case when not enabled then 'Stopped' when ends_at<=now() then 'Ended'
 when uses>=max_uses then 'Used up' when starts_at>now() then 'Scheduled' else 'Live' end as status
 from public.coupons where advertised order by starts_at desc,code limit 21 offset (page_no-1)*20) x);
end;
$$;
revoke all on function public.discount_schedule(integer) from public,anon,authenticated,service_role;
grant execute on function public.discount_schedule(integer) to authenticated;


-- Preserve original atomic reservation, allocation and replay behavior.
create or replace function public.cart_coupon(guest_token text, operation text, code text default null)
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
  deduction:=public.promotion_value(candidate,subtotal,lines);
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
 free_threshold bigint;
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
   deduction:=public.promotion_value(basket.coupon_code,subtotal,lines);
   if deduction is null then return '{"error":"coupon"}'; end if;
   terms:=terms||jsonb_build_array(basket.coupon_code,deduction);
 end if;
 select threshold_minor into free_threshold from public.delivery_offer where singleton for share;
 if free_threshold is not null and subtotal-deduction>=free_threshold then rate.fee_minor:=0;end if;
 terms:=terms||jsonb_build_array(rate.fee_minor);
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
