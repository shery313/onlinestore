-- Provisioning is restricted to trusted database operators. No default grants.
create table public.staff_roles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create table public.staff_memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  role_id uuid not null references public.staff_roles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (user_id, role_id)
);
create index staff_memberships_role_idx on public.staff_memberships(role_id);
create table public.staff_permissions (
  id uuid primary key default gen_random_uuid(),
  role_id uuid not null references public.staff_roles(id) on delete restrict,
  permission text not null check (permission ~ '^[a-z][a-z_]{0,39}[.][a-z][a-z_]{0,39}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique(role_id, permission)
);
create table public.staff_access_audit (
  id uuid primary key default gen_random_uuid(),
  actor_role name not null default current_user,
  actor_id uuid default auth.uid(),
  entity text not null,
  entity_id uuid not null,
  operation text not null,
  previous_data jsonb,
  next_data jsonb not null,
  created_at timestamptz not null default now()
);
create index staff_audit_entity_idx on public.staff_access_audit(entity_id,created_at desc);

alter table public.staff_roles enable row level security;
alter table public.staff_memberships enable row level security;
alter table public.staff_permissions enable row level security;
alter table public.staff_access_audit enable row level security;

revoke all on public.staff_roles, public.staff_memberships, public.staff_permissions,
  public.staff_access_audit from public, anon, authenticated, service_role;
grant select (role_id,user_id) on public.staff_memberships to authenticated;
grant select (id) on public.staff_roles to authenticated;
grant select (permission,role_id) on public.staff_permissions to authenticated;

create policy own_active_memberships on public.staff_memberships for select to authenticated
using (user_id = (select auth.uid()) and archived_at is null
  and (select auth.jwt()->>'aal') = 'aal2');
create policy assigned_roles on public.staff_roles for select to authenticated
using (archived_at is null and exists (
  select 1 from public.staff_memberships m where m.role_id = staff_roles.id
));
create policy assigned_permissions on public.staff_permissions for select to authenticated
using (archived_at is null and exists (
  select 1 from public.staff_roles r where r.id = staff_permissions.role_id
));

create function public.record_staff_change() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Archive staff grants instead of deleting them';
  end if;
  new.updated_at := statement_timestamp();
  insert into public.staff_access_audit(entity,entity_id,operation,previous_data,next_data)
    values (tg_table_name,new.id,tg_op,
      case when tg_op = 'UPDATE' then to_jsonb(old) end,to_jsonb(new));
  return new;
end;
$$;
revoke all on function public.record_staff_change() from public, anon, authenticated, service_role;
create trigger audit_staff_roles before insert or update or delete on public.staff_roles
  for each row execute function public.record_staff_change();
create trigger audit_staff_memberships before insert or update or delete on public.staff_memberships
  for each row execute function public.record_staff_change();
create trigger audit_staff_permissions before insert or update or delete on public.staff_permissions
  for each row execute function public.record_staff_change();
