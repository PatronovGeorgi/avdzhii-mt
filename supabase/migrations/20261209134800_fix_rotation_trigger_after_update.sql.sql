/*
# Fix rotation trigger timing: AFTER UPDATE so it sees the new position

1. Plain-English explanation
   - The auto-regeneration trigger on groups ran BEFORE the row was saved,
     so it regenerated events using the OLD starting position, leaving the
     calendar one change behind.
   - Fix: run AFTER the row is saved. The regeneration then always uses the
     position/time that was just stored.

2. Changes
   - private.groups_rotation_trigger simplified: compares OLD vs NEW values
     directly (no re-read) and is now an AFTER UPDATE trigger.
   - No other objects change.

3. Security
   - Unchanged: private-schema trigger function, no REST access.

4. Important notes
   - Regeneration happens only when start_position/default_meet_time
     actually changed and start_position is not null.
*/

create or replace function private.groups_rotation_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.start_position is not null
     and (old.start_position is distinct from new.start_position
          or old.default_meet_time is distinct from new.default_meet_time) then
    perform private.regen_group_events(new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists groups_rotation_sync on public.groups;
create trigger groups_rotation_sync
after update on public.groups
for each row
execute function private.groups_rotation_trigger();