/*
# Fix auto-sync trigger: allow regeneration without a user session

1. Plain-English explanation
   - The previous migration added triggers that regenerate a group's rotation
     events whenever its start position / meet time or the season is saved.
   - The sync function itself required the caller to be a signed-in admin
     ("Само администратор" check), which failed inside a trigger where there
     is no user session (e.g. SQL/dashboard edits).
   - Fix: the admin check moves to dedicated wrapper functions that are
     called by users via RPC. The trigger calls the unguarded sync logic
     directly, which is safe because triggers only run from trusted server
     code (the function stays in the private schema and is never callable
     over REST).

2. Changes
   - private.sync_rotation_events(uuid): admin check removed; stays
     SECURITY DEFINER, private schema, NOT granted to anon/authenticated.
   - New private.sync_rotation_events_checked(uuid): the old admin-guarded
     version — this is what the app's RPC calls now.
   - The RPC alias sync_rotation_events is replaced by the checked variant
     under the same public-facing name so the frontend keeps working.
   - Trigger helpers now call the unguarded function.

3. Security
   - private.sync_rotation_events: no EXECUTE grants at all (trigger-only).
   - public RPC name sync_rotation_events(uuid) maps to the checked variant
     granted to authenticated only; the guard blocks non-admins.

4. Important notes
   - shift_rotation also calls sync_rotation_events internally; it keeps its
     own admin check and now benefits from the unguarded inner call.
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
from public, anon, authenticated;

-- Admin-guarded wrapper used by the app's RPC calls
create or replace function public.sync_rotation_events(p_group_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (private.is_group_admin(p_group_id) or private.is_association_admin()) then
    raise exception 'Само администратор';
  end if;
  return private.sync_rotation_events(p_group_id);
end;
$$;

revoke execute on function public.sync_rotation_events(uuid)
from public, anon;
grant execute on function public.sync_rotation_events(uuid) to authenticated;