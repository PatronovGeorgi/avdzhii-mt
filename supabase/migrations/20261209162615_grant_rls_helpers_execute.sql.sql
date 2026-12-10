/*
# Grant EXECUTE on private RLS helpers to authenticated

1. Plain-English explanation
   - The RLS policies call private.is_demo_user(), current_group_id(),
     is_association_admin(), is_group_admin(). For policy evaluation the
     calling role needs EXECUTE on those functions; without it every REST
     read failed with "permission denied for function is_demo_user".
     (Inside execute_sql/owner context it worked, which hid the problem.)

2. Security changes
   - Grant EXECUTE on the four helpers to authenticated. They reveal only
     the caller's own membership/role booleans — safe. Still revoked from
     public/anon; still not REST-callable (private schema).

3. Important notes
   - USAGE on schema private to authenticated already exists.
*/

grant execute on function private.is_demo_user() to authenticated;
grant execute on function private.is_association_admin() to authenticated;
grant execute on function private.current_group_id() to authenticated;
grant execute on function private.is_group_admin(uuid) to authenticated;
