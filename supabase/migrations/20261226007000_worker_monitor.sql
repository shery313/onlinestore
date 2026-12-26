-- Keep one operational heartbeat, separate from customer and job history.
create table public.worker_heartbeat (
 consumer text primary key check(consumer='notifications.v1'),
 run_id uuid not null,
 finished_at timestamptz not null,
 consecutive_failures integer not null check(consecutive_failures>=0)
);
alter table public.worker_heartbeat enable row level security;
revoke all on public.worker_heartbeat from public,anon,authenticated,service_role;

create function public.report_worker_run(run_key uuid,error_count integer) returns void
language plpgsql security definer set search_path='' as $$
begin
 if current_setting('role',true) is distinct from 'service_role' then raise insufficient_privilege; end if;
 if run_key is null or error_count is null or error_count not between 0 and 101 then raise invalid_parameter_value; end if;
 insert into public.worker_heartbeat as h(consumer,run_id,finished_at,consecutive_failures)
 values('notifications.v1',run_key,clock_timestamp(),case when error_count>0 then 1 else 0 end)
 on conflict(consumer) do update set run_id=excluded.run_id,finished_at=clock_timestamp(),
   consecutive_failures=case when error_count=0 then 0 else h.consecutive_failures+1 end
 where h.run_id<>excluded.run_id;
end;
$$;

create function public.worker_pulse() returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('last_run',h.finished_at,'run_id',h.run_id,
   'age_seconds',case when h.finished_at is not null then greatest(0,floor(extract(epoch from statement_timestamp()-h.finished_at))) end,
   'failures',coalesce(h.consecutive_failures,0))
 from (values('notifications.v1')) v(consumer) left join public.worker_heartbeat h using(consumer)
$$;

-- A separate scheduled check must still detect a stalled worker when no batch runs.
create function public.check_worker() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if current_setting('role',true) is distinct from 'service_role' then raise insufficient_privilege; end if;
 return jsonb_build_object('pulse',public.worker_pulse(),
   'dead',(select count(*) from public.outbox_events where published_at is null and dispatch_failed_at is not null)
         +(select count(*) from public.job_receipts where status='dead'),
   'oldest_seconds',(select greatest(0,floor(extract(epoch from statement_timestamp()-min(created_at)))) from (
      select created_at from public.outbox_events where published_at is null and dispatch_failed_at is null
      union all select created_at from public.job_receipts where status in ('queued','leased','retry')
   ) pending));
end;
$$;

create function public.job_monitor() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare report jsonb;
begin
 -- job_health checks auth.uid(), non-anonymous MFA and current admin.access + jobs.read.
 report:=public.job_health();
 return report||jsonb_build_object('pulse',public.worker_pulse());
end;
$$;
revoke all on function public.report_worker_run(uuid,integer),public.worker_pulse(),public.check_worker(),public.job_monitor()
 from public,anon,authenticated,service_role;
grant execute on function public.report_worker_run(uuid,integer),public.check_worker() to service_role;
grant execute on function public.job_monitor() to authenticated;
