-- All catalog writes use the caller's MFA identity. No direct table writes.
create table public.catalog_audit (
 id uuid primary key default gen_random_uuid(),
 actor_id uuid not null references auth.users(id),
 entity text not null, entity_id uuid not null,
 previous jsonb, current_value jsonb not null,
 created_at timestamptz not null default clock_timestamp()
);
create index catalog_audit_entity on public.catalog_audit(entity_id,created_at desc);
create index catalog_audit_actor on public.catalog_audit(actor_id);
alter table public.catalog_audit enable row level security;
revoke all on public.catalog_audit from public,anon,authenticated,service_role;
create trigger immutable_catalog_audit before update or delete on public.catalog_audit
 for each row execute function public.protect_order_event();
create function public.audit_catalog() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if auth.uid() is not null then
   insert into public.catalog_audit(actor_id,entity,entity_id,previous,current_value)
   values(auth.uid(),tg_table_name,new.id,to_jsonb(old)-'search_document',to_jsonb(new)-'search_document');
 end if;
 return null;
end;
$$;
revoke all on function public.audit_catalog() from public,anon,authenticated,service_role;
create trigger catalog_category_audit after insert or update on public.categories for each row execute function public.audit_catalog();
create trigger catalog_product_audit after insert or update on public.products for each row execute function public.audit_catalog();
create trigger catalog_variant_audit after insert or update on public.product_variants for each row execute function public.audit_catalog();
create trigger catalog_media_audit after insert or update on public.product_media for each row execute function public.audit_catalog();

create function public.check_catalog_staff() returns void language plpgsql security invoker set search_path='' as $$
begin
 if auth.uid() is null or auth.jwt()->>'aal' is distinct from 'aal2'
 or coalesce(auth.jwt()->>'is_anonymous','false')<>'false'
 or exists(select from unnest(array['admin.access','catalog.manage']) required(permission)
 where not exists(select from public.staff_memberships m join public.staff_roles r on r.id=m.role_id
 join public.staff_permissions p on p.role_id=r.id where m.user_id=auth.uid() and m.archived_at is null
 and r.archived_at is null and p.archived_at is null and p.permission=required.permission))
 then raise insufficient_privilege; end if;
end;
$$;
revoke all on function public.check_catalog_staff() from public,anon,authenticated,service_role;

create function public.staff_catalog(item uuid default null,page_no integer default 1) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform public.check_catalog_staff();
 if page_no is null or page_no not between 1 and 99999 then raise invalid_parameter_value; end if;
 select jsonb_build_object('categories',coalesce(jsonb_agg(g order by name,id),'[]'::jsonb))
 into result from (select id,parent_id,name,slug,published,updated_at from public.categories where archived_at is null order by name,id limit 101) g;
 if item is null then
   return result||jsonb_build_object('rows',coalesce((select jsonb_agg(t order by updated_at desc,id) from
    (select id,title,slug,published_at,updated_at from public.products where archived_at is null
     order by updated_at desc,id limit 21 offset (page_no-1)*20) t),'[]'::jsonb));
 end if;
 return result||jsonb_build_object('product',(select (to_jsonb(p)-'search_document')||jsonb_build_object(
   'variants',coalesce((select jsonb_agg(v order by sku) from (select id,sku,options,price_minor,weight_grams,active
      from public.product_variants where product_id=item and archived_at is null order by sku limit 101) v),'[]'::jsonb),
   'media',coalesce((select jsonb_agg(m order by sort_order,id) from (select id,variant_id,storage_key,alt_text,sort_order
      from public.product_media where product_id=item and archived_at is null order by sort_order,id limit 607) m),'[]'::jsonb)
 ) from public.products p where p.id=item and p.archived_at is null));
end;
$$;

create function public.save_category(item uuid, revision timestamptz, label text, handle text, parent uuid, state text)
returns text language plpgsql security definer set search_path='' as $$
begin
 perform public.check_catalog_staff();
 perform pg_catalog.pg_advisory_xact_lock(9037,1);
 if label is null or label !~ '[^[:space:]]' or state is null or state not in ('draft','live','archive')
 or (parent is not null and not exists(select from public.categories where id=parent and archived_at is null))
 then return 'invalid'; end if;
 if item is null then
   if state='archive' or (select count(*) from public.categories where archived_at is null)>=100 then return 'invalid'; end if;
   insert into public.categories(name,slug,parent_id,published) values(label,handle,parent,state='live');
 else
   if state='archive' and (exists(select from public.products where category_id=item and archived_at is null)
    or exists(select from public.categories where parent_id=item and archived_at is null)) then return 'linked'; end if;
   update public.categories set name=label,slug=handle,parent_id=parent,published=state='live',
    archived_at=case when state='archive' then now() end where id=item and archived_at is null and updated_at=revision;
   if not found then return 'stale'; end if;
 end if;
 return 'ok';
exception when unique_violation then return 'duplicate';
 when foreign_key_violation then return 'linked';
 when check_violation or not_null_violation then return 'invalid';
end;
$$;

create function public.catalog_media_ready(object_key text) returns boolean
language sql stable security invoker set search_path='' as $$
 select count(*)=3 from storage.objects where bucket_id='product-media'
 and name in (object_key||'/160.webp',object_key||'/640.webp',object_key||'/1600.webp')
 and metadata->>'mimetype'='image/webp'
$$;
revoke all on function public.catalog_media_ready(text) from public,anon,authenticated,service_role;

