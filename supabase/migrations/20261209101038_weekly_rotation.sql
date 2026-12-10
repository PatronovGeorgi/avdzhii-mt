/*
# Weekly rotation: grounds, season, rotation pairs, group start positions,
# generated events, extra hunt days, shift/recalculate RPCs

1. Plain-English explanation
   - The association keeps a 6-pair weekend rotation of hunting grounds. Each
     week a group is on the next pair (wrapping 6 -> 1).
   - A season runs 03.10.2026 .. 10.01.2027. Each group has a starting pair
     (Снайперисти МТ starts at pair 5 on the season start). Group admins can
     set/change it and regenerate their generated events.
   - Generated "Лов" events are marked with source='rotation' so the
     recalculation can distinguish them from manually added or edited ones.
     Manually edited or attendance-carrying events are never silently
     deleted — the shift RPC returns a conflicts report instead.
   - Extra hunt days (holidays) are source='extra' and never touch the
     rotation.

2. New Tables
   - `rotation_pairs`: position 1..6, ground_saturday / ground_sunday (FK).
   - `seasons`: id, name, start_date, end_date, created_by.
   - `groups` new columns: `start_position` int null, `default_meet_time`
     time default '06:30'.
   - `events` new column: `source` text not null default 'manual'
     ('manual' | 'rotation' | 'extra').

3. Seed data
   - 12 hunting grounds (Сърнеково, Докузак, Гарваница, Сираково,
     Саботиново, Крантевци, Радославовци, Селище, Станково, Мишкова нива,
     Габрака, Шаренково), idempotent by name.
   - 6 rotation pairs in the given order.
   - Season 2026/27: 03.10.2026 .. 10.01.2027.
   - Снайперисти МТ start_position = 5.

4. Security
   - RLS: everyone signed-in reads rotation_pairs + seasons; only
     association admins write seasons; group admins update their own group's
     start_position/default_meet_time.
   - RPCs (private schema, authenticated only):
     - `sync_rotation_events(p_group_id)`: regenerate the group's rotation
       events for the current season, preserving edited/attended ones.
     - `shift_rotation(p_group_id, p_from_date, p_delta)`: recalculate from a
       date by ±1; deletes unedited/unanswered events, keeps edited/attended
       and reports both counts.
     - `rotation_overview(p_start_date)`: for the weekend starting
       p_start_date (Saturday), each group with a start position and its
       Saturday/Sunday grounds.

5. Important notes
   - Pair for a date: ((date - season.start)/7 + start_position - 1) mod 6 + 1.
   - The scheduled push job already picks events by date; extra days are
     covered by a daily 08:00 cron tick that also announces extras 2 days
     ahead (next migration updates the tick).
*/

-- ---------- rotation pairs ----------
create table if not exists public.rotation_pairs (
  position int primary key check (position between 1 and 6),
  ground_saturday uuid not null references public.hunting_grounds(id) on delete cascade,
  ground_sunday uuid not null references public.hunting_grounds(id) on delete cascade
);

alter table public.rotation_pairs enable row level security;
grant select on public.rotation_pairs to authenticated;

drop policy if exists "Members can read rotation" on public.rotation_pairs;
create policy "Members can read rotation"
on public.rotation_pairs for select
to authenticated
using (true);

