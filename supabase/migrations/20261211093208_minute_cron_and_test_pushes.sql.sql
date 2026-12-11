/*
# Minute-level cron gate + scheduled test pushes

1. New Tables
- `test_pushes` — scheduled test notifications created by the app owner
  from the "Пробни известия" panel:
  - `owner_id` (uuid, auth user, not null) — the app owner who created it
  - `kind` (text: 'weekend' | 'reminder') — which scheduled send it mimics
  - `recipients` (text: 'self' | 'group') — only me, or every member of
    the group (real pushes, confirmed in the UI)
  - `group_id` (uuid → groups) — whose events are announced
  - `saturday` (date) — the Saturday of the target weekend
  - `send_at` (timestamptz) — when the cron should fire it
  - `sent_at` (timestamptz, null until the cron processes it)

2. Security
- RLS enabled; SELECT/INSERT/DELETE only for the app owner
  (private.is_app_owner()) and only their own rows.
- service_role gets SELECT + UPDATE (the tick reads due rows and sets
  sent_at). No UPDATE grant for authenticated.

3. Scheduling change
- private.push_cron_tick() now computes due-ness in SQL (cheap, no HTTP
  when nothing to do): any non-demo group whose announcement or reminder
  weekday matches, Sofia time has passed the scheduled time, and the
  target Saturday was not sent yet; or any scheduled test_pushes row due.
- The hourly cron job is rescheduled to run every minute ('* * * * *');
  the full comparison (HH:MM) happens in the send-push function.
*/

CREATE TABLE IF NOT EXISTS public.test_pushes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('weekend', 'reminder')),
  recipients text NOT NULL CHECK (recipients IN ('self', 'group')),
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  saturday date NOT NULL,
  send_at timestamptz NOT NULL,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.test_pushes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "App owner can view own test pushes" ON public.test_pushes;
CREATE POLICY "App owner can view own test pushes"
ON public.test_pushes FOR SELECT
TO authenticated
USING (private.is_app_owner() AND owner_id = auth.uid());

DROP POLICY IF EXISTS "App owner can create own test pushes" ON public.test_pushes;
CREATE POLICY "App owner can create own test pushes"
ON public.test_pushes FOR INSERT
TO authenticated
WITH CHECK (private.is_app_owner() AND owner_id = auth.uid());

DROP POLICY IF EXISTS "App owner can cancel own test pushes" ON public.test_pushes;
CREATE POLICY "App owner can cancel own test pushes"
ON public.test_pushes FOR DELETE
TO authenticated
USING (private.is_app_owner() AND owner_id = auth.uid());

GRANT SELECT, INSERT, DELETE ON public.test_pushes TO authenticated;
GRANT SELECT, UPDATE ON public.test_pushes TO service_role;

CREATE OR REPLACE FUNCTION private.push_cron_tick()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
DECLARE
  v_secret text;
  v_url text;
  v_now timestamptz := now();
  v_sofia timestamptz := v_now AT TIME ZONE 'Europe/Sofia';
  v_dow int := extract(dow FROM v_sofia)::int; -- 0=Sun..6=Sat
  v_today date := v_sofia::date;
  v_sat date := CASE WHEN v_dow = 0 THEN v_today ELSE v_today + (6 - v_dow) END;
  v_dates date[] := CASE
    WHEN v_dow = 0 THEN ARRAY[v_today]
    ELSE ARRAY[v_sat, v_today + (7 - v_dow)]
  END;
  v_track_sat date := CASE WHEN v_dow = 0 THEN v_today ELSE v_sat END;
  v_due boolean;
BEGIN
  SELECT get_push_secret('CRON_SECRET') INTO v_secret;
  SELECT get_push_secret('FUNCTION_URL') INTO v_url;

  SELECT EXISTS (
    SELECT 1
    FROM groups g
    WHERE g.is_demo = false
      AND EXISTS (
        SELECT 1 FROM events e
        WHERE e.group_id = g.id
          AND e.event_date = ANY (v_dates)
          AND COALESCE(e.source, '') <> 'demo'
      )
      AND (
        (
          g.announcement_weekday IS NOT NULL
          AND g.announcement_weekday = v_dow
          AND v_sofia::time >= g.announcement_time::time
          AND (g.last_announcement_for IS NULL OR g.last_announcement_for <> v_track_sat)
        )
        OR
        (
          g.reminder_weekday IS NOT NULL
          AND g.reminder_weekday = v_dow
          AND v_sofia::time >= g.reminder_time::time
          AND (g.last_reminder_for IS NULL OR g.last_reminder_for <> v_track_sat)
        )
      )
  ) OR EXISTS (
    SELECT 1 FROM test_pushes tp
    WHERE tp.sent_at IS NULL AND tp.send_at <= v_now
  )
  INTO v_due;

  IF v_due THEN
    PERFORM net.http_post(
      url := v_url,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', v_secret
      ),
      body := jsonb_build_object('mode', 'tick')
    );
  END IF;
END;
$$;

SELECT cron.alter_job(
  (SELECT jobid FROM cron.job WHERE jobname = 'push-notifications-hourly'),
  schedule := '* * * * *'
);
