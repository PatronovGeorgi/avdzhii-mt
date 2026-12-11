/*
# App-owner role, sent-tracking columns, notification_log device logging (retry 2)

Order matters: add the columns FIRST, then the helper, then the policy.
(previous attempts rolled back: policy before helper, then helper before column)

1. Plain-English explanation
   - The app's developer ("app owner") gets a special flag on their profile.
     It is set once, directly in the database, and no user can change it
     through the app. The app owner sees the notification log and can send
     a test-only push to their own devices.
   - To know whether this weekend's announcement/reminder already went out,
     each group remembers the Saturday of the last weekend it was sent for.

2. Modified tables
   - `profiles`: new `is_app_owner` boolean NOT NULL DEFAULT false. Set to
     true only for user d6f16de3-2cbc-40bb-a27f-152e7be50d62. Column
     privileges are re-issued so anon/authenticated can NEVER update it
     (service_role keeps full access); RLS already protects rows, this is
     defense in depth at the column level.
   - `groups`: new `last_announcement_for date`, `last_reminder_for date`
     (Saturday of the target weekend after a successful send; client-
     updatable like the other schedule columns).
   - `notification_log`: new `endpoint text` (device identifier used to
     show "Android"/"iPhone"/"Other" in the log). Type check extended
     with 'test' for app-owner test pushes.

3. Security changes
   - `notification_log` SELECT policy: only the app owner may read
     (association admins lose access to it).
   - Grants refreshed on `profiles` (UPDATE without is_app_owner for
     anon/authenticated; service_role full) and on `notification_log`
     (service_role INSERT incl. endpoint).
   - New private helper `private.is_app_owner()` (SECURITY DEFINER, stable)
     used by the log policy. Revoked from PUBLIC/anon/authenticated.

4. Important notes
   - Idempotent: every statement is safe to re-run.
*/

-- 1) Columns first.
alter table public.profiles
  add column if not exists is_app_owner boolean not null default false;

alter table public.groups
  add column if not exists last_announcement_for date,
  add column if not exists last_reminder_for date;

alter table public.notification_log
  add column if not exists endpoint text;

-- 2) Helper next (needs profiles.is_app_owner to exist).
create or replace function private.is_app_owner()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_app_owner = true
  )
$$;

revoke execute on function private.is_app_owner()
from public, anon, authenticated;

-- 3) Flag the app owner (only the one developer account).
update public.profiles set is_app_owner = true
where id = 'd6f16de3-2cbc-40bb-a27f-152e7be50d62'
  and is_app_owner = false;

-- 4) Column-level grants: clients may update everything EXCEPT is_app_owner.
revoke update on public.profiles from anon, authenticated;
grant select, insert (id, email, full_name, group_id, role, is_demo, is_association_admin, created_at) on public.profiles to anon;
grant select, insert (id, email, full_name, group_id, role, is_demo, is_association_admin, created_at) on public.profiles to authenticated;
grant update (email, full_name, group_id, role, is_demo, is_association_admin) on public.profiles to anon;
grant update (email, full_name, group_id, role, is_demo, is_association_admin) on public.profiles to authenticated;

-- 5) notification_log type check extended with 'test'.
alter table public.notification_log drop constraint if exists notification_log_type_check;
alter table public.notification_log
  add constraint notification_log_type_check
  check (type in ('weekend','reminder','single','extra','test'));

alter table public.notification_log drop constraint if exists notification_log_status_check;
alter table public.notification_log
  add constraint notification_log_status_check
  check (status in ('sent','failed'));

-- Grants: service_role writes endpoint too.
revoke insert on public.notification_log from service_role;
grant insert (user_id, group_id, type, event_id, status, error, endpoint) on public.notification_log to service_role;

-- 6) Log readable ONLY by the app owner.
drop policy if exists "Assoc admins can read notification log" on public.notification_log;
drop policy if exists "App owner can read notification log" on public.notification_log;
create policy "App owner can read notification log"
on public.notification_log for select
to authenticated
using (private.is_app_owner());
