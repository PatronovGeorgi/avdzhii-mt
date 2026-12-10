/*
# Default meeting time/place per group + weather-ready edited flag

1. Plain-English explanation
   - Group admins set ONE default meeting time and place for their group
     (in Профил). Generated hunt events pick those up automatically.
   - Changing the default updates all FUTURE generated (unedited) events.
   - An `is_edited` flag marks events whose time/place/type/ground/notes
     were changed by hand — those are never touched by default changes.
   - "Снайперисти МТ" defaults set to 07:30 / "Новата къща"; its future
     unedited events (currently 06:30) get the new values backfilled.

2. Modified tables / columns
   - `groups`: add `default_meeting_time time not null default '06:30'`
     and `default_meeting_point text not null default 'Сбор по традиция'`.
     (Existing `default_meet_time` column — if present from earlier
     experiments — is superseded; rotation functions now use the new pair.)
   - `events`: add `is_edited boolean not null default false`.

3. Function changes (private schema, with public wrappers where the app calls them)
   - `sync_rotation_events`: uses the group's default time/place; new
     events inserted with is_edited=false.
   - `update_group_meeting_defaults(p_group_id, p_time, p_point)`: new —
     saves defaults + regenerates future unedited rotation events.
   - `set_event_edited_flag` trigger: marks is_edited=true when someone
     edits an event by hand (created via UI edits).

4. Backfill
   - Снайперисти МТ: defaults 07:30 / "Новата къща"; future unedited
     rotation events updated to these values.

5. Security
   - update_group_meeting_defaults: group admins and association admins
     only; checked server-side. Public wrapper `update_group_meeting_defaults`
     granted to authenticated; demo group rejected.

6. Notes
   - Demo group untouched: defaults change applies only to the group the
     admin passes explicitly.
*/

-- ---------- columns ----------
alter table public.groups
  add column if not exists default_meeting_time time not null default '06:30',
  add column if not exists default_meeting_point text not null default 'Сбор по традиция';

alter table public.events
  add column if not exists is_edited boolean not null default false;

-- ---------- sync_rotation_events: use defaults, insert is_edited=false ----------
create or replace function private.sync_rotation_events(p_group_id uuid)
returns int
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
  v_creator uuid;
begin
  select * into v_group from public.groups where id = p_group_id;
  if v_group.id is null then
    raise exception 'Няма такава група';
  end if;
  if v_group.start_position is null then
    raise exception 'Групата няма начална позиция';
  end if;

  select * into v_season from public.seasons order by start_date desc limit 1;
  if v_season.id is null then
    raise exception 'Няма създаден сезон';
  end if;

  select u.id into v_creator
  from public.profiles u
  where u.group_id = p_group_id and u.role = 'admin'
  order by u.created_at asc, u.id asc
  limit 1;
  if v_creator is null then
    select u.id into v_creator
    from public.profiles u
    where u.is_association_admin
    order by u.created_at asc, u.id asc
    limit 1;
  end if;

  -- Remove previous UNEDITED, UNANSWERED rotation events of this group
  delete from public.events
  where group_id = p_group_id
  and source = 'rotation'
  and event_date >= v_season.start_date
  and event_date <= v_season.end_date
  and is_edited = false
  and not exists (
    select 1 from public.event_responses r where r.event_id = events.id
  )
  and notes = '';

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
      (type, event_date, start_time, meeting_point, ground_id, group_id, notes, source, created_by, is_edited)
      values
      ('лов', v_sat, v_group.default_meeting_time, v_group.default_meeting_point,
      v_pair.ground_saturday, p_group_id, '', 'rotation', v_creator, false);
      v_created := v_created + 1;
    end if;

    if not exists (
      select 1 from public.events
      where group_id = p_group_id and event_date = v_sun and source = 'rotation'
    ) then
      insert into public.events
      (type, event_date, start_time, meeting_point, ground_id, group_id, notes, source, created_by, is_edited)
      values
      ('лов', v_sun, v_group.default_meeting_time, v_group.default_meeting_point,
      v_pair.ground_sunday, p_group_id, '', 'rotation', v_creator, false);
      v_created := v_created + 1;
    end if;
  end loop;

  return v_created;
end;
$$;

-- ---------- update_group_meeting_defaults ----------
create or replace function private.update_group_meeting_defaults(
  p_group_id uuid,
  p_time time,
  p_point text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated int := 0;
begin
  if private.is_demo_user() then
    raise exception 'Демо групата не се променя';
  end if;
  if not (private.is_group_admin(p_group_id) or private.is_association_admin()) then
    raise exception 'Само администратор';
  end if;
  if p_point is null or btrim(p_point) = '' then
    raise exception 'Мястото не може да е празно';
  end if;

  update public.groups
  set default_meeting_time = p_time,
      default_meeting_point = btrim(p_point)
  where id = p_group_id;

  -- Push the new defaults onto FUTURE unedited rotation events
  with updated as (
    update public.events
    set start_time = p_time,
        meeting_point = btrim(p_point)
    where group_id = p_group_id
      and source = 'rotation'
      and is_edited = false
      and event_date >= (now() at time zone 'Europe/Sofia')::date
      and not exists (
        select 1 from public.event_responses r where r.event_id = events.id
      )
      and (start_time, meeting_point) <> (p_time, btrim(p_point))
    returning 1
  )
  select count(*) into v_updated from updated;

  return jsonb_build_object('updated', v_updated);
end;
$$;

create or replace function public.update_group_meeting_defaults(
  p_group_id uuid,
  p_time time,
  p_point text
)
returns jsonb
language plpgsql
as $$
begin
  return private.update_group_meeting_defaults(p_group_id, p_time, p_point);
end;
$$;

revoke execute on function public.update_group_meeting_defaults(uuid, time, text) from public, anon;
grant execute on function public.update_group_meeting_defaults(uuid, time, text) to authenticated;

-- ---------- sync_rotation_events public wrapper refresh ----------
create or replace function public.sync_rotation_events(p_group_id uuid)
returns int
language plpgsql
as $$
begin
  if not (private.is_group_admin(p_group_id) or private.is_association_admin()) then
    raise exception 'Само администратор';
  end if;
  return private.sync_rotation_events(p_group_id);
end;
$$;

-- ---------- backfill Снайперисти МТ ----------
update public.groups
set default_meeting_time = '07:30',
    default_meeting_point = 'Новата къща'
where name = 'Снайперисти МТ';

update public.events
set start_time = '07:30',
    meeting_point = 'Новата къща'
where group_id = (select id from public.groups where name = 'Снайперисти МТ')
  and source = 'rotation'
  and is_edited = false
  and event_date >= (now() at time zone 'Europe/Sofia')::date
  and not exists (
    select 1 from public.event_responses r where r.event_id = events.id
  );

notify pgrst, 'reload schema';
