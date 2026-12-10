/*
# Lock down signup helper functions

1. Plain-English explanation
   - `handle_new_user()` (runs automatically at signup) and `is_admin()`
     (used inside security rules) are internal helpers. This locks them so
     nobody can call them directly through the web API:
     `handle_new_user()` is revoked from everyone except the system,
     and `is_admin()` stays executable only for signed-in users
     (it is also used by policies, which run regardless of EXECUTE).

2. Modified objects
   - `public.handle_new_user()`: EXECUTE revoked from PUBLIC, anon, authenticated.
   - `public.is_admin()`: unchanged grants for authenticated; anon/public revoked.

3. Security changes
   - Removes the linter findings "Public/Signed-In Users Can Execute
     SECURITY DEFINER Function" for both helpers.

4. Important notes
   - Revoking EXECUTE on a trigger function does not affect the trigger,
     which runs with owner rights internally.
   - Idempotent: plain REVOKE statements are safe to re-run.
*/

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.is_admin() from public, anon;
