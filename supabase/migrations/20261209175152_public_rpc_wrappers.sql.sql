/*
# Public RPC wrappers for invite code, group join, rotation overview and cycle shift

1. Plain-English explanation
   - "Нов код" in Профил did nothing: `regenerate_invite_code` (and three
     other functions the app calls) live in the `private` schema, which
     the web API cannot reach — every call returned "function not found"
     and the app silently ignored it. Only `sync_rotation_events` had a
     public wrapper, which is why rotation saving worked.
   - Fix follows the same proven pattern: thin public-schema wrappers
     that forward to the private implementations. The private functions
     keep doing the role checks themselves.

2. New functions (public schema)
   - `public.join_group(p_code text)` → uuid — join a group by invite code.
   - `public.regenerate_invite_code(p_group_id uuid)` → text — new code.
   - `public.rotation_overview(p_start_date date)` → jsonb — Разпределение data.
   - `public.shift_rotation(p_group_id uuid, p_from_date date, p_delta int)` → jsonb — cycle shift.

3. Security
   - Each wrapper only forwards; authorization stays inside the private
     SECURITY DEFINER implementations ("Само администратор" checks).
   - EXECUTE granted to authenticated, revoked from PUBLIC/anon.
   - No data or policy changes.

4. Notes
   - join_group checks the caller's own profile inside a definer function
     reading auth.uid(), so anonymous demo users stay unaffected.
*/

create or replace function public.join_group(p_code text)
returns uuid
language plpgsql
as $$
begin
  return private.join_group(p_code);
end;
$$;

create or replace function public.regenerate_invite_code(p_group_id uuid)
returns text
language plpgsql
as $$
begin
  return private.regenerate_invite_code(p_group_id);
end;
$$;

create or replace function public.rotation_overview(p_start_date date)
returns jsonb
language plpgsql
as $$
begin
  return private.rotation_overview(p_start_date);
end;
$$;

create or replace function public.shift_rotation(p_group_id uuid, p_from_date date, p_delta int)
returns jsonb
language plpgsql
as $$
begin
  return private.shift_rotation(p_group_id, p_from_date, p_delta);
end;
$$;

revoke execute on function public.join_group(text) from public, anon;
revoke execute on function public.regenerate_invite_code(uuid) from public, anon;
revoke execute on function public.rotation_overview(date) from public, anon;
revoke execute on function public.shift_rotation(uuid, date, int) from public, anon;

grant execute on function public.join_group(text) to authenticated;
grant execute on function public.regenerate_invite_code(uuid) to authenticated;
grant execute on function public.rotation_overview(date) to authenticated;
grant execute on function public.shift_rotation(uuid, date, int) to authenticated;
