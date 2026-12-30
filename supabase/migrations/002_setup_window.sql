-- Die Anmeldung setzt app_metadata erst nach dem Einfügen. Deshalb öffnet der eingelöste
-- Einmal-Code die Registrierung kurz und nur für die hinterlegte Adresse.
create or replace function private.only_owner() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.config where key = 'setup_open' and value::timestamptz > now() - interval '30 seconds')
     or new.email is distinct from (select value from private.config where key = 'owner_email') then
    raise exception 'Registrierung ist geschlossen';
  end if;
  delete from private.config where key = 'setup_open';
  return new;
end $$;

create or replace function public.server_take_setup_code(p_code text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.config where key = 'setup_code' and value = encode(extensions.digest(p_code, 'sha256'), 'hex');
  if not found then return null; end if;
  insert into private.config values ('setup_open', now()::text) on conflict (key) do update set value = excluded.value;
  return (select value from private.config where key = 'owner_email');
end $$;
