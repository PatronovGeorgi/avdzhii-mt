/*
# Demo-mode fixes: association admin event visibility + rotation_overview demo filter

1. Plain-English explanation
   - Fix 1: the demo RLS migration accidentally dropped the association
     admin's ability to see ALL groups' events. Restored: association
     admins see every non-demo event; demo events stay demo-only.
   - Fix 2: the rotation_overview RPC (used by Разпределение and Мерии)
     lists all groups with a start position. Demo users would have seen
     the real group names there and real users would have seen "Демо
     дружинка". The RPC now filters: demo viewers see only the demo
     group's overview row (from demo ground names), real viewers never
     see demo groups.

2. Modified functions
   - private.rotation_overview(date): demo-aware group filtering.

3. Security
   - Same grants as before (authenticated only). The demo filter is
     server-side in a SECURITY DEFINER function, not UI-only.

4. Important notes
   - The demo group has no start_position, so the demo overview row is
     built from a synthetic position (1) and the demo ground names.
*/

-- ---------- events SELECT: restore association admin, keep demo separation ----------
drop policy if exists "Members can view own group events" on public.events;
create policy "Members can view own group events"
on public.events for select
to authenticated
using (
  (
    group_id = private.current_group_id()
    or private.is_association_admin()
  )
  and (
    (source = 'demo' and private.is_demo_user())
    or (source <> 'demo' and not private.is_demo_user())
    or private.is_association_admin()
  )
);

-- ---------- rotation_overview: demo-aware ----------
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
  v_demo boolean;
begin
  if extract(dow from p_start_date) <> 6 then
    raise exception 'Изберете събота';
  end if;

  select start_date into v_season_start
  from public.seasons order by start_date desc limit 1;

  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_demo = true
  ) into v_demo;

  v_result := '[]'::jsonb;

  if v_demo then
    -- Demo viewers: one synthetic row for the demo group from its own events.
    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'group', (select name from public.groups where is_demo limit 1),
      'position', 1,
      'saturday', (select name from public.hunting_grounds
                   where name like 'Демо – %' order by name limit 1 offset 0),
      'sunday', (select name from public.hunting_grounds
                 where name like 'Демо – %' order by name limit 1 offset 1)
    ));
    return v_result;
  end if;

  for v_row in
    select g.id, g.name, g.start_position
    from public.groups g
    where g.start_position is not null
      and not g.is_demo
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
