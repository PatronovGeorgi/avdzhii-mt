/*
# Multi-tenant restructure: association, groups, group roles, invite codes

1. Plain-English explanation
   - The app becomes a hunting ASSOCIATION ("Авджии МТ") made of groups.
   - New table `groups`: each group has a name and an invite code that new
     members enter to join. First group created: "Снайперисти МТ".
   - `profiles` changes:
     - `role` now means the role IN THE USER'S GROUP: 'admin' or 'member'.
     - New `is_association_admin` boolean: can manage groups and hunting
       grounds across the whole association.
     - New `group_id`: each user belongs to exactly one group (nullable:
       users who have not entered an invite code yet).
   - The existing user (gtpatronov@gmail.com, Георги Патронов) is made
     association admin AND admin of "Снайперисти МТ".
   - All existing events are linked to "Снайперисти МТ" so nothing is lost.
   - The signup trigger now creates profiles without a group; the user joins
     one later by entering an invite code.

2. New Tables
   - `groups`
     - `id` uuid primary key
     - `name` text not null
     - `invite_code` text not null unique (8-char)
     - `created_at` timestamptz

3. Modified Tables
   - `profiles`: add `group_id` (FK to groups, nullable), add
     `is_association_admin` boolean default false.
   - `events`: add `group_id` uuid NOT NULL FK to groups (backfill to
     Снайперисти МТ first, then NOT VALID check + validate to avoid a
     full-table rewrite lock).
   - `hunting_grounds`: policies recreated — grounds are association-wide:
     every signed-in member reads them, only association admins write.

4. Security (RLS, grants)
   - `groups`: RLS enabled. Members read only their own group (header +
     profile). Association admins read all groups and manage them. The
     invite-code JOIN goes through a security-definer RPC
     (`private.join_group`) — users cannot set group_id directly.
   - `events`: SELECT scoped to the user's own group; INSERT/UPDATE/DELETE
     scoped to group admins of that group; association admins also manage.
   - New RPCs `private.join_group` / `private.regenerate_invite_code` are
     granted to authenticated only (revoked from public/anon).

5. Important notes
   - Old `is_admin()` helpers (public and private) are dropped AFTER their
     dependent ground policies are recreated; policies now use
     `private.is_group_admin(uuid)` and `private.is_association_admin()`.
*/

-- ---------- groups ----------
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  invite_code text not null unique,
  created_at timestamptz not null default now()
);

alter table public.groups enable row level security;

grant select, insert, update, delete on public.groups to authenticated;
grant select on public.groups to service_role;

-- First group: Снайперисти МТ (idempotent by name)
insert into public.groups (name, invite_code)
select 'Снайперисти МТ', 'SNAYPERI1'
where not exists (select 1 from public.groups where name = 'Снайперисти МТ');

-- ---------- profiles: group + association-admin flag ----------
alter table public.profiles
  add column if not exists group_id uuid references public.groups(id) on delete set null;

alter table public.profiles
  add column if not exists is_association_admin boolean not null default false;

create index if not exists profiles_group_id_idx on public.profiles (group_id);

-- Existing user: association admin + admin of Снайперисти МТ
update public.profiles p
set
  is_association_admin = true,
  role = 'admin',
  group_id = (select id from public.groups where name = 'Снайперисти МТ')
where p.email = 'gtpatronov@gmail.com';

-- ---------- events: belong to a group ----------
alter table public.events
  add column if not exists group_id uuid references public.groups(id) on delete cascade;

-- Backfill existing rows to the first group (no-op when table is empty)
update public.events e
set group_id = (select id from public.groups where name = 'Снайперисти МТ')
where e.group_id is null;

-- Enforce NOT NULL without a risky full-table rewrite:
alter table public.events
  drop constraint if exists events_group_id_required;

alter table public.events
  add constraint events_group_id_required
  check (group_id is not null) not valid;

alter table public.events
  validate constraint events_group_id_required;

create index if not exists events_group_id_idx on public.events (group_id, event_date);

-- ---------- private helpers (replaces is_admin) ----------
create or replace function private.current_group_id()
returns uuid
language sql
security definer
set search_path = public
stable
as $$
  select group_id from public.profiles where id = auth.uid()
$$;

create or replace function private.is_association_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_association_admin = true
  )
$$;

create or replace function private.is_group_admin(p_group_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and role = 'admin'
      and group_id = p_group_id
  )
$$;

revoke execute on function private.current_group_id()
from public, anon, authenticated;
revoke execute on function private.is_association_admin()
from public, anon, authenticated;
revoke execute on function private.is_group_admin(uuid)
from public, anon, authenticated;

