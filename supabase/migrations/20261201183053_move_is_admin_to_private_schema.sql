/*
# Move is_admin() to a private schema

1. Plain-English explanation
   - The admin check helper `is_admin()` was in the `public` schema, which the
     web API exposes — a signed-in user could call it directly. It reveals no
     secrets (it only reports the caller's own role), but the clean fix is to
     move it to a `private` schema that the web API cannot reach. The security
     rules now use `private.is_admin()`; the API-facing copy is removed.

2. Modified objects
   - New schema `private`.
   - New function `private.is_admin()` (same definition as before).
   - All RLS policies on `hunting_grounds` and `events` recreated to call
     `private.is_admin()`.
   - `public.is_admin()` dropped after policies were repointed.

3. Security changes
   - USAGE on schema `private` granted to `authenticated` (needed so RLS
     policy evaluation can call the function).
   - EXECUTE on `private.is_admin()` granted to `authenticated` only.
   - Resolves linter finding "Signed-In Users Can Execute SECURITY DEFINER
     Function" — the function is no longer reachable via /rest/v1/rpc.

4. Important notes
   - Order matters: private function first, then policies, then drop the old
     function — done in that order within this migration.
   - Idempotent via IF NOT EXISTS / DROP POLICY IF EXISTS / DROP ... IF EXISTS.
*/

create schema if not exists private;

create or replace function private.is_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

revoke execute on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;
grant usage on schema private to authenticated;

-- repoint hunting_grounds policies
drop policy if exists "Admins can insert grounds" on public.hunting_grounds;
create policy "Admins can insert grounds"
on public.hunting_grounds for insert
to authenticated
with check (private.is_admin());

drop policy if exists "Admins can update grounds" on public.hunting_grounds;
create policy "Admins can update grounds"
on public.hunting_grounds for update
to authenticated
using (private.is_admin())
with check (private.is_admin());

drop policy if exists "Admins can delete grounds" on public.hunting_grounds;
create policy "Admins can delete grounds"
on public.hunting_grounds for delete
to authenticated
using (private.is_admin());

-- repoint events policies
drop policy if exists "Admins can insert events" on public.events;
create policy "Admins can insert events"
on public.events for insert
to authenticated
with check (private.is_admin());

drop policy if exists "Admins can update events" on public.events;
create policy "Admins can update events"
on public.events for update
to authenticated
using (private.is_admin())
with check (private.is_admin());

drop policy if exists "Admins can delete events" on public.events;
create policy "Admins can delete events"
on public.events for delete
to authenticated
using (private.is_admin());

-- remove the API-exposed copy
drop function if exists public.is_admin();
