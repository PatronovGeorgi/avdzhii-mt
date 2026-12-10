/*
# Runtime secret access + cron scheduling for push notifications

1. Plain-English explanation
   - The push sender (edge function) needs the VAPID keys and a shared cron
     secret at runtime. They are stored in the database vault; this migration
     exposes a SECURITY DEFINER function `private.get_push_secret(name)` that
     only the service role can call, so secrets never appear in function
     environment variables or in the web API.
   - Schedules one pg_cron job that runs hourly; an internal guard fires the
     real work only when Sofia local time is exactly 18:00 AND the weekday is
     Thursday (weekend announcements) or Friday (reminders to non-responders).
     Because the guard reads the actual Sofia wall clock, 18:00 local is hit
     year-round despite UTC shifting between summer and winter time.
   - The project URL is read from vault (stored there as FUNCTION_URL).

2. New functions (all in `private`, not reachable via the web API)
   - `get_push_secret(p_name text)`: vault lookup restricted to the four
     push-related names; EXECUTE granted to service_role only.
   - `cron_sofia_time()` / `cron_dow_sofia()`: current Sofia time / weekday.
   - `push_cron_tick()`: the hourly guard that fires the HTTP POST via pg_net
     when it is 18:00 in Sofia on Thu or Fri.

3. New schedules (pg_cron)
   - `push-notifications-hourly` (0 * * * *): calls `private.push_cron_tick()`.

4. Security changes
   - EXECUTE revoked from PUBLIC/anon/authenticated on all new functions.
   - `get_push_secret` granted only to service_role.
   - The cron secret is sent to the edge function over HTTPS as the
     x-cron-secret header; the function compares against the vault value.

5. Important notes
   - pg_net's http_post is async; delivery results land in net._http_response.
   - The cron guard uses exact match '18:00', so it fires once per day.
*/

-- Store the function URL as a vault secret so the tick can read it.
select vault.create_secret(
  'https://lfvzwjnccncslxibeurl.supabase.co/functions/v1/send-push',
  'FUNCTION_URL'
)
where not exists (
  select 1 from vault.secrets where name = 'FUNCTION_URL'
);

create or replace function private.get_push_secret(p_name text)
returns text
language sql
security definer
set search_path = public, vault
stable
as $$
  select decrypted_secret
  from vault.decrypted_secrets
  where name = p_name
    and p_name in (
      'VAPID_PRIVATE_KEY', 'VAPID_PUBLIC_KEY', 'CRON_SECRET', 'FUNCTION_URL'
    )
  limit 1;
$$;

revoke execute on function private.get_push_secret(text)
from public, anon, authenticated;
grant execute on function private.get_push_secret(text) to service_role;

create or replace function private.cron_sofia_time()
returns text
language sql
security definer
set search_path = private
stable
as $$
  select to_char(now() at time zone 'Europe/Sofia', 'HH24:MI');
$$;

create or replace function private.cron_dow_sofia()
returns text
language sql
security definer
set search_path = private
stable
as $$
  select lower(to_char(now() at time zone 'Europe/Sofia', 'Dy'));
$$;

revoke execute on function private.cron_sofia_time()
from public, anon, authenticated;
revoke execute on function private.cron_dow_sofia()
from public, anon, authenticated;

-- pg_net's net schema: resolve dynamically for search_path
create or replace function private.push_cron_tick()
returns void
language plpgsql
security definer
set search_path = private, public
as $$
declare
  v_time text;
  v_dow text;
  v_mode text;
  v_secret text;
  v_url text;
begin
  select cron_sofia_time(), cron_dow_sofia()
  into v_time, v_dow;

  if v_time <> '18:00' then
    return;
  end if;

  if v_dow = 'thu' then
    v_mode := 'weekend';
  elsif v_dow = 'fri' then
    v_mode := 'reminder';
  else
    return;
  end if;

  select get_push_secret('CRON_SECRET') into v_secret;
  select get_push_secret('FUNCTION_URL') into v_url;

  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', v_secret
    ),
    body := jsonb_build_object('mode', v_mode)
  );
end;
$$;

revoke execute on function private.push_cron_tick()
from public, anon, authenticated;

-- Hourly tick; the guard inside fires only at 18:00 Sofia on Thu/Fri.
do $$
declare
  v_count integer;
begin
  select count(*) into v_count from cron.job where jobname = 'push-notifications-hourly';
  if v_count = 0 then
    perform cron.schedule(
      'push-notifications-hourly',
      '0 * * * *',
      'select private.push_cron_tick();'
    );
  end if;
end;
$$;