-- ---------- groups policies ----------
drop policy if exists "Members can read own group" on public.groups;
create policy "Members can read own group"
on public.groups for select
to authenticated
using (
  id = private.current_group_id()
  or private.is_association_admin()
);

drop policy if exists "Assoc admins can create groups" on public.groups;
create policy "Assoc admins can create groups"
on public.groups for insert
to authenticated
with check (private.is_association_admin());

drop policy if exists "Assoc admins can update groups" on public.groups;
create policy "Assoc admins can update groups"
on public.groups for update
to authenticated
using (private.is_association_admin())
with check (private.is_association_admin());

drop policy if exists "Assoc admins can delete groups" on public.groups;
create policy "Assoc admins can delete groups"
on public.groups for delete
to authenticated
using (private.is_association_admin());

-- ---------- hunting grounds: association-wide ----------
drop policy if exists "Authenticated can view grounds" on public.hunting_grounds;
create policy "Members can view grounds"
on public.hunting_grounds for select
to authenticated
using (true);

drop policy if exists "Admins can insert grounds" on public.hunting_grounds;
create policy "Assoc admins can insert grounds"
on public.hunting_grounds for insert
to authenticated
with check (private.is_association_admin());

drop policy if exists "Admins can update grounds" on public.hunting_grounds;
create policy "Assoc admins can update grounds"
on public.hunting_grounds for update
to authenticated
using (private.is_association_admin())
with check (private.is_association_admin());

drop policy if exists "Admins can delete grounds" on public.hunting_grounds;
create policy "Assoc admins can delete grounds"
on public.hunting_grounds for delete
to authenticated
using (private.is_association_admin());

-- ---------- events policies: group-scoped ----------
drop policy if exists "Authenticated can view events" on public.events;
drop policy if exists "Admins can insert events" on public.events;
drop policy if exists "Admins can update events" on public.events;
drop policy if exists "Admins can delete events" on public.events;

create policy "Members can view own group events"
on public.events for select
to authenticated
using (
  group_id = private.current_group_id()
  or private.is_association_admin()
);

create policy "Group admins can insert events"
on public.events for insert
to authenticated
with check (
  private.is_group_admin(group_id)
  or private.is_association_admin()
);

create policy "Group admins can update events"
on public.events for update
to authenticated
using (
  private.is_group_admin(group_id)
  or private.is_association_admin()
)
with check (
  private.is_group_admin(group_id)
  or private.is_association_admin()
);

create policy "Group admins can delete events"
on public.events for delete
to authenticated
using (
  private.is_group_admin(group_id)
  or private.is_association_admin()
);

-- ---------- responses: visibility follows the event's group ----------
drop policy if exists "Authenticated can view responses" on public.event_responses;
create policy "Members can view own group responses"
on public.event_responses for select
to authenticated
using (
  exists (
    select 1 from public.events e
    where e.id = event_id
      and (e.group_id = private.current_group_id()
           or private.is_association_admin())
  )
);

-- ---------- join group via invite code (security definer RPC) ----------
create or replace function private.join_group(p_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group_id uuid;
begin
  select id into v_group_id
  from public.groups
  where lower(invite_code) = lower(trim(p_code));

  if v_group_id is null then
    raise exception 'Невалиден код за група';
  end if;

  update public.profiles
  set group_id = v_group_id
  where id = auth.uid() and group_id is null;

  if not found then
    raise exception 'Вече сте член на група';
  end if;

  return v_group_id;
end;
$$;

revoke execute on function private.join_group(text)
from public, anon;
grant execute on function private.join_group(text) to authenticated;

-- ---------- regenerate invite code (group admins / assoc admins) ----------
create or replace function private.regenerate_invite_code(p_group_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new_code text;
begin
  if not (private.is_group_admin(p_group_id) or private.is_association_admin()) then
    raise exception 'Само администратор';
  end if;

  v_new_code := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));

  update public.groups
  set invite_code = v_new_code
  where id = p_group_id;

  return v_new_code;
end;
$$;

revoke execute on function private.regenerate_invite_code(uuid)
from public, anon;
grant execute on function private.regenerate_invite_code(uuid) to authenticated;

-- ---------- drop the old single-tenant helper ----------
drop function if exists public.is_admin();
drop function if exists private.is_admin();

-- ---------- signup trigger: no group at signup ----------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role, group_id, is_association_admin)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    'member',
    null,
    false
  );
  return new;
end;
$$;
