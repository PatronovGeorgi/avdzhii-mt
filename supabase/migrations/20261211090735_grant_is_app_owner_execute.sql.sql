/*
# Grant EXECUTE on private.is_app_owner to authenticated

1. Fix
- The RLS policy "App owner can read notification log" calls
  private.is_app_owner(), but EXECUTE was never granted to the
  authenticated role, so every SELECT on notification_log failed with
  "permission denied for function is_app_owner".

2. Security
- Only adds EXECUTE for authenticated; anon/public stay locked out.
- The function itself only returns whether the CALLER (auth.uid()) is
  the app owner, so granting it is safe.
*/

GRANT EXECUTE ON FUNCTION private.is_app_owner() TO authenticated;

NOTIFY pgrst, 'reload schema';
