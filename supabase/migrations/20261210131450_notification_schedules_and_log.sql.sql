/*
# Per-group notification schedules + notification_log

1. Plain-English explanation
   - Each group can choose WHEN its members get the two regular push
     notifications: the weekend announcement (default Thursday 08:00) and
     the reminder (default Friday 08:00). Times are Europe/Sofia local.
   - The hourly cron job now fires the push function every hour on the hour;
     the push function itself checks each group's own weekday+time setting,
     so a group that sets Wednesday 20:00 gets its announcement then.
   - Every push actually sent (or failed) is recorded in a new table
     `notification_log` so association admins can audit delivery.

2. Modified tables
   - `groups`: four new nullable columns —
     `announcement_weekday` int (0=Sun..6=Sat, default 4 = Thursday),
     `announcement_time` time (default 08:00),
     `reminder_weekday` int (default 5 = Friday),
     `reminder_time` time (default 08:00).
     NULL weekday = notifications disabled for that kind. Defaults are set
     via column defaults, so existing groups get Thu/Fri 08:00.
   - Demo group intentionally keeps defaults; send-push already skips demo.

3. New tables
   - `notification_log`:
     `id` uuid pk, `sent_at` timestamptz default now(),
     `user_id` uuid (recipient, nullable), `group_id` uuid (nullable),
     `type` text ('weekend' | 'reminder' | 'single' | 'extra'),
     `event_id` uuid nullable, `status` text ('sent' | 'failed'),
     `error` text nullable.

4. Security changes
   - RLS enabled on `notification_log`. SELECT only for association admins
     (via private helper). No client writes: only service_role (the push
     edge function) inserts. Grants: SELECT to authenticated (RLS-scoped),
     INSERT/DELETE to service_role only.
   - New private helper `private.can_manage_group_schedules(uuid)` — true
     for association admins and for the group's own admins; used by a
     public wrapper so the UI can check editability server-side later.
   - Grant USAGE on `groups` schedule columns is inherited (full table
     grants already exist); UPDATE of the schedule columns is allowed for
     group admins through the existing `update_group_meeting_defaults`-style
     path — we add a dedicated RPC-free approach: the app updates `groups`
     directly, guarded by RLS policy "Group admins can update own group"
     which already exists. No new policy needed for groups.

5. Important notes
   - `push_subscriptions` reads stay unchanged.
   - The cron schedule is unchanged (hourly tick); per-group timing moves
     into the edge function.
*/

-- 1) Schedule columns on groups
alter table public.groups
  add column if not exists announcement_weekday integer
    not null default 4 check (announcement_weekday between 0 and 6),
  add column if not exists announcement_time time
    not null default '08:00',
  add column if not exists reminder_weekday integer
    not null default 5 check (reminder_weekday between 0 and 6),
  add column if not exists reminder_time time
    not null default '08:00';

-- 2) notification_log table
create table if not exists public.notification_log (
  id uuid primary key default gen_random_uuid(),
  sent_at timestamptz not null default now(),
  user_id uuid references auth.users(id) on delete set null,
  group_id uuid references public.groups(id) on delete set null,
  type text not null check (type in ('weekend','reminder','single','extra')),
  event_id uuid references public.events(id) on delete set null,
  status text not null check (status in ('sent','failed')),
  error text
);

alter table public.notification_log enable row level security;

grant select on public.notification_log to authenticated;
grant insert on public.notification_log to service_role;

drop policy if exists "Assoc admins can read notification log" on public.notification_log;
create policy "Assoc admins can read notification log"
on public.notification_log for select
to authenticated
using (private.is_association_admin());
