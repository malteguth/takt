create extension if not exists pg_cron;
create extension if not exists pg_net;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.config (key text primary key, value text not null);
insert into private.config values
  ('dispatch_key', encode(extensions.gen_random_bytes(32), 'hex')),
  ('push_url', 'https://pazujguqorxxybjieucy.supabase.co/functions/v1/push');

-- Nur das eine, vom Setup angelegte Konto ist erlaubt. Offene Registrierung wird abgelehnt.
create function private.only_owner() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.raw_app_meta_data->>'takt_owner', '') <> 'true' then
    raise exception 'Registrierung ist geschlossen';
  end if;
  return new;
end $$;
create trigger only_owner before insert on auth.users for each row execute function private.only_owner();

create table public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  last_status int,
  last_sent_at timestamptz
);
create index on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
create policy own on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table public.rest_timers (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  label text,
  ends_at timestamptz not null,
  state text not null default 'pending' check (state in ('pending','sending','sent','cancelled','missed')),
  dispatched_at timestamptz,
  sent_at timestamptz,
  received_at timestamptz,
  push_status int,
  created_at timestamptz not null default now()
);
create index on public.rest_timers (user_id, created_at desc);
create index on public.rest_timers (ends_at) where state in ('pending','sending');
alter table public.rest_timers enable row level security;
create policy own on public.rest_timers for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.push_subscriptions, public.rest_timers from anon;

-- Das iPhone schickt die Restzeit, der Server rechnet mit seiner eigenen Uhr.
create function public.start_timer(p_id uuid, p_remaining_ms int, p_label text default null)
returns timestamptz language plpgsql security invoker set search_path = '' as $$
declare v_end timestamptz := now() + make_interval(secs => p_remaining_ms / 1000.0);
begin
  if p_remaining_ms < 0 or p_remaining_ms > 3600000 then raise exception 'ungültige Restzeit'; end if;
  update public.rest_timers set state = 'cancelled'
    where user_id = auth.uid() and id <> p_id and state in ('pending','sending');
  insert into public.rest_timers (id, ends_at, label) values (p_id, v_end, p_label)
  on conflict (id) do update set ends_at = excluded.ends_at, label = excluded.label,
    state = 'pending', dispatched_at = null, sent_at = null, received_at = null, push_status = null;
  return v_end;
end $$;

create function public.cancel_timer(p_id uuid)
returns void language sql security invoker set search_path = '' as $$
  update public.rest_timers set state = 'cancelled'
  where id = p_id and user_id = auth.uid() and state in ('pending','sending');
$$;

-- Empfangsbestätigung vom Service Worker. Die Timer-ID ist zufällig und steht nur in der Mitteilung.
create function public.push_received(p_id uuid)
returns void language sql security definer set search_path = '' as $$
  update public.rest_timers set received_at = now()
  where id = p_id and state = 'sent' and received_at is null;
$$;

-- Nur für die Edge Functions (service_role).
create function public.server_config(p_key text) returns text
language sql security definer set search_path = '' as $$ select value from private.config where key = p_key $$;

create function public.server_config_init(p_key text, p_value text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.config values (p_key, p_value) on conflict do nothing;
  return (select value from private.config where key = p_key);
end $$;

create function public.server_take_setup_code(p_code text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.config where key = 'setup_code' and value = encode(extensions.digest(p_code, 'sha256'), 'hex');
  if not found then return null; end if;
  return (select value from private.config where key = 'owner_email');
end $$;

create function public.server_claim_timer(p_id uuid, p_ends_at timestamptz) returns uuid
language sql security definer set search_path = '' as $$
  update public.rest_timers set state = 'sent', sent_at = now()
  where id = p_id and state = 'sending' and ends_at = p_ends_at returning user_id;
$$;

create function private.dispatch_timers() returns void
language plpgsql security definer set search_path = '' as $$
declare t record;
begin
  update public.rest_timers set state = 'missed'
    where state in ('pending','sending') and ends_at < now() - interval '2 minutes';
  for t in
    update public.rest_timers set state = 'sending', dispatched_at = now()
    where (state = 'pending' and ends_at <= now() + interval '6 seconds')
       or (state = 'sending' and ends_at < now() and dispatched_at < now() - interval '12 seconds')
    returning id, ends_at, label
  loop
    perform net.http_post(
      url := (select value from private.config where key = 'push_url'),
      headers := jsonb_build_object('Content-Type', 'application/json',
        'x-takt-key', (select value from private.config where key = 'dispatch_key')),
      body := jsonb_build_object('id', t.id, 'ends_at', t.ends_at, 'label', t.label,
        'wait_ms', greatest(0, (extract(epoch from t.ends_at - clock_timestamp()) * 1000)::int)),
      timeout_milliseconds := 20000);
  end loop;
end $$;

revoke execute on all functions in schema private from public, anon, authenticated;
revoke execute on function public.start_timer(uuid,int,text), public.cancel_timer(uuid), public.push_received(uuid),
  public.server_config(text), public.server_config_init(text,text), public.server_take_setup_code(text),
  public.server_claim_timer(uuid,timestamptz) from public, anon, authenticated;
grant execute on function public.start_timer(uuid,int,text), public.cancel_timer(uuid) to authenticated;
grant execute on function public.push_received(uuid) to anon, authenticated;
grant execute on function public.server_config(text), public.server_config_init(text,text),
  public.server_take_setup_code(text), public.server_claim_timer(uuid,timestamptz) to service_role;
grant all on public.push_subscriptions, public.rest_timers to service_role;
grant select, insert, update, delete on public.push_subscriptions, public.rest_timers to authenticated;

select cron.schedule('takt-timer', '5 seconds', 'select private.dispatch_timers()');
select cron.schedule('takt-cron-log', '15 3 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '1 day'$$);
