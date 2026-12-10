/*
# Allow events.source = 'demo'

1. Plain-English explanation
   - Demo-mode events (source='demo') were rejected by the events table's
     type check. The check now accepts 'demo' as a fourth source.

2. Modified constraints
   - events_source_check: ('manual','rotation','extra','demo').

3. Security
   - None; a check constraint only.

4. Important notes
   - Existing rows unaffected.
*/

alter table public.events drop constraint events_source_check;
alter table public.events
  add constraint events_source_check
  check (source in ('manual', 'rotation', 'extra', 'demo'));
