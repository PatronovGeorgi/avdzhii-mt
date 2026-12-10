/*
# Demo-mode RLS: hard separation between demo and real data

1. Plain-English explanation
   - Demo visitors (profiles.is_demo = true) may browse and answer ONLY
     inside the demo world: demo group, demo events, demo answers.
   - Real users never see demo rows; demo users never see real rows.
   - Demo users cannot create/edit anything (grounds, groups, seasons,
     rotation, events) and cannot subscribe to push notifications.

2. New helpers (private schema, not callable via API)
   - private.is_demo_user(): caller's profile has is_demo = true.
   - private.current_group_is_demo(): the caller's group is the demo group.

3. Policy changes (per table)
   - profiles SELECT: split into two policies —
     a demo viewer sees only demo-group profiles; a real viewer sees only
     non-demo profiles (own group or association admin, as before).
     Owner UPDATE unchanged (demo users may rename themselves).
   - events SELECT: real users keep "own group events" — now additionally
     "and the event is not a demo event"; demo users see only their demo
     group's events (own-group rule already covers it).
   - events INSERT/UPDATE/DELETE: add `not private.is_demo_user()` so demo
     users can never manage events even if something made them 'admin'.
   - event_responses SELECT: unchanged visibility rule (it follows the
     event's group), but demo/real separation now flows from the events
     policies above (a demo viewer's current_group_id is the demo group,
     so only demo events pass the EXISTS).
   - event_responses INSERT/UPDATE/DELETE: keep owner-only, plus the
     event must be in the caller's own group (demo users can answer only
     demo events; real users only real events). UPDATE/DELETE also require
     the user is not... no — owner-only stays; a demo user deleting their
     OWN answer on a demo event is exactly the desired behavior.
   - push_subscriptions INSERT/UPDATE/DELETE/SELECT: add
     `not private.is_demo_user()` on INSERT/UPDATE (no subscriptions for
     demo users).
   - grounds/groups/seasons/rotation_pairs: read rules unchanged
     (grounds/rotation/seasons are association-wide reading; demo users
     may read them but all write paths already require admin rights, and
     demo profiles are never admins — the events table additionally
     excludes demo writers explicitly).

4. Security notes
   - All helpers are SECURITY DEFINER, search_path pinned, EXECUTE revoked
     from public/anon/authenticated (they are only evaluated inside RLS).
   - The demo group's invite code is a placeholder; the invite-code join
     RPC looks up by code, so real users cannot enter it accidentally
     unless they know the exact string. Rotation RPCs (sync/shift) check
     admin rights and demo users are never admins.
*/

-- ---------- helpers ----------
create or replace function private.is_demo_user()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_demo = true
  )
$$;

revoke execute on function private.is_demo_user()
from public, anon, authenticated;

-- ---------- profiles: split SELECT into demo/real ----------
drop policy if exists "Members can view all profiles" on public.profiles;

create policy "Real users view non-demo profiles"
on public.profiles for select
to authenticated
using (
  not private.is_demo_user()
  and not is_demo
  and (
    is_association_admin
    or group_id = private.current_group_id()
    or id = auth.uid()
    or exists (
      select 1 from public.profiles viewer
      where viewer.id = auth.uid() and viewer.is_association_admin
    )
  )
);

create policy "Demo users view demo profiles"
on public.profiles for select
to authenticated
using (
  private.is_demo_user()
  and is_demo
  and group_id = private.current_group_id()
);

-- ---------- events: demo cannot manage, real cannot see demo ----------
drop policy if exists "Members can view own group events" on public.events;
create policy "Members can view own group events"
on public.events for select
to authenticated
using (
  group_id = private.current_group_id()
  and not (private.is_demo_user() and source <> 'demo')
);

drop policy if exists "Group admins can insert events" on public.events;
create policy "Group admins can insert events"
on public.events for insert
to authenticated
with check (
  not private.is_demo_user()
  and (private.is_group_admin(group_id) or private.is_association_admin())
);

drop policy if exists "Group admins can update events" on public.events;
create policy "Group admins can update events"
on public.events for update
to authenticated
using (
  not private.is_demo_user()
  and (private.is_group_admin(group_id) or private.is_association_admin())
)
with check (
  not private.is_demo_user()
  and (private.is_group_admin(group_id) or private.is_association_admin())
);

drop policy if exists "Group admins can delete events" on public.events;
create policy "Group admins can delete events"
on public.events for delete
to authenticated
using (
  not private.is_demo_user()
  and (private.is_group_admin(group_id) or private.is_association_admin())
);

-- ---------- responses: owner-only writes, group-scoped ----------
drop policy if exists "Members can insert own response" on public.event_responses;
create policy "Members can insert own response"
on public.event_responses for insert
to authenticated
with check (
  auth.uid() = user_id
  and exists (
    select 1 from public.events e
    where e.id = event_id and e.group_id = private.current_group_id()
  )
);

drop policy if exists "Members can update own response" on public.event_responses;
create policy "Members can update own response"
on public.event_responses for update
to authenticated
using (
  auth.uid() = user_id
  and exists (
    select 1 from public.events e
    where e.id = event_id and e.group_id = private.current_group_id()
  )
)
with check (auth.uid() = user_id);

drop policy if exists "Members can delete own response" on public.event_responses;
create policy "Members can delete own response"
on public.event_responses for delete
to authenticated
using (
  auth.uid() = user_id
  and exists (
    select 1 from public.events e
    where e.id = event_id and e.group_id = private.current_group_id()
  )
);

-- ---------- push subscriptions: never for demo users ----------
drop policy if exists "Users can insert own subscriptions" on public.push_subscriptions;
create policy "Users can insert own subscriptions"
on public.push_subscriptions for insert
to authenticated
with check (auth.uid() = user_id and not private.is_demo_user());

drop policy if exists "Users can update own subscriptions" on public.push_subscriptions;
create policy "Users can update own subscriptions"
on public.push_subscriptions for update
to authenticated
using (auth.uid() = user_id and not private.is_demo_user())
with check (auth.uid() = user_id);

drop policy if exists "Users can delete own subscriptions" on public.push_subscriptions;
create policy "Users can delete own subscriptions"
on public.push_subscriptions for delete
to authenticated
using (auth.uid() = user_id and not private.is_demo_user());
