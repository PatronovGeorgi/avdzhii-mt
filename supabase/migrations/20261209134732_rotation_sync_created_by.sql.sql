/*
# Rotation sync: fill created_by automatically

1. Plain-English explanation
   - The events table requires a creator (created_by). When the browser
     created events, the signed-in user filled it. Now that the database
     regenerates events automatically inside triggers (no user session),
     inserts would fail with a missing creator.
   - Fix: the sync function fills created_by with the group's admin
     (fallback: any association admin) when it creates rotation events.

2. Changes
   - private.sync_rotation_events now inserts with an explicit created_by:
     the group's admin user, falling back to any association admin.
   - No table changes; no policy changes; created_by is derived
     server-side, never from client input.

3. Security
   - Unchanged; the function stays in the private schema, trigger-only.

4. Important notes
   - Existing rows keep their creator.
   - Admin pick: earliest-created admin profile (order by created_at, id),
     since min(uuid) is not a valid aggregate in Postgres.
*/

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
        (type, event_date, start_time, meeting_point, ground_id, group_id, notes, source, created_by)
      values
        ('лов', v_sat, v_group.default_meet_time, 'Сбор по традиция',
         v_pair.ground_saturday, p_group_id, '', 'rotation', v_creator);
      v_created := v_created + 1;
    end if;

    if not exists (
      select 1 from public.events
      where group_id = p_group_id and event_date = v_sun and source = 'rotation'
    ) then
      insert into public.events
        (type, event_date, start_time, meeting_point, ground_id, group_id, notes, source, created_by)
      values
        ('лов', v_sun, v_group.default_meet_time, 'Сбор по традиция',
         v_pair.ground_sunday, p_group_id, '', 'rotation', v_creator);
      v_created := v_created + 1;
    end if;
  end loop;

  return v_created;
end;
$$;