create function public.edit_product(item uuid, revision timestamptz, operation text, fields jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.products%rowtype; child uuid; selected uuid; opts jsonb; key_name text;
begin
 perform public.check_catalog_staff();
 if fields is null or jsonb_typeof(fields)<>'object' or operation is null then return '{"result":"invalid"}'; end if;
 if item is not null then
   select * into p from public.products where id=item and archived_at is null and updated_at=revision for update;
   if not found then return '{"result":"stale"}'; end if;
   if p.published_at is not null and operation not in ('draft','archive') then return '{"result":"draft"}'; end if;
 elsif operation<>'details' then return '{"result":"invalid"}'; end if;
 child:=(fields->>'id')::uuid;
 selected:=(fields->>'variant')::uuid;
 if operation='details' then
   perform pg_catalog.pg_advisory_xact_lock(9037,1);
   if coalesce(fields->>'title','') !~ '[^[:space:]]' or not exists(select from public.categories
      where id=(fields->>'category')::uuid and archived_at is null)
     or length(fields->>'seo_title')>200 or length(fields->>'seo_description')>500 then raise check_violation; end if;
   if item is null then
     insert into public.products(category_id,title,slug,short_description,description,brand,seo_title,seo_description)
     values((fields->>'category')::uuid,fields->>'title',fields->>'slug',fields->>'summary',fields->>'description',
       nullif(fields->>'brand',''),fields->>'seo_title',fields->>'seo_description') returning id into item;
   else
     update public.products set category_id=(fields->>'category')::uuid,title=fields->>'title',slug=fields->>'slug',
       short_description=fields->>'summary',description=fields->>'description',brand=nullif(fields->>'brand',''),
       seo_title=fields->>'seo_title',seo_description=fields->>'seo_description' where id=item;
   end if;
 elsif operation='variant' then
   opts:=fields->'options';
   if jsonb_typeof(opts) is distinct from 'object' or exists(select from jsonb_each(opts) e where
     jsonb_typeof(e.value)<>'string' or length(e.key) not between 1 and 60 or length(e.value#>>'{}') not between 1 and 60
     or e.key ~ '[=[:cntrl:]]' or (e.value#>>'{}') ~ '[[:cntrl:]]')
   then raise check_violation; end if;
   if child is null then
     if (select count(*) from public.product_variants where product_id=item and archived_at is null)>=100 then raise check_violation; end if;
     insert into public.product_variants(product_id,sku,options,price_minor,weight_grams,active)
     values(item,fields->>'sku',opts,(fields->>'price')::bigint,(fields->>'weight')::integer,(fields->>'active')::boolean);
   else
     update public.product_variants set sku=fields->>'sku',options=opts,price_minor=(fields->>'price')::bigint,
       weight_grams=(fields->>'weight')::integer,active=(fields->>'active')::boolean
     where id=child and product_id=item and archived_at is null;
     if not found then raise check_violation; end if;
   end if;
 elsif operation='archive_variant' then
   perform from public.product_variants where id=child and product_id=item and archived_at is null for update;
   if not found then raise check_violation; end if;
   perform from public.stock_balances where variant_id=child and on_hand_qty=0 for update;
   if not found then return '{"result":"stock"}'; end if;
   update public.product_variants set active=false,archived_at=now() where id=child and product_id=item and archived_at is null;
   if not found then raise check_violation; end if;
   update public.product_media set archived_at=now() where product_id=item and variant_id=child and archived_at is null;
 elsif operation='image' then
   key_name:=fields->>'key';
   if selected is not null and not exists(select from public.product_variants where product_id=item and id=selected and archived_at is null)
   then raise check_violation; end if;
   if not public.catalog_media_ready(key_name) then return '{"result":"media"}'; end if;
   insert into public.product_media(product_id,variant_id,storage_key,alt_text,sort_order)
   values(item,selected,key_name,fields->>'alt',(fields->>'position')::integer);
 elsif operation in ('archive_image','caption') then
   update public.product_media set archived_at=case when operation='archive_image' then now() end,
    alt_text=case when operation='caption' then fields->>'alt' else alt_text end
   where id=child and product_id=item and archived_at is null;
   if not found then raise check_violation; end if;
 elsif operation='publish' then
   if p.short_description !~ '[^[:space:]]' or p.description !~ '[^[:space:]]'
    or not exists(select from public.categories where id=p.category_id and published)
    or not exists(select from public.product_variants where id=selected and product_id=item and active)
    then return '{"result":"incomplete"}'; end if;
   if exists(select from public.product_variants v where v.product_id=item and v.active and not exists(
     select from public.product_media m where m.product_id=item and m.archived_at is null and (m.variant_id is null or m.variant_id=v.id)))
    or exists(select from public.product_media m where m.product_id=item and m.archived_at is null and not public.catalog_media_ready(m.storage_key))
   then return '{"result":"media"}'; end if;
   update public.products set primary_variant_id=selected,published_at=now() where id=item;
 elsif operation in ('draft','archive') then
   update public.products set published_at=null,primary_variant_id=null,
    archived_at=case when operation='archive' then now() end where id=item;
 else raise check_violation;
 end if;
 if operation in ('variant','archive_variant','image','caption','archive_image') then
   update public.products set updated_at=statement_timestamp() where id=item;
 end if;
 return jsonb_build_object('result','ok','item',item);
exception when unique_violation then return '{"result":"duplicate"}';
 when integrity_constraint_violation or data_exception then return '{"result":"invalid"}';
end;
$$;
revoke all on function public.staff_catalog(uuid,integer),public.save_category(uuid,timestamptz,text,text,uuid,text),
 public.edit_product(uuid,timestamptz,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.staff_catalog(uuid,integer),public.save_category(uuid,timestamptz,text,text,uuid,text),
 public.edit_product(uuid,timestamptz,text,jsonb) to authenticated;
