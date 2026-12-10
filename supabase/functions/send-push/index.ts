import { createClient } from 'npm:@supabase/supabase-js@2';
import { webpush, comingWeekend, dayLabel } from '../_shared/webpush.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

interface DbEvent {
  id: string;
  type: string;
  event_date: string;
  start_time: string;
  meeting_point: string;
  group_id: string;
  hunting_grounds?: { name: string } | null;
}

interface GroupRow {
  id: string;
  announcement_weekday: number;
  announcement_time: string;
  reminder_weekday: number;
  reminder_time: string;
}

interface PushBody {
  title: string;
  body: string;
  url: string;
  // 'days' = weekend actions ("Идвам и двата дни" / "Не идвам"),
  // 'coming' = single-day actions ("Идвам" / "Не идвам").
  actions: 'days' | 'coming' | false;
  eventId?: string;
  groupId?: string;
  weekendEventIds?: [string, string] | [string] | null;
}

interface LogRow {
  user_id: string | null;
  group_id: string | null;
  type: 'weekend' | 'reminder' | 'single' | 'extra';
  event_id: string | null;
  status: 'sent' | 'failed';
  error: string | null;
}

// Secrets live in the database vault. The private-schema RPC is NOT
// reachable through PostgREST (it only exposes `public`), so the lookup
// goes through a public-schema wrapper that itself checks the caller is
// the service role — identical security, reachable endpoint.
const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

async function getSecret(name: string): Promise<string> {
  const { data, error } = await admin.rpc('get_push_secret_public', {
    p_name: name,
  });
  if (error) {
    console.error(`get_push_secret_public(${name}) failed:`, error.message);
    throw new Error(`Missing secret: ${name} (${error.message})`);
  }
  if (!data) throw new Error(`Missing secret: ${name} (empty)`);
  return data as string;
}