-- ---------- seasons ----------
create table if not exists public.seasons (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  start_date date not null,
  end_date date not null,
  created_by uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.seasons enable row level security;
grant select, insert, update, delete on public.seasons to authenticated;

drop policy if exists "Members can read seasons" on public.seasons;
create policy "Members can read seasons"
on public.seasons for select
to authenticated
using (true);

drop policy if exists "Assoc admins can insert seasons" on public.seasons;
create policy "Assoc admins can insert seasons"
on public.seasons for insert
to authenticated
with check (private.is_association_admin());

drop policy if exists "Assoc admins can update seasons" on public.seasons;
create policy "Assoc admins can update seasons"
on public.seasons for update
to authenticated
using (private.is_association_admin())
with check (private.is_association_admin());

drop policy if exists "Assoc admins can delete seasons" on public.seasons;
create policy "Assoc admins can delete seasons"
on public.seasons for delete
to authenticated
using (private.is_association_admin());

-- ---------- groups: start position + default meet time ----------
alter table public.groups
  add column if not exists start_position int check (start_position between 1 and 6);

alter table public.groups
  add column if not exists default_meet_time time not null default '06:30';

grant update (start_position, default_meet_time) on public.groups to authenticated;

drop policy if exists "Group admins can update own rotation settings" on public.groups;
create policy "Group admins can update own rotation settings"
on public.groups for update
to authenticated
using (
  private.is_group_admin(id) or private.is_association_admin()
)
with check (
  private.is_group_admin(id) or private.is_association_admin()
);

-- ---------- events: source ----------
alter table public.events
  add column if not exists source text not null default 'manual'
  check (source in ('manual', 'rotation', 'extra'));

create index if not exists events_source_idx on public.events (source);

-- ---------- seed grounds ----------
insert into public.hunting_grounds (name, description)
select g.name, ''
from (values
  ('Сърнеково'), ('Докузак'),
  ('Гарваница'), ('Сираково'),
  ('Саботиново'), ('Крантевци'),
  ('Радославовци'), ('Селище'),
  ('Станково'), ('Мишкова нива'),
  ('Габрака'), ('Шаренково')
) as g(name)
where not exists (
  select 1 from public.hunting_grounds h where h.name = g.name
);

-- ---------- seed rotation pairs ----------
insert into public.rotation_pairs (position, ground_saturday, ground_sunday)
select pos, gs.id, gs2.id
from (values
  (1, 'Сърнеково', 'Докузак'),
  (2, 'Гарваница', 'Сираково'),
  (3, 'Саботиново', 'Крантевци'),
  (4, 'Радославовци', 'Селище'),
  (5, 'Станково', 'Мишкова нива'),
  (6, 'Габрака', 'Шаренково')
) as p(pos, saturday, sunday)
join public.hunting_grounds gs on gs.name = p.saturday
join public.hunting_grounds gs2 on gs2.name = p.sunday
where not exists (select 1 from public.rotation_pairs r where r.position = p.pos);

-- ---------- seed season 2026/27 ----------
insert into public.seasons (name, start_date, end_date, created_by)
select 'Сезон 2026/2027', '2026-10-03', '2027-01-10',
       (select id from public.profiles where email = 'gtpatronov@gmail.com')
where not exists (select 1 from public.seasons where name = 'Сезон 2026/2027');

-- ---------- Снайперисти МТ starts at pair 5 ----------
update public.groups
set start_position = 5
where name = 'Снайперисти МТ' and start_position is null;

-- ---------- sync RPC ----------
create or replace function private.sync_rotation_events(p_group_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group public.groups%rowtype;
  v_season public.seasons%rowtype;
  v_weeks int;
  v_pair public.rotation_pairs%rowtype;
  v_sat date;
  v_sun date;
  v_pair_index int;
  v_created int := 0;
begin
  if not (private.is_group_admin(p_group_id) or private.is_association_admin()) then
    raise exception 'Само администратор';
  end if;

  select * into v_group from public.groups where id = p_group_id;
  if v_group.start_position is null then
    raise exception 'Групата няма начална позиция';
  end if;

  select * into v_season from public.seasons order by start_date desc limit 1;
  if v_season.id is null then
    raise exception 'Няма създаден сезон';
  end if;

  -- Remove previous UNEDITED, UNANSWERED rotation events of this group
  delete from public.events
  where group_id = p_group_id
    and source = 'rotation'
    and event_date >= v_season.start_date
    and event_date <= v_season.end_date
    and not exists (
      select 1 from public.event_responses r where r.event_id = events.id
    )
    and notes = ''
    and meeting_point = 'Сбор по традиция'
    and type = 'лов';

  v_weeks := ((v_season.end_date - v_season.start_date) / 7) + 1;

  for w in 0..v_weeks - 1 loop
    v_sat := v_season.start_date + w * 7;
    v_sun := v_sat + 1;
    exit when v_sun > v_season.end_date;

    v_pair_index := (w + v_group.start_position - 1) % 6;
    select * into v_pair from public.rotation_pairs
    where position = v_pair_index + 1;

    if not exists (
      select 1 from public.events
      where group_id = p_group_id and event_date = v_sat and source = 'rotation'
    ) then
      insert into public.events
        (type, event_date, start_time, meeting_point, ground_id, group_id, notes, source)
      values
        ('лов', v_sat, v_group.default_meet_time, 'Сбор по традиция',
         v_pair.ground_saturday, p_group_id, '', 'rotation');
      v_created := v_created + 1;
    end if;

    if not exists (
      select 1 from public.events
      where group_id = p_group_id and event_date = v_sun and source = 'rotation'
    ) then
      insert into public.events
        (type, event_date, start_time, meeting_point, ground_id, group_id, notes, source)
      values
        ('лов', v_sun, v_group.default_meet_time, 'Сбор по традиция',
         v_pair.ground_sunday, p_group_id, '', 'rotation');
      v_created := v_created + 1;
    end if;
  end loop;

  return v_created;
end;
$$;

revoke execute on function private.sync_rotation_events(uuid)
from public, anon;
grant execute on function private.sync_rotation_events(uuid) to authenticated;

-- ---------- shift RPC ----------
create or replace function private.shift_rotation(
  p_group_id uuid,
  p_from_date date,
  p_delta int
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group public.groups%rowtype;
  v_season public.seasons%rowtype;
  v_deleted int := 0;
  v_kept int := 0;
  v_events record;
  v_weeks_from_start int;
  v_new_pos int;
begin
  if not (private.is_group_admin(p_group_id) or private.is_association_admin()) then
    raise exception 'Само администратор';
  end if;
  if p_delta not in (-1, 1) then
    raise exception 'Преместването може да е само +1 или -1';
  end if;

  select * into v_group from public.groups where id = p_group_id;
  select * into v_season from public.seasons order by start_date desc limit 1;

  if v_group.start_position is null or v_season.id is null then
    raise exception 'Няма сезон или начална позиция';
  end if;

  -- Count what would be kept (edited or answered) from p_from_date onwards
  for v_events in
    select * from public.events
    where group_id = p_group_id
      and source = 'rotation'
      and event_date >= p_from_date
      and event_date <= v_season.end_date
  loop
    if exists (
      select 1 from public.event_responses r where r.event_id = v_events.id
    ) then
      v_kept := v_kept + 1;
    elsif v_events.notes <> '' or v_events.meeting_point <> 'Сбор по традиция' then
      v_kept := v_kept + 1;
    else
      v_deleted := v_deleted + 1;
    end if;
  end loop;

  -- Shift the group's start position and regenerate from p_from_date
  v_new_pos := ((v_group.start_position - 1 + p_delta) % 6 + 6) % 6 + 1;

  update public.groups
  set start_position = v_new_pos
  where id = p_group_id;

  -- Recompute the group's start position as of p_from_date so regeneration
  -- aligns there: temporarily set start = position_of_week(p_from_date)+delta
  declare
    v_weeks int := ((p_from_date - v_season.start_date) / 7);
    v_pos_at_from int := ((v_weeks + v_new_pos - 1) % 6 + 6) % 6 + 1;
  begin
    -- position at p_from_date should now be v_pos_at_from; set the group's
    -- stored start so that sync from season start lands there:
    update public.groups
    set start_position = ((v_pos_at_from - 1 - v_weeks) % 6 + 6) % 6 + 1
    where id = p_group_id;
  end;

  -- Delete unedited, unanswered rotation events from p_from_date onwards;
  -- regenerate everything with the shifted position.
  delete from public.events
  where group_id = p_group_id
    and source = 'rotation'
    and event_date >= p_from_date
    and event_date <= v_season.end_date
    and not exists (
      select 1 from public.event_responses r where r.event_id = events.id
    )
    and notes = ''
    and meeting_point = 'Сбор по традиция'
    and type = 'лов';

  perform private.sync_rotation_events(p_group_id);

  return jsonb_build_object('deleted', v_deleted, 'kept', v_kept);
end;
$$;

revoke execute on function private.shift_rotation(uuid, date, int)
from public, anon;
grant execute on function private.shift_rotation(uuid, date, int) to authenticated;

-- ---------- overview RPC ----------
create or replace function private.rotation_overview(p_start_date date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
  v_row record;
  v_pos int;
  v_pair public.rotation_pairs%rowtype;
  v_weeks int;
  v_season_start date;
begin
  if extract(dow from p_start_date) <> 6 then
    raise exception 'Изберете събота';
  end if;

  select start_date into v_season_start
  from public.seasons order by start_date desc limit 1;

  v_result := '[]'::jsonb;

  for v_row in
    select g.id, g.name, g.start_position
    from public.groups g
    where g.start_position is not null
    order by g.name
  loop
    v_weeks := ((p_start_date - v_season_start) / 7);
    v_pos := ((v_weeks + v_row.start_position - 1) % 6 + 6) % 6 + 1;
    select * into v_pair from public.rotation_pairs where position = v_pos;

    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'group', v_row.name,
      'position', v_pos,
      'saturday', (select name from public.hunting_grounds where id = v_pair.ground_saturday),
      'sunday', (select name from public.hunting_grounds where id = v_pair.ground_sunday)
    ));
  end loop;

  return v_result;
end;
$$;

revoke execute on function private.rotation_overview(date)
from public, anon;
grant execute on function private.rotation_overview(date) to authenticated;
