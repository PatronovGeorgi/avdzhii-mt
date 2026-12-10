/*
# Demo mode: "Демо дружинка" group, fake data, and strict RLS separation

1. Plain-English explanation
   - Visitors can try the app without registering: "Разгледай демо (без
     регистрация)" on the login screen signs them in anonymously and puts
     them straight into a separate demo group "Демо дружинка".
   - The demo world is self-contained: 6 fake hunting grounds (prefixed
     "Демо –"), its own events (source='demo') for the next 4 weekends,
     8 fake members with Bulgarian names and pre-filled answers.
   - Demo users can browse and answer Идвам/Не идвам on DEMO events only;
     they see no real groups, members or events. Enforced by RLS.
   - Every night demo answers are reset and demo events reseeded; demo
     visitors older than 7 days are deleted (cron migration follows).

2. Modified tables / columns
   - `groups`: add `is_demo boolean not null default false`.
   - `profiles`: add `is_demo boolean not null default false`.
   - `handle_new_user()`: anonymous users get role 'member', is_demo=true
     and group_id = demo group directly (no invite-code screen).

3. Seeded demo data (idempotent, by stable names/emails)
   - Group "Демо дружинка" (is_demo=true).
   - 6 grounds "Демо – …".
   - 8 fake members: anonymous auth.users rows (never sign in, stable
     emails demo1@demo.invalid … demo8@demo.invalid) + matching profiles
     (is_demo=true, member of the demo group).
   - Demo events + answers are seeded by private.demo_reset() (also used
     by the nightly cron).

4. Security (RLS) — see the demo_rls_policies migration; this one only
   adds columns, seeds and the signup trigger.

5. Important notes
   - private.demo_reset() wipes ALL demo answers and demo events, then
     reseeds 4 weekends × 2 events and spreads fake answers over the
     first 3 events.
   - This migration deliberately does NOT touch existing policies; the
     RLS hardening is a separate migration for reviewability.
*/

-- ---------- columns ----------
alter table public.groups
  add column if not exists is_demo boolean not null default false;

alter table public.profiles
  add column if not exists is_demo boolean not null default false;

-- ---------- demo group ----------
insert into public.groups (name, invite_code, is_demo)
select 'Демо дружинка', 'DEMO-NE-IZPOLZVAJ', true
where not exists (select 1 from public.groups where name = 'Демо дружинка');

-- ---------- demo grounds ----------
insert into public.hunting_grounds (name, description)
select g.name, 'Демонстрационна мерия'
from (values
  ('Демо – Дълбо поле'), ('Демо – Боровата гора'),
  ('Демо – Кършовски лъг'), ('Демо – Пършевица'),
  ('Демо – Лисичино'), ('Демо – Грамадето')
) as g(name)
where not exists (
  select 1 from public.hunting_grounds h where h.name = g.name
);

-- ---------- 8 fake members (anonymous auth users + profiles) ----------
do $$
declare
  v_group uuid;
  v_name text;
  v_uid uuid;
  v_email text;
  v_idx int := 0;
begin
  select id into v_group from public.groups where name = 'Демо дружинка';

  foreach v_name in array array[
    'Иван Демов', 'Георги Стрелков', 'Петър Ловчев', 'Никола Хълов',
    'Стоян Гъбчев', 'Васил Дивчев', 'Христо Момков', 'Димитър Янев'
  ] loop
    v_idx := v_idx + 1;
    v_email := 'demo' || v_idx || '@demo.invalid';
    v_uid := null;

    select id into v_uid from public.profiles where email = v_email limit 1;
    if v_uid is null then
      insert into auth.users (id, email, email_confirmed_at, is_anonymous,
                              aud, role, created_at, updated_at,
                              raw_app_meta_data, raw_user_meta_data)
      values (gen_random_uuid(), v_email, now(), true,
              'authenticated', 'authenticated', now(), now(), '{}', '{}')
      returning id into v_uid;
    end if;

    insert into public.profiles (id, email, full_name, role, group_id, is_association_admin, is_demo)
    values (v_uid, v_email, v_name, 'member', v_group, false, true)
    on conflict (id) do update set full_name = excluded.full_name;
  end loop;
end $$;

-- cleanup of my earlier anonymous curl-test user (empty email, no profile group)
delete from public.profiles p
using auth.users u
where p.id = u.id and u.is_anonymous and u.email is distinct from ''
  and lower(u.email) like 'demo%@demo.invalid' = false
  and u.email <> ''
  and p.email = ''
  and p.group_id is null;

-- ---------- handle_new_user: anonymous visitors join the demo group ----------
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
    values (new.id, '', '', 'member', v_demo_group, false, true);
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

-- ---------- demo reset + seed ----------
create or replace function private.demo_reset()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group uuid;
  v_creator uuid;
  v_grounds uuid[];
  v_sat date;
  v_sun date;
  v_weekend0 date;
  v_member_ids uuid[];
begin
  select id into v_group from public.groups where name = 'Демо дружинка';
  if v_group is null then return; end if;

  select array_agg(id order by name) into v_grounds
  from public.hunting_grounds where name like 'Демо – %';
  if v_grounds is null or array_length(v_grounds, 1) < 6 then return; end if;

  delete from public.event_responses r
  using public.events e
  where r.event_id = e.id and e.group_id = v_group;

  delete from public.events where group_id = v_group and source = 'demo';

  select array_agg(id order by email) into v_member_ids
  from public.profiles
  where is_demo and email like 'demo%@demo.invalid';
  if v_member_ids is null or array_length(v_member_ids, 1) < 8 then return; end if;

  select id into v_creator from public.profiles
  where is_demo and email like 'demo%@demo.invalid'
  order by email limit 1;

  -- Saturday of the current week (Monday + 5), so weekend 0 is always
  -- upcoming or current.
  v_weekend0 := (date_trunc('week', (now() at time zone 'Europe/Sofia'))::date + 5);

  for w in 0..3 loop
    v_sat := v_weekend0 + w * 7;
    v_sun := v_sat + 1;
    insert into public.events
      (type, event_date, start_time, meeting_point, ground_id, group_id, notes, source, created_by)
    values
      ('лов', v_sat, '06:30', 'Сбор на църквата', v_grounds[(w * 2) % 6 + 1], v_group, '', 'demo', v_creator),
      ('лов', v_sun, '06:30', 'Сбор на църквата', v_grounds[(w * 2) % 6 + 2], v_group, '', 'demo', v_creator);
  end loop;

  -- fake answers over the first 3 events; leave later events unanswered
  insert into public.event_responses (event_id, user_id, response)
  select e.id, m.id,
         case when (m.ord <= 5) then 'coming' else 'not_coming' end
  from (values (0),(1),(2)) as d(offset_row)
  cross join lateral (
    select e.id from public.events e
    where e.group_id = v_group and e.source = 'demo'
    order by e.event_date, e.start_time
    offset d.offset_row limit 1
  ) e
  cross join lateral (
    select p.id, row_number() over (order by p.email) as ord
    from public.profiles p
    where p.is_demo and p.email like 'demo%@demo.invalid'
  ) m
  where (m.ord + d.offset_row) % 4 <> 0
  on conflict (event_id, user_id) do nothing;
end;
$$;

select private.demo_reset();
