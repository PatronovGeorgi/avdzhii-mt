/*
# Fix infinite recursion in profiles RLS policies

1. Plain-English explanation
   - The demo-mode profiles policy "Real users view non-demo profiles"
     contained a subquery on the profiles table INSIDE the profiles
     policy itself ("is the VIEWER an association admin?"). Postgres
     re-evaluates the policy for that subquery, which queries profiles
     again — infinite recursion (42P17). EVERY profiles read failed,
     breaking login for all users.
   - Fix: the viewer's admin status now comes from the existing
     SECURITY DEFINER helper private.is_association_admin(), which reads
     the viewer's profile row as the table owner (bypassing RLS), so no
     recursion is possible.

2. Policy changes
   - profiles SELECT "Real users view non-demo profiles": recreated
     without the self-referencing subquery.

3. Audit of all other policies (same-pattern check)
   - events: uses current_group_id() / is_group_admin() /
     is_association_admin() / is_demo_user() helpers only — no self
     subquery. OK.
   - event_responses: subqueries target the events table (different
     table, whose policies do not reference event_responses) — no cycle. OK.
   - groups: helpers only. OK.
   - push_subscriptions: is_demo_user() helper only. OK.
   - hunting_grounds / rotation_pairs / seasons: constant or helper-only. OK.

4. Important notes
   - private.is_association_admin() is SECURITY DEFINER owned by the
     migrations role (table owner), so RLS does not apply inside it —
     this is exactly what breaks the recursion cycle.
*/

drop policy if exists "Real users view non-demo profiles" on public.profiles;
create policy "Real users view non-demo profiles"
on public.profiles for select
to authenticated
using (
  not private.is_demo_user()
  and not is_demo
  and (
    id = auth.uid()
    or group_id = private.current_group_id()
    or private.is_association_admin()
  )
);
