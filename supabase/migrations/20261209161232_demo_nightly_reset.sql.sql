/*
# Nightly demo reset + 7-day cleanup of demo visitors

1. Plain-English explanation
   - Every night at 03:20 Sofia time:
     a) demo answers are wiped and demo events/answers reseeded fresh
        (private.demo_reset() from the demo_mode migration);
     b) anonymous demo VISITORS (not the 8 permanent fake members) whose
        account is older than 7 days are deleted, together with their
        profile, answers and any leftover auth rows.
   - The 8 permanent fake members are protected: they are the demo actors
     whose answers the demo shows. Only real visitors (empty email) are
     cleaned.

2. New functions (private, SECURITY DEFINER, cron-only)
   - private.demo_nightly(): reset + cleanup in one call.
   - private.demo_cron_tick(): guard that fires demo_nightly() at
     03:20 Europe/Sofia (keeps the existing daily tick pattern).

3. New schedules (pg_cron)
   - demo-nightly (demo_cron_tick daily).

4. Security
   - No new REST-reachable objects; both functions run only from cron.
   - Deletions: auth.users delete cascades to profiles (FK on delete
     cascade) and profiles cascade to event_responses.

5. Important notes
   - The demo group/grounds/fake members are recreated by nothing here —
     they are seeded once in demo_mode.sql and only their ANSWERS/EVENTS
     are reset nightly. Fake members' profiles are never deleted.
*/

create or replace function private.demo_nightly()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- 1) fresh demo events + answers
  perform private.demo_reset();

  -- 2) delete demo VISITORS older than 7 days (empty email, not fake members)
  delete from auth.users u
  where u.is_anonymous
    and u.created_at < now() - interval '7 days'
    and u.email = ''
    and exists (select 1 from public.profiles p where p.id = u.id and p.is_demo);
end;
$$;

revoke execute on function private.demo_nightly()
from public, anon, authenticated;

create or replace function private.demo_cron_tick()
returns void
language plpgsql
security definer
set search_path = private, public
as $$
declare
  v_time text;
begin
  select to_char(now() at time zone 'Europe/Sofia', 'HH24:MI') into v_time;
  if v_time = '03:20' then
    perform private.demo_nightly();
  end if;
end;
$$;

revoke execute on function private.demo_cron_tick()
from public, anon, authenticated;

do $$
declare
  v_count integer;
begin
  select count(*) into v_count from cron.job where jobname = 'demo-nightly';
  if v_count = 0 then
    perform cron.schedule('demo-nightly', '20 3 * * *', 'select private.demo_cron_tick();');
  end if;
end;
$$;
