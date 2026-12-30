-- Trainingsdaten. Jede Zeile gehört einem Konto. Gelöscht wird nur per Markierung (deleted), damit der Abgleich es mitbekommt.
create table public.gyms (id uuid primary key default gen_random_uuid(), name text not null, sort int not null default 0);
create table public.exercises (id uuid primary key default gen_random_uuid(), name text not null,
  kind text not null default 'frei' check (kind in ('frei','geraet','koerper')), step numeric not null default 2.5, note text);
create table public.devices (id uuid primary key default gen_random_uuid(), exercise_id uuid not null references public.exercises,
  gym_id uuid not null references public.gyms, name text not null, step numeric, note text);
create table public.templates (id uuid primary key default gen_random_uuid(), name text not null,
  weekday int check (weekday between 1 and 7), sort int not null default 0);
create table public.template_items (id uuid primary key default gen_random_uuid(), template_id uuid not null references public.templates,
  exercise_id uuid not null references public.exercises, alt_ids uuid[] not null default '{}', sort int not null default 0,
  sets int not null check (sets between 1 and 20), rep_min int not null, rep_max int not null, rest_s int not null default 120, note text);
-- date leer: Einheit entfällt in dieser Woche
create table public.schedule_changes (id uuid primary key default gen_random_uuid(), template_id uuid not null references public.templates,
  week date not null, date date);
create table public.workouts (id uuid primary key default gen_random_uuid(), template_id uuid references public.templates,
  gym_id uuid references public.gyms, name text not null, started_at timestamptz not null, ended_at timestamptz);
create table public.sets (id uuid primary key default gen_random_uuid(), workout_id uuid not null references public.workouts,
  exercise_id uuid not null references public.exercises, device_id uuid references public.devices, ex_index int not null,
  set_index int not null, kg numeric not null default 0, reps int not null, rep_min int, rep_max int, done_at timestamptz not null default now());
create table public.body_weights (id uuid primary key default gen_random_uuid(), date date not null, kg numeric not null);
create table public.runs (id uuid primary key default gen_random_uuid(), date date not null, km numeric not null,
  seconds int not null, pulse int, note text);
create table public.notes (id uuid primary key default gen_random_uuid(), text text not null,
  author text not null default 'malte' check (author in ('malte','coach')), workout_id uuid references public.workouts);
create index on public.sets (exercise_id, done_at desc);
create index on public.sets (workout_id);

create function private.touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := clock_timestamp(); return new; end $$;
revoke execute on function private.touch() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['gyms','exercises','devices','templates','template_items','schedule_changes','workouts','sets','body_weights','runs','notes'] loop
    execute format('alter table public.%I
      add user_id uuid not null default auth.uid() references auth.users,
      add created_at timestamptz not null default now(),
      add updated_at timestamptz not null default now(),
      add deleted boolean not null default false,
      enable row level security', t);
    execute format('create index on public.%I (user_id, updated_at)', t);
    execute format('create policy own on public.%I for all to authenticated
      using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create trigger touch before insert or update on public.%I for each row execute function private.touch()', t);
  end loop;
end $$;

-- Alles, was sich seit dem letzten Abgleich geändert hat. 10 Sekunden Überlappung für gleichzeitig laufende Änderungen.
create function public.pull_changes(p_since timestamptz default '-infinity') returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare t text; r jsonb; o jsonb := jsonb_build_object('now', now());
begin
  foreach t in array array['gyms','exercises','devices','templates','template_items','schedule_changes','workouts','sets','body_weights','runs','notes'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x) - ''user_id''), ''[]'') from public.%I x where x.updated_at > $1 - interval ''10 seconds''', t)
      into r using p_since;
    o := o || jsonb_build_object(t, r);
  end loop;
  return o;
end $$;
revoke execute on function public.pull_changes(timestamptz) from public, anon;
grant execute on function public.pull_changes(timestamptz) to authenticated;
