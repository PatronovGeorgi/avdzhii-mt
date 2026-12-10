/*
# Strict demo isolation: admins never see demo data, grounds get ownership

1. Plain-English explanation
   - Association admins saw demo events/grounds/members mixed with real
     data, because every "association admin sees everything" policy also
     matched demo rows. From now on:
       * Real users (INCLUDING association admins) never see demo rows.
       * Demo users see only demo rows.
   - Hunting grounds get ownership: the 6 demo grounds belong to the demo
     group (new nullable group_id column); real grounds have group_id
     NULL. Demo users see only owned demo grounds; real users only
     grounds without a group. Association admins manage real grounds only.
   - Demo visitors get the display name "Гост" (instead of blank).

2. Modified tables / columns
   - `hunting_grounds`: add `group_id uuid null FK groups`. Backfilled to
     the demo group for the 6 "Демо – …" grounds.
   - `handle_new_user()`: anonymous users get full_name 'Гост'.

3. Policy changes
   - hunting_grounds SELECT: demo users -> only their group's grounds;
     real users (incl. admins) -> only group-less grounds.
   - hunting_grounds INSERT/UPDATE/DELETE: association admins, real
     grounds only (group_id is null).
   - events SELECT: demo users -> only demo-group events; real users
     (incl. admins) -> only non-demo events of their group (admins: all
     groups' non-demo events).
   - event_responses SELECT: same split via the event's source/group.
   - groups SELECT: admins see all NON-demo groups; demo users their own.
   - rotation_pairs SELECT: demo users excluded (demo has its own world).

4. Security changes
   - All rules stay in RLS; UI hiding is convenience only.

5. Important notes
   - The push sender additionally skips demo events (edge function change
     follows separately).
   - Existing blank demo visitor profiles renamed to 'Гост' below.
*/

-- ---------- grounds ownership ----------
alter table public.hunting_grounds
  add column if not exists group_id uuid references public.groups(id) on delete cascade;

update public.hunting_grounds h
set group_id = (select id from public.groups where name = 'Демо дружинка')
where h.name like 'Демо – %'
  and h.group_id is null;

-- ---------- hunting_grounds policies ----------
drop policy if exists "Members can view grounds" on public.hunting_grounds;
create policy "Members can view grounds"
on public.hunting_grounds for select
to authenticated
using (
  case
    when private.is_demo_user() then group_id = private.current_group_id()
    else group_id is null
  end
);

drop policy if exists "Assoc admins can insert grounds" on public.hunting_grounds;
create policy "Assoc admins can insert grounds"
on public.hunting_grounds for insert
to authenticated
with check (private.is_association_admin() and group_id is null);

drop policy if exists "Assoc admins can update grounds" on public.hunting_grounds;
create policy "Assoc admins can update grounds"
on public.hunting_grounds for update
to authenticated
using (private.is_association_admin() and group_id is null)
with check (private.is_association_admin() and group_id is null);

drop policy if exists "Assoc admins can delete grounds" on public.hunting_grounds;
create policy "Assoc admins can delete grounds"
on public.hunting_grounds for delete
to authenticated
using (private.is_association_admin() and group_id is null);

-- ---------- events SELECT: admins never see demo ----------
drop policy if exists "Members can view own group events" on public.events;
create policy "Members can view own group events"
on public.events for select
to authenticated
using (
  case
    when private.is_demo_user() then
      group_id = private.current_group_id()
    else
      source <> 'demo'
      and (group_id = private.current_group_id() or private.is_association_admin())
  end
);

-- ---------- event_responses SELECT ----------
drop policy if exists "Members can view own group responses" on public.event_responses;
create policy "Members can view own group responses"
on public.event_responses for select
to authenticated
using (
  exists (
    select 1 from public.events e
    where e.id = event_id
      and (
        case
          when private.is_demo_user() then e.group_id = private.current_group_id()
          else e.source <> 'demo'
            and (e.group_id = private.current_group_id() or private.is_association_admin())
        end
      )
  )
);

-- ---------- groups SELECT: admins never see demo group ----------
drop policy if exists "Members can read own group" on public.groups;
create policy "Members can read own group"
on public.groups for select
to authenticated
using (
  case
    when private.is_demo_user() then id = private.current_group_id()
    else (not is_demo) and (id = private.current_group_id() or private.is_association_admin())
  end
);

-- ---------- rotation_pairs: demo users excluded ----------
drop policy if exists "Members can read rotation" on public.rotation_pairs;
create policy "Members can read rotation"
on public.rotation_pairs for select
to authenticated
using (not private.is_demo_user());

-- ---------- "Гост" name for demo visitors ----------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.profiles%rowtype;
  v_demo_group uuid;
begin
  if coalesce(new.is_anonymous, false) then
    select id into v_demo_group from public.groups where name = 'Демо дружинка' limit 1;
    insert into public.profiles (id, email, full_name, role, group_id, is_association_admin, is_demo)
    values (new.id, '', 'Гост', 'member', v_demo_group, false, true);
    return new;
  end if;

  select * into v_existing
  from public.profiles
  where lower(email) = lower(coalesce(new.email, ''))
  order by created_at asc
  limit 1;

  if v_existing.id is not null then
    insert into public.profiles (id, email, full_name, role, group_id, is_association_admin, is_demo)
    values (
      new.id,
      coalesce(new.email, ''),
      coalesce(new.raw_user_meta_data ->> 'full_name', v_existing.full_name),
      v_existing.role,
      v_existing.group_id,
      v_existing.is_association_admin,
      v_existing.is_demo
    );
    return new;
  end if;

  insert into public.profiles (id, email, full_name, role, group_id, is_association_admin, is_demo)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    'member',
    null,
    false,
    false
  );
  return new;
end;
$$;

update public.profiles
set full_name = 'Гост'
where is_demo and email = '' and full_name = '';
