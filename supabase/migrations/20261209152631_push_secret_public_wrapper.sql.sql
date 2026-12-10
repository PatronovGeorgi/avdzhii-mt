/*
# Fix push secret lookup: expose a public-schema wrapper for the edge function

1. Plain-English explanation
   - The push-sending server function could not read the VAPID keys and the
     cron secret, so every send failed with "Missing secret" (500).
   - Root cause: the secret lookup function lives in the `private` schema,
     but the way the server function calls it only reaches the `public`
     schema. The call never found the function.
   - Fix: add a thin wrapper in the `public` schema that immediately
     delegates to the private function. It allows ONLY the service role
     (the server-side caller), so the secrets remain hidden from all
     users and browsers — same security as before, now reachable.

2. Changes
   - New public.get_push_secret_public(p_name text): SECURITY DEFINER,
     rejects any caller whose role is not service_role, then returns
     private.get_push_secret(p_name).
   - EXECUTE granted to service_role only; revoked from public/anon.

3. Security
   - The guard runs inside the function itself (security definer), so the
     check cannot be bypassed by changing the calling role.
   - Only the four push-related secret names are readable (unchanged rule
     inside the private function).

4. Important notes
   - The scheduled notification job (cron) already runs in SQL and uses
     the private function directly — unaffected.
*/

create or replace function public.get_push_secret_public(p_name text)
returns text
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if current_user <> 'service_role' then
    raise exception 'forbidden';
  end if;
  return private.get_push_secret(p_name);
end;
$$;

revoke execute on function public.get_push_secret_public(text)
from public, anon, authenticated;
grant execute on function public.get_push_secret_public(text) to service_role;