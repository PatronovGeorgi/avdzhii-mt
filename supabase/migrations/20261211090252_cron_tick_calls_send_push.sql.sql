/*
# Cron tick always calls send-push (mode 'tick')

1. Plain-English explanation
   - Instead of the cron deciding WHO gets notified and WHEN, every hourly
     tick now simply wakes the push function and it decides per group:
     the announcement is due when the Sofia weekday matches the group's
     announcement_weekday AND the Sofia HOUR has reached the configured
     hour (minutes ignored) AND that weekend's announcement has not been
     sent yet. Same rule for the reminder. This makes hourly ticks safe —
     nothing can send twice for the same weekend.

2. Modified functions
   - `private.push_cron_tick()`: rewritten — no longer compares exact
     HH:MM and no longer picks the mode. Every tick (any weekday, any
     hour) POSTs {"mode":"tick"} to the send-push edge function with the
     x-cron-secret header. The 'extra' cron job and its schedule are
     untouched (it lives in its own migration and still posts mode
     'extra' on its own tick).

3. Security changes
   - Same as before: the function is SECURITY DEFINER, EXECUTE revoked
     from PUBLIC/anon/authenticated. The cron secret still travels over
     HTTPS only.

4. Important notes
   - The hourly schedule `push-notifications-hourly` stays as is.
   - Re-running this migration is safe (create or replace).
*/

create or replace function private.push_cron_tick()
returns void
language plpgsql
security definer
set search_path = private, public
as $$
declare
  v_secret text;
  v_url text;
begin
  select get_push_secret('CRON_SECRET') into v_secret;
  select get_push_secret('FUNCTION_URL') into v_url;

  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', v_secret
    ),
    body := jsonb_build_object('mode', 'tick')
  );
end;
$$;

revoke execute on function private.push_cron_tick()
from public, anon, authenticated;
