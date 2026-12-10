/*
# Push schedule: move Thu/Fri sends from 18:00 to 08:00 Europe/Sofia

1. Plain-English explanation
   - The weekend announcement now goes out Thursday at 08:00 Sofia time and
     the reminder to non-responders Friday at 08:00 Sofia time (previously
     18:00). The hourly pg_cron tick's internal guard compares against the
     actual Sofia wall clock, so 08:00 local is hit year-round despite the
     UTC shift between summer and winter time.

2. Modified functions
   - `private.push_cron_tick()`: guard value changed from '18:00' to '08:00'.
     No other logic changes. EXECUTE still revoked from all non-service roles.

3. Security changes
   - None new; the REVOKE/GRANT set is re-applied idempotently for safety.

4. Important notes
   - No schedule/secret changes: pg_cron still ticks hourly at :00; only the
     guard inside changed.
*/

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

  if v_time <> '08:00' then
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

revoke execute on function private.get_push_secret(text)
from public, anon, authenticated;
grant execute on function private.get_push_secret(text) to service_role;
