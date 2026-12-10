/*
# Debug + fix: get_push_secret_public role check

1. Plain-English explanation
   - The push server function still got "forbidden" when reading secrets.
     The role name visible inside the wrapper over a web-API call is not
     always the literal 'service_role' string (it can be the role's OID
     rendering or an inherited path), so the strict string comparison
     fails.
   - Fix: instead of comparing role names, test the capability directly —
     the service role is the only role granted EXECUTE on the private
     lookup. We check via has_function_privilege, and as a second gate
     verify the caller carries the service-role JWT claim.

2. Changes
   - public.get_push_secret_public: replaces the current_user = comparison
     with a capability check (has_function_privilege on the private
     function) plus verification that the request's JWT role claim is
     'service_role'. Both must pass.

3. Security
   - Same restriction as before: only the server-side service caller can
     read the four push secret names; browsers and users get 'forbidden'.

4. Important notes
   - auth.jwt() -> '->>' role reads the claim from the request context;
     for the service role key it is always 'service_role'.
*/

create or replace function public.get_push_secret_public(p_name text)
returns text
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role'
     or not has_function_privilege(
       current_user,
       'private.get_push_secret(text)',
       'EXECUTE'
     )
     or current_user in ('anon', 'authenticated') then
    raise exception 'forbidden';
  end if;
  return private.get_push_secret(p_name);
end;
$$;

revoke execute on function public.get_push_secret_public(text)
from public, anon, authenticated;
grant execute on function public.get_push_secret_public(text) to service_role;