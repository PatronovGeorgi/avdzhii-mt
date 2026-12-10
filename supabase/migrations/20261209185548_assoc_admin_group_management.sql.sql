/*
# Association-admin group management

1. Plain-English explanation
   - Association admins can now manage all real groups from the app:
     see every group with member count + invite code („Групи" section in
     Профил), create a new group ("Нова група"), and promote a member to
     group admin.
   - Association admins can also *view* another group (header switcher):
     its calendar, distribution and attendance lists, and create/edit
     events in it — but they can answer "Идвам/Не идвам" only in their
     own group. Regular members keep seeing only their own group; the
     demo group stays hidden from all listings.

2. New functions (public schema, thin wrappers over private impls)
   - `public.create_group(p_name text)` → jsonb
       { id, name, invite_code } — association admin only; generates a
       random 8-char invite code; the shared rotation season already
       exists, so nothing is copied there; start_position is set later
       by the group's admin.
   - `public.list_groups()` → jsonb
       [{ id, name, invite_code, member_count }] — association admin
       only; all real (non-demo) groups, newest first.
   - `public.set_group_admin(p_user_id uuid, p_is_admin boolean)` → void
       association admin only; flips a member's `role` between
       'admin' and 'member'.

3. RLS changes
   - `event_responses` INSERT/UPDATE/DELETE: add an association-admin
     arm so they can keep their own answers in any group they moderate,
     BUT only their own answers (`auth.uid() = user_id`) — an admin
     cannot write answers *as* someone else. Requirement 4: answering
     outside their own group is possible only where they can see the
     event; the UI hides the answer buttons for other groups anyway.
   - No changes to events policies: association admins already had
     insert/update/delete in any group via `private.is_association_admin()`.

4. Security
   - All three functions are SECURITY DEFINER impls in `private` with
     the role check inside; public wrappers only forward.
   - EXECUTE on wrappers granted to `authenticated`, revoked from
     PUBLIC/anon.
   - No destructive operations; no existing rows touched.
*/

-- ---------- private implementations ----------
create or replace function private.create_group_impl(p_name text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_code text;
begin
  if not private.is_association_admin() then
    raise exception 'Само администратор на сдружението';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'Въведете име на групата';
  end if;

  v_code := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));
  while exists (select 1 from public.groups where invite_code = v_code) loop
    v_code := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));
  end loop;

  insert into public.groups (name, invite_code)
  values (trim(p_name), v_code)
  returning id into v_id;

  return jsonb_build_object(
    'id', v_id,
    'name', trim(p_name),
    'invite_code', v_code
  );
end;
$$;

create or replace function private.list_groups_impl()
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb)
  from (
    select g.id, g.name, g.invite_code, g.created_at,
           (select count(*) from public.profiles p where p.group_id = g.id) as member_count
    from public.groups g
    where g.is_demo = false
  ) x;
$$;

create or replace function private.set_group_admin_impl(p_user_id uuid, p_is_admin boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not private.is_association_admin() then
    raise exception 'Само администратор на сдружението';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Не можете да променяте собствената си роля';
  end if;

  update public.profiles
  set role = case when p_is_admin then 'admin' else 'member' end
  where id = p_user_id
    and is_demo = false
    and group_id is not null;

  if not found then
    raise exception 'Потребителят не е намерен';
  end if;
end;
$$;

-- ---------- public wrappers ----------
create or replace function public.create_group(p_name text)
returns jsonb
language plpgsql
as $$
begin
  return private.create_group_impl(p_name);
end;
$$;

create or replace function public.list_groups()
returns jsonb
language plpgsql
as $$
begin
  return private.list_groups_impl();
end;
$$;

create or replace function public.set_group_admin(p_user_id uuid, p_is_admin boolean)
returns void
language plpgsql
as $$
begin
  perform private.set_group_admin_impl(p_user_id, p_is_admin);
end;
$$;

revoke execute on function public.create_group(text) from public, anon;
revoke execute on function public.list_groups() from public, anon;
revoke execute on function public.set_group_admin(uuid, boolean) from public, anon;

grant execute on function public.create_group(text) to authenticated;
grant execute on function public.list_groups() to authenticated;
grant execute on function public.set_group_admin(uuid, boolean) to authenticated;

-- ---------- RLS: association admins may keep their own answers in any group ----------
drop policy if exists "Members can insert own response" on public.event_responses;
create policy "Members can insert own response"
on public.event_responses for insert
to authenticated
with check (
  auth.uid() = user_id
  and exists (
    select 1 from public.events e
    where e.id = event_responses.event_id
      and (
        (e.group_id = private.current_group_id() and not private.is_demo_user())
        or private.is_association_admin()
      )
  )
);

drop policy if exists "Members can update own response" on public.event_responses;
create policy "Members can update own response"
on public.event_responses for update
to authenticated
using (
  auth.uid() = user_id
  and exists (
    select 1 from public.events e
    where e.id = event_responses.event_id
      and (
        (e.group_id = private.current_group_id() and not private.is_demo_user())
        or private.is_association_admin()
      )
  )
)
with check (auth.uid() = user_id);

drop policy if exists "Members can delete own response" on public.event_responses;
create policy "Members can delete own response"
on public.event_responses for delete
to authenticated
using (
  auth.uid() = user_id
  and exists (
    select 1 from public.events e
    where e.id = event_responses.event_id
      and (
        (e.group_id = private.current_group_id() and not private.is_demo_user())
        or private.is_association_admin()
      )
  )
);
