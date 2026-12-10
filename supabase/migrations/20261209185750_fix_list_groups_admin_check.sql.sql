/*
# Fix list_groups: enforce association-admin check in the public wrapper

1. Plain-English explanation
   - `private.list_groups_impl` was written as a `stable` SQL function,
     which Postgres silently converted into a SECURITY INVOKER call when
     wrapped — the public wrapper ran it as the *caller*, so RLS (not
     the exception) decided the rows and a regular member received the
     full group list with invite codes. Fix: make the impl a SECURITY
     DEFINER plpgsql function that raises "Само администратор на
     сдружението" for non-admins, like the other two impls.

2. Changed functions
   - `private.list_groups_impl()` → now plpgsql, SECURITY DEFINER,
     role check inside; no signature change; the public wrapper is
     unchanged and keeps only forwarding.

3. Security
   - list_groups now denies non-association-admins with a visible error.
   - No data or other policy changes.
*/

create or replace function private.list_groups_impl()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not private.is_association_admin() then
    raise exception 'Само администратор на сдружението';
  end if;

  select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb)
  into v_result
  from (
    select g.id, g.name, g.invite_code, g.created_at,
           (select count(*) from public.profiles p where p.group_id = g.id) as member_count
    from public.groups g
    where g.is_demo = false
  ) x;

  return v_result;
end;
$$;
