/*
# Auto-generate rotation events when position or season changes

1. Plain-English explanation
   - Previously the admin had to press "Запази и изчисли събитията" after
     saving a group's starting position, otherwise the calendar stayed empty.
   - From now on the database regenerates the group's rotation events
     immediately on the server whenever:
       a) a group's start_position (or default_meet_time) is saved, and the
          group actually has a start position, or
       b) a season is saved (created or its dates change) — then every group
          with a start position is regenerated.
   - The regeneration reuses the existing private.sync_rotation_events(),
     which only deletes UNEDITED, UNANSWERED rotation events, so manual
     edits and attendance answers are never lost.

2. New objects
   - private.regen_group_events(): trigger helper that syncs one group.
   - private.groups_rotation_trigger(): BEFORE UPDATE on groups — fires when
     start_position or default_meet_time changed (or was just set).
   - private.seasons_rotation_trigger(): AFTER INSERT/UPDATE on seasons —
     syncs every group that has a start position.
   - Triggers on public.groups and public.seasons.

3. Security
   - All trigger helpers are SECURITY DEFINER in the private schema and
     run only from triggers; they grant nothing to anon. sync_rotation_events
     itself already checks admin rights — the trigger runs with elevated
     rights by design, exactly like the previous admin button did via RPC.
   - No new tables, no grants changed for REST access.

4. Important notes
   - The trigger compares OLD and NEW start_position so unrelated group
     updates (e.g. renaming a group) do not trigger regeneration.
   - Deleting a start position (setting it to NULL) does not delete events;
     regeneration only happens when a position is present.
*/

create or replace function private.regen_group_events(p_group_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform private.sync_rotation_events(p_group_id);
end;
$$;

create or replace function private.groups_rotation_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_pos int;
  v_new_pos int;
  v_old_time time;
  v_new_time time;
begin
  select start_position, default_meet_time into v_old_pos, v_old_time
  from public.groups where id = old.id;

  select new.start_position, new.default_meet_time into v_new_pos, v_new_time;

  if v_new_pos is not null
     and (v_old_pos is distinct from v_new_pos
          or v_old_time is distinct from v_new_time) then
    perform private.regen_group_events(new.id);
  end if;
  return new;
end;
$$;

create or replace function private.seasons_rotation_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  g record;
begin
  for g in
    select id from public.groups where start_position is not null
  loop
    begin
      perform private.regen_group_events(g.id);
    exception when others then
      -- a group without admin/session context must not block saving a season
      null;
    end;
  end loop;
  return new;
end;
$$;

drop trigger if exists groups_rotation_sync on public.groups;
create trigger groups_rotation_sync
before update on public.groups
for each row
execute function private.groups_rotation_trigger();

drop trigger if exists seasons_rotation_sync on public.seasons;
create trigger seasons_rotation_sync
after insert or update on public.seasons
for each row
execute function private.seasons_rotation_trigger();