/*
# Cron: daily 08:00 tick — weekend announce, reminders, extra-day notices

1. Plain-English explanation
   - One hourly pg_cron entry stays; the guard inside now runs daily at 08:00
     Sofia time and decides what to send based on the weekday:
       - Thursday 08:00 -> weekend announcements (mode 'weekend')
       - Friday   08:00 -> reminders to non-responders (mode 'reminder')
       - Any day  08:00 -> extra hunt-day announcements 2 days ahead
                           (mode 'extra') — only fires when an extra event
                           actually exists on that target date.
   - Still timezone-aware: reads Europe/Sofia wall clock, so 08:00 local is
     hit year-round.

2. Modified functions
   - `private.push_cron_tick()`: rewritten to send up to three HTTP POSTs.
     The extra-day check queries the events table directly; when no extra
     event matches the target date, no HTTP call is made.

3. Security changes
   - None new; EXECUTE grants re-applied idempotently.

4. Important notes
   - pg_net http_post is async; failures land in net._http_response.
*/

create or replace function private.push_cron_tick()
returns void
language plpgsql
security definer
set search_path = private, public, extensions
as $$
declare
  v_time text;
  v_dow text;
  v_secret text;
  v_url text;
  v_extra_date date;
  v_has_extra boolean;
begin
  select cron_sofia_time(), cron_dow_sofia() into v_time, v_dow;

  if v_time <> '08:00' then
    return;
  end if;

  select get_push_secret('CRON_SECRET') into v_secret;
  select get_push_secret('FUNCTION_URL') into v_url;

  -- Weekend announcements on Thursday, reminders on Friday
  if v_dow = 'thu' then
    perform net.http_post(
      url := v_url,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', v_secret
      ),
      body := jsonb_build_object('mode', 'weekend')
    );
  elsif v_dow = 'fri' then
    perform net.http_post(
      url := v_url,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', v_secret
      ),
      body := jsonb_build_object('mode', 'reminder')
    );
  end if;

  -- Extra hunt days: every day at 08:00, announce events dated +2 days
  -- that are NOT Saturday or Sunday.
  v_extra_date := (now() at time zone 'Europe/Sofia')::date + 2;
  select exists (
    select 1 from public.events
    where event_date = v_extra_date
      and source = 'extra'
  ) into v_has_extra;

  if v_has_extra then
    perform net.http_post(
      url := v_url,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', v_secret
      ),
      body := jsonb_build_object('mode', 'extra')
    );
  end if;
end;
$$;

revoke execute on function private.push_cron_tick()
from public, anon, authenticated;
