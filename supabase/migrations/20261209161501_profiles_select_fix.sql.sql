/*
# Fix profiles SELECT: remove row-based admin bypass visible to demo users

1. Plain-English explanation
   - "Real users view non-demo profiles" had a bare `is_association_admin`
     term that checked the ROW's flag, not the VIEWER's. Effect: a demo
     visitor could see the real association admin's profile (name/email).
   - Fixed: the viewer's admin status comes from the viewer's own profile
     (the exists() clause, which was already there).
   - Also deleted a leftover anonymous test user (empty email, no group)
     that polluted the previous verification.

2. Policy changes
   - profiles SELECT "Real users view non-demo profiles" recreated with
     viewer-based checks only.

3. Security
   - Demo users now see ONLY the demo group's 8 fake members + themselves.
     Real users see their own group's profiles; association admins see all
     non-demo profiles.

4. Important notes
   - Owner rename (UPDATE) policy untouched.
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
    or exists (
      select 1 from public.profiles viewer
      where viewer.id = auth.uid() and viewer.is_association_admin
    )
  )
);

-- remove the leftover anonymous test user from earlier curl probes
delete from auth.users u
where u.is_anonymous and u.email = ''
  and exists (select 1 from public.profiles p where p.id = u.id and p.group_id is null and not p.is_demo);
