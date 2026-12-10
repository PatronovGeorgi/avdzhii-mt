/*
# Push subscriptions table

1. Plain-English explanation
   - Stores one browser push subscription per user (a user may register more
     than one device, hence endpoint is unique per row, not per user).
   - The frontend saves the subscription here after the user taps
     "Включи известията" in Профил.

2. New Tables
   - `push_subscriptions`
     - `id` uuid primary key
     - `user_id` uuid, owner, defaults to the signed-in user
     - `endpoint` text unique — the push service URL, used to find/replace rows
       when the same device re-subscribes
     - `p256dh` text — public encryption key half
     - `auth` text — public encryption key half
     - `created_at` timestamptz

3. Security (RLS, grants)
   - RLS enabled; users see all rows? No — users see and manage ONLY their own
     rows (SELECT/INSERT/UPDATE/DELETE scoped to auth.uid() = user_id).
   - Grant CRUD to `authenticated` only; no anon access.
   - Edge functions read rows with the service role, which bypasses RLS and
     receives its own grant.

4. Important notes
   - Only the browser-side public encryption keys (p256dh, auth) are stored,
     never the VAPID private key.
*/

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant select, delete on public.push_subscriptions to service_role;

drop policy if exists "Users can view own subscriptions" on public.push_subscriptions;
create policy "Users can view own subscriptions"
on public.push_subscriptions for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists "Users can insert own subscriptions" on public.push_subscriptions;
create policy "Users can insert own subscriptions"
on public.push_subscriptions for insert
to authenticated
with check (auth.uid() = user_id);

drop policy if exists "Users can update own subscriptions" on public.push_subscriptions;
create policy "Users can update own subscriptions"
on public.push_subscriptions for update
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "Users can delete own subscriptions" on public.push_subscriptions;
create policy "Users can delete own subscriptions"
on public.push_subscriptions for delete
to authenticated
using (auth.uid() = user_id);
