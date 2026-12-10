/*
# Groups read: strictly own group (demo users cannot see real groups)

1. Plain-English explanation
   - The demo-RLS pass left "Members can read own group" allowing every
     signed-in user to read... actually it kept the original rule (own
     group or association admin), which already hides real groups from
     demo visitors. This migration makes the demo separation explicit
     and additionally hides the DEMO group from real users' group lists.

2. Policy changes
   - groups SELECT: "Members can read own group" recreated as
     (id = current group AND group's demo-ness matches the viewer) or
     association admin.

3. Security
   - A demo visitor can no longer read any real group row (name/invite
     code), and a real member cannot read the demo group row.

4. Important notes
   - Association admins keep full group visibility.
*/

drop policy if exists "Members can read own group" on public.groups;
create policy "Members can read own group"
on public.groups for select
to authenticated
using (
  private.is_association_admin()
  or (
    id = private.current_group_id()
    and is_demo = private.is_demo_user()
  )
);
