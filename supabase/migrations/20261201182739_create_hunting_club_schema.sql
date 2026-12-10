/*
# Hunting club schema: profiles, hunting grounds, events, attendance

1. Plain-English explanation
   - This migration creates the core data for the hunting group app:
     member profiles, hunting grounds ("мерии"), events, and attendance responses.
   - The very first user who registers becomes an Admin automatically;
     everyone after that becomes a Member.

2. New Tables
   - `profiles`: one row per app user. Holds email, display name (full_name)
     and role ('admin' or 'member'). Linked 1:1 to Supabase auth users.
   - `hunting_grounds`: hunting grounds ("мерии") with a name and description.
   - `events`: calendar events with type ('хранене', 'лов' | 'друго'),
     event_date (date), start_time, meeting_point, optional link to a hunting
     ground, notes, and the admin who created it.
   - `event_responses`: attendance answers. One row per (event, user) with
     response 'coming' / 'not_coming'. Unique constraint + client upsert lets
     members change their answer at any time.

3. Modified Tables
   - `auth.users`: a database trigger `on_auth_user_created` inserts a matching
     row into `profiles` when a user signs up. If the profiles table is empty
     (first user), the role is 'admin'; otherwise 'member'.

4. Security (RLS, grants)
   - Row Level Security enabled on all four tables.
   - All signed-in users can READ everything: profiles, grounds, events and
     responses (members must see who is coming).
   - Only admins can create/edit/delete hunting grounds and events,
     checked with the `is_admin()` security-definer helper
     (created AFTER the profiles table, BEFORE the policies that use it;
     EXECUTE revoked from public/anon, granted to authenticated).
   - Each member can write only their own attendance response
     (user_id defaults to the signed-in user).
   - Members can update only their own profile display name.
   - Grants given to `authenticated` only (no anon: the app requires sign-in).

5. Important notes
   - The signup trigger is SECURITY DEFINER because it writes into
     public.profiles on behalf of the signing-up user.
   - No transaction control statements; idempotent via IF NOT EXISTS /
     DROP POLICY IF EXISTS.
*/

-- ---------- profiles ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  role text not null default 'member' check (role in ('admin', 'member')),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

grant select, update(full_name) on public.profiles to authenticated;

drop policy if exists "Members can view all profiles" on public.profiles;
create policy "Members can view all profiles"
on public.profiles for select
to authenticated
using (true);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
on public.profiles for update
to authenticated
using (auth.uid() = id)
with check (auth.uid() = id);

-- ---------- helper: role check (needs profiles, must precede policies) ----------
create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- ---------- hunting grounds ----------
create table if not exists public.hunting_grounds (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  created_at timestamptz not null default now()
);

alter table public.hunting_grounds enable row level security;

grant select, insert, update, delete on public.hunting_grounds to authenticated;

drop policy if exists "Authenticated can view grounds" on public.hunting_grounds;
create policy "Authenticated can view grounds"
on public.hunting_grounds for select
to authenticated
using (true);

drop policy if exists "Admins can insert grounds" on public.hunting_grounds;
create policy "Admins can insert grounds"
on public.hunting_grounds for insert
to authenticated
with check (public.is_admin());

drop policy if exists "Admins can update grounds" on public.hunting_grounds;
create policy "Admins can update grounds"
on public.hunting_grounds for update
to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "Admins can delete grounds" on public.hunting_grounds;
create policy "Admins can delete grounds"
on public.hunting_grounds for delete
to authenticated
using (public.is_admin());

-- ---------- events ----------
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('хранене', 'лов', 'друго')),
  event_date date not null,
  start_time time not null,
  meeting_point text not null default '',
  ground_id uuid references public.hunting_grounds(id) on delete set null,
  notes text not null default '',
  created_by uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists events_event_date_idx on public.events (event_date);

alter table public.events enable row level security;

grant select, insert, update, delete on public.events to authenticated;

drop policy if exists "Authenticated can view events" on public.events;
create policy "Authenticated can view events"
on public.events for select
to authenticated
using (true);

drop policy if exists "Admins can insert events" on public.events;
create policy "Admins can insert events"
on public.events for insert
to authenticated
with check (public.is_admin());

drop policy if exists "Admins can update events" on public.events;
create policy "Admins can update events"
on public.events for update
to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "Admins can delete events" on public.events;
create policy "Admins can delete events"
on public.events for delete
to authenticated
using (public.is_admin());

-- ---------- attendance responses ----------
create table if not exists public.event_responses (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  response text not null check (response in ('coming', 'not_coming')),
  updated_at timestamptz not null default now(),
  unique (event_id, user_id)
);

create index if not exists event_responses_event_id_idx on public.event_responses (event_id);

alter table public.event_responses enable row level security;

grant select, insert, update, delete on public.event_responses to authenticated;

drop policy if exists "Authenticated can view responses" on public.event_responses;
create policy "Authenticated can view responses"
on public.event_responses for select
to authenticated
using (true);

drop policy if exists "Members can insert own response" on public.event_responses;
create policy "Members can insert own response"
on public.event_responses for insert
to authenticated
with check (auth.uid() = user_id);

drop policy if exists "Members can update own response" on public.event_responses;
create policy "Members can update own response"
on public.event_responses for update
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "Members can delete own response" on public.event_responses;
create policy "Members can delete own response"
on public.event_responses for delete
to authenticated
using (auth.uid() = user_id);

-- ---------- trigger: create profile on signup, first user is admin ----------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  is_first boolean;
begin
  select count(*) = 0 into is_first from public.profiles;
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    case when is_first then 'admin' else 'member' end
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();
