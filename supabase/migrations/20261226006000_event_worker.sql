-- Publish and mark in one database transaction. Network work never runs here.
create extension if not exists pgmq;
select pgmq.create('store_events');
alter table pgmq.q_store_events enable row level security;
alter table pgmq.a_store_events enable row level security;
revoke all on pgmq.q_store_events,pgmq.a_store_events from public,anon,authenticated,service_role;

alter table public.outbox_events
 add column next_attempt_at timestamptz not null default now(),
 add column dispatch_failed_at timestamptz;
create index outbox_due_idx on public.outbox_events(next_attempt_at,created_at,id)
 where published_at is null and dispatch_failed_at is null;

create table public.job_receipts(
 event_id uuid not null references public.outbox_events(id),
 consumer text not null default 'notifications.v1' check(consumer='notifications.v1'),
 message_id bigint not null unique,
 status text not null default 'queued' check(status in ('queued','leased','retry','completed','ignored','dead')),
 attempts integer not null default 0 check(attempts between 0 and 5),
 lease_token uuid,
 ready_at timestamptz not null default now(),
 failure_code text check(failure_code in ('handler_failed','unsupported_event','lease_expired','invalid_message')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 primary key(event_id,consumer),
 check((status='leased')=(lease_token is not null))
);
create index job_open_idx on public.job_receipts(status,ready_at) where status in ('queued','leased','retry','dead');
create table public.notification_sink(
 event_id uuid not null,
 consumer text not null,
 intent text not null check(intent in ('confirmation','shipment')),
 created_at timestamptz not null default now(),
 primary key(event_id,consumer),
 foreign key(event_id,consumer) references public.job_receipts(event_id,consumer)
);
create table public.queue_quarantine(
 message_id bigint primary key,
 failure_code text not null check(failure_code in ('untracked','invalid_message')),
 created_at timestamptz not null default now()
);
alter table public.job_receipts enable row level security;
alter table public.notification_sink enable row level security;
alter table public.queue_quarantine enable row level security;
revoke all on public.job_receipts,public.notification_sink,public.queue_quarantine from public,anon,authenticated,service_role;

create function public.dispatch_events(batch_size integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e record; msg bigint; published integer:=0; failed integer:=0; exhausted integer:=0;
begin
 if current_setting('role',true) is distinct from 'service_role' then raise insufficient_privilege; end if;
 if batch_size is null or batch_size not between 1 and 50 then raise invalid_parameter_value; end if;
 for e in select id,attempts from public.outbox_events
   where published_at is null and dispatch_failed_at is null and next_attempt_at<=clock_timestamp()
   order by next_attempt_at,created_at,id limit batch_size for update skip locked
 loop
   begin
     select * into strict msg from pgmq.send('store_events',jsonb_build_object('event_id',e.id));
     insert into public.job_receipts(event_id,message_id) values(e.id,msg);
     update public.outbox_events set published_at=clock_timestamp(),attempts=attempts+1 where id=e.id;
     published:=published+1;
   exception when others then
     -- The subtransaction rolls back the pgmq send as well as the receipt.
     update public.outbox_events set attempts=attempts+1,
       next_attempt_at=clock_timestamp()+make_interval(secs=>5*(1<<least(attempts,4))),
       dispatch_failed_at=case when attempts>=4 then clock_timestamp() end where id=e.id;
     failed:=failed+1;
     if e.attempts>=4 then exhausted:=exhausted+1; end if;
   end;
 end loop;
 return jsonb_build_object('published',published,'failed',failed,'exhausted',exhausted);
end;
$$;

create function public.claim_event() returns jsonb
language plpgsql security definer set search_path='' as $$
declare msg record; job public.job_receipts%rowtype; token uuid; kind text; problem text;
begin
 if current_setting('role',true) is distinct from 'service_role' then raise insufficient_privilege; end if;
 select * into msg from pgmq.read('store_events',60,1);
 if not found then return null; end if;
 select * into job from public.job_receipts where message_id=msg.msg_id for update;
 if not found then
   problem:='untracked';
 elsif job.status in ('completed','ignored','dead') then
   problem:='untracked';
 elsif msg.message is distinct from jsonb_build_object('event_id',job.event_id) then
   problem:='invalid_message';
 elsif job.attempts>=5 then
   problem:='lease_expired';
 end if;
 if problem is not null then
   if problem<>'lease_expired' then
     insert into public.queue_quarantine(message_id,failure_code) values(msg.msg_id,problem) on conflict do nothing;
   end if;
   if problem<>'untracked' then
     update public.job_receipts set status='dead',lease_token=null,failure_code=problem,updated_at=clock_timestamp()
     where message_id=msg.msg_id;
   end if;
   if pgmq.archive('store_events',msg.msg_id) is not true then raise exception 'archive failed'; end if;
   return jsonb_build_object('status','quarantined');
 end if;
 select event_type into strict kind from public.outbox_events where id=job.event_id;
 token:=gen_random_uuid();
 update public.job_receipts set status='leased',attempts=attempts+1,lease_token=token,ready_at=msg.vt,
   failure_code=case when status='leased' then 'lease_expired' else failure_code end,updated_at=clock_timestamp()
 where message_id=msg.msg_id;
 return jsonb_build_object('status','leased','event_id',job.event_id,'event_type',kind,
   'attempt',job.attempts+1,'lease',token);
end;
$$;

-- The sink insert, receipt and acknowledgement commit together. No delivery is claimed.
create function public.finish_event(event_key uuid, lease uuid, outcome text) returns text
language plpgsql security definer set search_path='' as $$
declare job public.job_receipts%rowtype; kind text; final_state text; delay_seconds integer; wake timestamptz;
begin
 if current_setting('role',true) is distinct from 'service_role' then raise insufficient_privilege; end if;
 if outcome is null or outcome not in ('confirmation','shipment','ignored','handler_failed','unsupported_event')
 then raise invalid_parameter_value; end if;
 -- Lock in the same order as claim_event. An expired worker cannot finish a newer attempt.
 perform from pgmq.q_store_events q where q.msg_id=(select message_id from public.job_receipts
   where event_id=event_key and consumer='notifications.v1' and lease_token=lease) for update;
 if not found then return 'stale'; end if;
 select * into job from public.job_receipts where event_id=event_key and consumer='notifications.v1'
   and status='leased' and lease_token=lease and ready_at>clock_timestamp() for update;
 if not found then return 'stale'; end if;
 select event_type into strict kind from public.outbox_events where id=event_key;
 if outcome in ('confirmation','shipment','ignored') and outcome<>(case kind
   when 'order.created.v1' then 'confirmation' when 'order.shipped.v1' then 'shipment' else 'ignored' end)
 then raise invalid_parameter_value; end if;
 if outcome='handler_failed' and job.attempts<5 then
   delay_seconds:=5*(1<<(job.attempts-1));
   select vt into strict wake from pgmq.set_vt('store_events',job.message_id,delay_seconds);
   final_state:='retry';
 else
   if outcome in ('confirmation','shipment') then
     insert into public.notification_sink(event_id,consumer,intent) values(event_key,job.consumer,outcome)
     on conflict(event_id,consumer) do nothing;
     final_state:='completed';
   elsif outcome='ignored' then final_state:='ignored';
   else final_state:='dead'; end if;
   if pgmq.archive('store_events',job.message_id) is not true then raise exception 'archive failed'; end if;
 end if;
 update public.job_receipts set status=final_state,lease_token=null,ready_at=coalesce(wake,clock_timestamp()),
   failure_code=case when final_state in ('retry','dead') then outcome end,updated_at=clock_timestamp()
 where message_id=job.message_id;
 return final_state;
end;
$$;
revoke all on function public.dispatch_events(integer),public.claim_event(),public.finish_event(uuid,uuid,text)
 from public,anon,authenticated,service_role;
grant execute on function public.dispatch_events(integer),public.claim_event(),public.finish_event(uuid,uuid,text) to service_role;

-- Read-only operational projection. Never expose order IDs, payloads, or lease tokens.
create function public.job_health() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or auth.jwt()->>'aal' is distinct from 'aal2'
 or coalesce(auth.jwt()->>'is_anonymous','false')<>'false'
 or exists(select from unnest(array['admin.access','jobs.read']) required(permission)
 where not exists(select from public.staff_memberships m join public.staff_roles r on r.id=m.role_id
 join public.staff_permissions p on p.role_id=r.id where m.user_id=auth.uid() and m.archived_at is null
 and r.archived_at is null and p.archived_at is null and p.permission=required.permission))
 then raise insufficient_privilege; end if;
 return (with pending as (
   select id,created_at,attempts,next_attempt_at,dispatch_failed_at from public.outbox_events where published_at is null
 ), problems as (
   select id,attempts,case when dispatch_failed_at is null then 'retry' else 'dead' end as status,
    'publish_failed' as code,case when dispatch_failed_at is null then next_attempt_at end as next_at,
    coalesce(dispatch_failed_at,next_attempt_at) as changed from pending where attempts>0
   union all
   select event_id,attempts,status,failure_code,case when status='retry' then ready_at end,updated_at
   from public.job_receipts where status in ('retry','dead')
 )
 select jsonb_build_object(
 'pending',(select count(*) from pending where dispatch_failed_at is null),
 'active',(select count(*) from public.job_receipts where status in ('queued','leased')),
 'retrying',(select count(*) from problems where status='retry'),
 'dead',(select count(*) from problems where status='dead'),
 'quarantined',(select count(*) from public.queue_quarantine),
 'oldest_seconds',coalesce((select greatest(0,floor(extract(epoch from statement_timestamp()-min(created_at)))) from (
   select created_at from pending where dispatch_failed_at is null union all
   select created_at from public.job_receipts where status in ('queued','leased','retry')
 ) open_jobs),0),
 'issues',coalesce((select jsonb_agg(t order by changed desc,id) from
 (select * from problems order by changed desc,id limit 20) t),'[]'::jsonb)));
end;
$$;
revoke all on function public.job_health() from public,anon,authenticated,service_role;
grant execute on function public.job_health() to authenticated;

-- Operator-only recovery after investigation. No API role can initiate a replay.
create table public.job_recoveries(
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.outbox_events(id),
 previous_message_id bigint,
 previous_attempts integer not null,
 failure_code text not null,
 reason text not null check(length(btrim(reason)) between 1 and 240),
 operator_name name not null default session_user,
 created_at timestamptz not null default clock_timestamp()
);
create index job_recovery_history on public.job_recoveries(event_id,created_at);
alter table public.job_recoveries enable row level security;
revoke all on public.job_recoveries from public,anon,authenticated,service_role;
create trigger protect_recovery before update or delete on public.job_recoveries
 for each row execute function public.protect_order_event();

create function public.recover_event(event_key uuid, reason_note text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare e public.outbox_events%rowtype; j public.job_receipts%rowtype; msg bigint;
begin
 select * into e from public.outbox_events where id=event_key for update;
 if not found then return false; end if;
 if e.dispatch_failed_at is not null and e.published_at is null then
   insert into public.job_recoveries(event_id,previous_attempts,failure_code,reason)
   values(e.id,e.attempts,'publish_failed',reason_note);
   update public.outbox_events set attempts=0,next_attempt_at=clock_timestamp(),dispatch_failed_at=null where id=e.id;
   return true;
 end if;
 select * into j from public.job_receipts where event_id=event_key and consumer='notifications.v1' and status='dead' for update;
 if not found or exists(select from public.notification_sink where event_id=event_key) then return false; end if;
 insert into public.job_recoveries(event_id,previous_message_id,previous_attempts,failure_code,reason)
 values(e.id,j.message_id,j.attempts,j.failure_code,reason_note);
 select * into strict msg from pgmq.send('store_events',jsonb_build_object('event_id',e.id));
 update public.job_receipts set status='queued',attempts=0,message_id=msg,failure_code=null,
   ready_at=clock_timestamp(),updated_at=clock_timestamp() where message_id=j.message_id;
 return true;
end;
$$;
revoke all on function public.recover_event(uuid,text) from public,anon,authenticated,service_role;