/** Sofia local "HH:MM" and weekday number (0=Sun..6=Sat) right now. */
function sofiaNow(): { time: string; weekday: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Sofia',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  const dowMap: Record<string, number> = {
    Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
  };
  return { time: `${get('hour')}:${get('minute')}`, weekday: dowMap[get('weekday')] };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders });
  }
  try {
    const { mode = 'single', eventId, groupId }: { mode?: Mode; eventId?: string; groupId?: string } =
      await req.json();

    // Identify the caller: cron (shared vault secret), an admin user,
    // or nobody (rejected).
    let callerIsAdmin = false;
    let callerIsAssoc = false;
    let callerUid: string | null = null;
    const cronSecret = req.headers.get('x-cron-secret');
    if (cronSecret && cronSecret === (await getSecret('CRON_SECRET'))) {
      callerIsAdmin = true;
      callerIsAssoc = true;
    } else {
      const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
      if (token) {
        const { data } = await admin.auth.getUser(token);
        callerUid = data?.user?.id ?? null;
        if (callerUid) {
          const { data: prof } = await admin
            .from('profiles')
            .select('role, is_association_admin')
            .eq('id', callerUid)
            .maybeSingle();
          callerIsAssoc = !!prof?.is_association_admin;
          callerIsAdmin = prof?.role === 'admin' || callerIsAssoc;
        }
      }
    }
    if (!callerIsAdmin) {
      return new Response(JSON.stringify({ error: 'Само администратор.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Manual "send the weekend announcement now" for one group: the caller
    // must be that group's admin or an association admin. Ignores schedules.
    if (mode === 'weekend-now') {
      if (!groupId) {
        return new Response(JSON.stringify({ error: 'Липсва група.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (!callerIsAssoc) {
        const { data: prof } = await admin
          .from('profiles')
          .select('group_id, role, is_demo')
          .eq('id', callerUid!)
          .maybeSingle();
        const allowed =
          !prof?.is_demo && prof?.role === 'admin' && prof?.group_id === groupId;
        if (!allowed) {
          return new Response(JSON.stringify({ error: 'Само администратор на групата.' }), {
            status: 403,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }
      }
      const { sat: s1, sun: u1 } = comingWeekend();
      const { data: evs } = await admin
        .from('events')
        .select('*, hunting_grounds(name)')
        .in('event_date', [s1, u1])
        .eq('group_id', groupId)
        .order('event_date')
        .order('start_time');
      const summary = await sendWeekendAnnouncements(
        ((evs ?? []) as DbEvent[]).filter((ev) => ev.source !== 'demo')
      );
      return new Response(JSON.stringify(summary), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const now = sofiaNow();
    const { sat, sun } = comingWeekend();

    const groupsRes = await admin
      .from('groups')
      .select(
        'id, announcement_weekday, announcement_time, reminder_weekday, reminder_time'
      )
      .eq('is_demo', false);
    const groups = (groupsRes.data ?? []) as GroupRow[];

    // Which group schedules match now? (Cron sends nothing itself; the
    // function decides per group.) Manual 'single'/'extra' ignore schedule.
    const dueAnnouncement = groups.filter(
      (g) =>
        g.announcement_weekday !== null &&
        g.announcement_weekday === now.weekday &&
        g.announcement_time.slice(0, 5) === now.time
    );
    const dueReminder = groups.filter(
      (g) =>
        g.reminder_weekday !== null &&
        g.reminder_weekday === now.weekday &&
        g.reminder_time.slice(0, 5) === now.time
    );

    if (mode === 'single') {
      const { data } = await admin
        .from('events')
        .select('*, hunting_grounds(name)')
        .eq('id', eventId!);
      const summary = await sendForEvents((data ?? []) as DbEvent[], 'single');
      return new Response(JSON.stringify(summary), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (mode === 'extra') {
      // Extra hunt days (non-weekend): announce 2 days ahead at 08:00.
      const sofia = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Sofia',
      });
      const nowD = new Date();
      const plus2 = new Date(nowD);
      plus2.setUTCDate(plus2.getUTCDate() + 2);
      const target = sofia.format(plus2); // YYYY-MM-DD
      const { data } = await admin
        .from('events')
        .select('*, hunting_grounds(name)')
        .eq('event_date', target)
        .eq('source', 'extra');
      const summary = await sendForEvents((data ?? []) as DbEvent[], 'extra');
      return new Response(JSON.stringify(summary), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Weekend modes: fetch this weekend's events for the due groups only.
    const dueGroupIds =
      mode === 'weekend' ? dueAnnouncement.map((g) => g.id) : dueReminder.map((g) => g.id);
    if (dueGroupIds.length === 0) {
      return new Response(JSON.stringify({ sent: 0, removed: 0 }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const { data } = await admin
      .from('events')
      .select('*, hunting_grounds(name)')
      .in('event_date', [sat, sun])
      .in('group_id', dueGroupIds)
      .order('event_date')
      .order('start_time');
    const events = ((data ?? []) as DbEvent[]).filter((ev) => ev.source !== 'demo');

    let summary = { sent: 0, removed: 0 };
    if (mode === 'weekend') {
      summary = await sendWeekendAnnouncements(events);
    } else {
      summary = await sendReminders(events);
    }
    return new Response(JSON.stringify(summary), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});

/** Weather line per date from Open-Meteo daily (optional — never blocks). */
async function weatherByDateMap(dates: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    const url =
      'https://api.open-meteo.com/v1/forecast?latitude=42.0&longitude=27.53' +
      '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
      '&timezone=Europe%2FSofia&forecast_days=16';
    const res = await fetch(url);
    if (res.ok) {
      const json = await res.json();
      for (let i = 0; i < json.daily.time.length; i++) {
        const date = json.daily.time[i];
        if (!dates.includes(date)) continue;
        const min = Math.round(json.daily.temperature_2m_min[i]);
        const max = Math.round(json.daily.temperature_2m_max[i]);
        const rain = json.daily.precipitation_probability_max[i] ?? 0;
        map.set(date, ` Време: ${min}–${max}°, дъжд ${rain}%.`);
      }
    }
  } catch {
    // Weather is optional — notifications go out without it.
  }
  return map;
}

async function writeLog(rows: LogRow[]): Promise<void> {
  if (rows.length === 0) return;
  const { error } = await admin.from('notification_log').insert(rows);
  if (error) console.error('notification_log insert failed:', error.message);
}

/**
 * ONE weekend notification per group covering both days:
 * "Уикенд 12–13.12: Сб – Саботиново, Нд – Крантевци, сбор 07:30 при Новата къща".
 * Goes to ALL members of the group, answered or not.
 */
async function sendWeekendAnnouncements(
  events: DbEvent[]
): Promise<{ sent: number; removed: number }> {
  if (events.length === 0) return { sent: 0, removed: 0 };
  const weather = await weatherByDateMap([...new Set(events.map((e) => e.event_date))]);
  const { data: profiles } = await admin.from('profiles').select('id, group_id');

  type Job = { userId: string; groupId: string; payload: PushBody };
  const jobs: Job[] = [];
  const groupIds = [...new Set(events.map((e) => e.group_id))];
  for (const gid of groupIds) {
    const dayEvents = events
      .filter((e) => e.group_id === gid)
      .sort((a, b) => a.event_date.localeCompare(b.event_date));
    if (dayEvents.length === 0) continue;
    const weatherParts = dayEvents
      .map((e) => weather.get(e.event_date))
      .filter(Boolean);
    const grounds = dayEvents
      .map((e, i) => `${i === 0 ? 'Сб' : 'Нд'} – ${e.hunting_grounds?.name ?? 'без мерия'}`)
      .join(', ');
    const first = dayEvents[0];
    const firstD = first.event_date.slice(8, 10) + '.' + first.event_date.slice(5, 7);
    const lastD =
      dayEvents.length > 1
        ? dayEvents[dayEvents.length - 1].event_date.slice(8, 10) +
          '.' + dayEvents[dayEvents.length - 1].event_date.slice(5, 7)
        : firstD;
    const range = firstD === lastD ? firstD : `${firstD}–${lastD}`;
    const weatherText = weatherParts.length
      ? ` Време: ${weatherParts.map((w) => w!.replace(' Време: ', '')).join(' / ')}.`
      : '';
    const body =
      `Уикенд ${range}: ${grounds}, сбор ${String(first.start_time).slice(0, 5)} при ${first.meeting_point}.` +
      weatherText;
    const ids = dayEvents.map((e) => e.id) as [string, string] | [string];
    for (const p of (profiles ?? []).filter((p) => p.group_id === gid)) {
      jobs.push({
        userId: p.id,
        groupId: gid,
        payload: {
          title: 'Уикенд – предстоящи ловове',
          body,
          url: `/?weekend=${ids.join(',')}`,
          actions: 'days',
          groupId: gid,
          weekendEventIds: ids,
        },
      });
    }
  }
  return deliver(jobs, 'weekend');
}

/** Friday reminder: only members who have NOT answered a given day. */
async function sendReminders(
  events: DbEvent[]
): Promise<{ sent: number; removed: number }> {
  if (events.length === 0) return { sent: 0, removed: 0 };
  const weather = await weatherByDateMap([...new Set(events.map((e) => e.event_date))]);
  const eventIds = events.map((e) => e.id);
  const [{ data: profiles }, { data: responses }] = await Promise.all([
    admin.from('profiles').select('id, group_id'),
    admin
      .from('event_responses')
      .select('event_id, user_id')
      .in('event_id', eventIds),
  ]);
  const answered = new Set(
    (responses ?? []).map((r) => `${r.event_id}:${r.user_id}`)
  );

  type Job = { userId: string; groupId: string; payload: PushBody };
  const jobs: Job[] = [];
  for (const ev of events) {
    const ground = ev.hunting_grounds?.name;
    const where = ground ? ` – мерия ${ground}` : '';
    const body =
      `${dayLabel(ev.event_date)}: ${ev.type}${where}, сбор ${String(ev.start_time).slice(0, 5)} при ${ev.meeting_point}` +
      (weather.get(ev.event_date) ?? '') +
      '. Още не сте отговорили — идваш ли?';
    for (const p of (profiles ?? []).filter((p) => p.group_id === ev.group_id)) {
      if (!answered.has(`${ev.id}:${p.id}`)) {
        jobs.push({
          userId: p.id,
          groupId: ev.group_id,
          payload: {
            title: 'Напомняне',
            body,
            url: `/?weekend=${ev.id}`,
            actions: 'days',
            eventId: ev.id,
            weekendEventIds: [ev.id],
          },
        });
      }
    }
  }
  return deliver(jobs, 'reminder');
}

/** Manual single/extra push per (event, user) — behaviour unchanged. */
async function sendForEvents(
  events: DbEvent[],
  type: 'single' | 'extra'
): Promise<{ sent: number; removed: number }> {
  const real = events.filter((ev) => ev.source !== 'demo');
  if (real.length === 0) return { sent: 0, removed: 0 };
  const weather = await weatherByDateMap([...new Set(real.map((e) => e.event_date))]);
  const { data: profiles } = await admin.from('profiles').select('id, group_id');

  type Job = { userId: string; groupId: string; payload: PushBody };
  const jobs: Job[] = [];
  for (const ev of real) {
    const groupMembers = (profiles ?? []).filter((p) => p.group_id === ev.group_id);
    const ground = ev.hunting_grounds?.name;
    const time = String(ev.start_time).slice(0, 5);
    const where = ground ? ` – мерия ${ground}` : '';
    const base = `${dayLabel(ev.event_date)}: ${ev.type}${where}, сбор ${time} при ${ev.meeting_point}` +
      (weather.get(ev.event_date) ?? '');
    const url = `/?event=${ev.id}`;
    for (const p of groupMembers) {
      jobs.push({
        userId: p.id,
        groupId: ev.group_id,
        payload: {
          title:
            ev.type.charAt(0).toUpperCase() + ev.type.slice(1) +
            (ground ? ` – ${ground}` : ''),
          body: base + '. Идваш ли?',
          url,
          actions: 'coming',
          eventId: ev.id,
        },
      });
    }
  }
  return deliver(jobs, type);
}

/** Send every job's push, log each outcome, drop dead subscriptions. */
async function deliver(
  jobs: { userId: string; groupId: string; payload: PushBody }[],
  type: 'weekend' | 'reminder' | 'single' | 'extra'
): Promise<{ sent: number; removed: number }> {
  if (jobs.length === 0) return { sent: 0, removed: 0 };
  const userIds = [...new Set(jobs.map((j) => j.userId))];
  const { data: subs } = await admin
    .from('push_subscriptions')
    .select('*')
    .in('user_id', userIds);

  const vapidPublicKey = await getSecret('VAPID_PUBLIC_KEY');
  const vapidPrivateKey = await getSecret('VAPID_PRIVATE_KEY');

  const logRows: LogRow[] = [];
  const removeIds: string[] = [];
  let sent = 0;

  for (const sub of subs ?? []) {
    for (const job of jobs.filter((j) => j.userId === sub.user_id)) {
      const logBase = {
        user_id: sub.user_id,
        group_id: job.groupId,
        type,
        event_id: job.payload.eventId ?? null,
      };
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          JSON.stringify(job.payload),
          {
            vapidDetails: {
              subject: 'mailto:admin@lovenklub.bg',
              publicKey: vapidPublicKey,
              privateKey: vapidPrivateKey,
            },
            TTL: 24 * 3600,
            headers: { Urgency: 'high' },
          }
        );
        sent++;
        logRows.push({ ...logBase, status: 'sent', error: null });
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        console.error(`Push send failed (${status}):`, (err as Error).message);
        logRows.push({
          ...logBase,
          status: 'failed',
          error: `${status ?? ''} ${(err as Error).message}`.trim(),
        });
        if (status === 404 || status === 410) removeIds.push(sub.id);
      }
    }
  }

  if (removeIds.length) {
    await admin.from('push_subscriptions').delete().in('id', removeIds);
  }
  await writeLog(logRows);
  return { sent, removed: removeIds.length };
}

type Mode = 'weekend' | 'weekend-now' | 'reminder' | 'single' | 'extra';
