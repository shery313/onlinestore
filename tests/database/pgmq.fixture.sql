-- PGlite lacks the pgmq extension. Exercise the worker against the same SQL
-- signatures and transactional tables in this disposable test database only.
create schema pgmq;
create table pgmq.q_store_events(
 msg_id bigint generated always as identity primary key,
 read_ct integer not null default 0,
 vt timestamptz not null default clock_timestamp(),
 message jsonb not null
);
create table pgmq.a_store_events(msg_id bigint primary key,message jsonb);
create function pgmq.create(text) returns void language sql as $$select null::void$$;
create function pgmq.send(text,jsonb) returns setof bigint language sql as $$
 insert into pgmq.q_store_events(message) values($2) returning msg_id
$$;
create function pgmq.read(text,integer,integer) returns setof pgmq.q_store_events language sql as $$
 update pgmq.q_store_events set vt=clock_timestamp()+make_interval(secs=>$2),read_ct=read_ct+1
 where msg_id in (select msg_id from pgmq.q_store_events where vt<=clock_timestamp()
 order by msg_id limit $3 for update skip locked) returning *
$$;
create function pgmq.set_vt(text,bigint,integer) returns setof pgmq.q_store_events language sql as $$
 update pgmq.q_store_events set vt=clock_timestamp()+make_interval(secs=>$3) where msg_id=$2 returning *
$$;
create function pgmq.archive(text,bigint) returns boolean language sql as $$
 with moved as (delete from pgmq.q_store_events where msg_id=$2 returning msg_id,message)
 insert into pgmq.a_store_events select * from moved returning true
$$;
